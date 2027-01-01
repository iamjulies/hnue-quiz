import {
  getTrueFalseSubLabel,
  isEducationPsychCourseContext,
} from '../scoring';
import type { GradeLevel, QuizFormat, QuizLanguage } from '../../types/database';
import {
  buildDifficultyPromptLine,
  detectPromptProfile,
  getEnglishPartsTotal,
  hasThptEnglishParts,
  isMatrixCourseContext,
  isPhilosophyCourseContext,
  isStatisticsCourseContext,
  isThptPromptContext,
  resolveDifficultyDistribution,
  resolveEnglishCertificateId,
  sanitizeEnglishParts,
  type EnglishFocus,
  type EnglishPartsSelection,
  type GenerateQuizParams,
  type PromptProfile,
  type QuizPurpose,
  type TrueFalseSubItemOption,
} from './courseProfiles';

function getEnglishFocusLines(englishFocus: EnglishFocus = 'mixed_pet'): string[] {
  switch (englishFocus) {
    case 'pet_part1':
      return [
        '- 100% Cambridge B1 PET Part 1 (Short Texts / Notices / Emails / SMS / Labels): mỗi câu là 1 văn bản ngắn độc lập (30–60 từ) ghi rõ nhãn ngữ cảnh ở dòng đầu (`NOTICE:` / `SIGN:` / `EMAIL` với `From:`/`Subject:` / `SMS` hoặc `CHAT` / `NOTE:` / `LABEL:`) trong "passage", tập trung từ điều kiện/giới hạn (only, must, until, free, unless); "content" hỏi thông điệp/mục đích; CHỈ ĐÚNG 3 phương án A, B, C ("correct_index": 0..2).',
      ];
    case 'pet_part3':
      return [
        '- 100% Cambridge B1 PET Part 3 (Reading Comprehension): bài báo/blog dài 350–400 từ gán nguyên văn GIỐNG HỆT NHAU vào "passage" cho mỗi nhóm 5 câu; 4 câu đầu theo ĐÚNG THỨ TỰ thông tin từ trên xuống dưới trong bài, câu cuối hỏi ý chính / mục đích / tiêu đề phù hợp nhất; 4 options A–D paraphrase.',
      ];
    case 'pet_part5':
      return [
        '- 100% Cambridge B1 PET Part 5 (Multiple-Choice Cloze): đoạn văn 140–180 từ đánh số chỗ trống (1) _____, (2) _____... (>8 câu chia 2 đoạn) gán GIỐNG HỆT NHAU vào "passage"; "content" chỉ rõ chỗ trống (VD: "Gap (1): Choose the word that best fits gap (1)."); 4 options cùng từ loại, hợp ngữ pháp, kiểm tra collocations, phrasal verbs, prepositions, linking words / near-synonyms.',
      ];
    case 'vocab_grammar':
      return [
        '- 100% Vocabulary & Grammar in Context (Destination B1 / PET): để "passage": "" (câu đơn/ngữ cảnh ngắn có _____), bám từ vựng, collocations, phrasal verbs, word formation, thì, điều kiện, bị động, mệnh đề quan hệ; 4 options cùng từ loại, độ dài tương đương, bẫy A2–B1, ngữ cảnh độc lập.',
      ];
    case 'mixed_pet':
    default:
      return [
        '- Phân bổ chuẩn Cambridge B1 PET Reading (32 câu):',
        '  * PET Part 1 (5 câu): biển báo, nhãn sản phẩm, email ngắn, SMS, ghi chú trong "passage" + MCQ 3 lựa chọn A–C.',
        '  * PET Part 2 (5 câu): 8 đoạn mô tả A–H trong "passage" + 5 câu mô tả nhu cầu người học, 8 lựa chọn A–H.',
        '  * PET Part 3 (5 câu): bài báo/blog 350–400 từ trong "passage" + 5 câu MCQ A–D (4 câu theo thứ tự, 1 câu ý chính/tiêu đề).',
        '  * PET Part 4 (5 câu): Gapped Text 5 chỗ trống (1)–(5) trong "passage" + 5 câu MCQ 8 lựa chọn A–H.',
        '  * PET Part 5 (6 câu): Multiple-Choice Cloze 6 chỗ trống + 6 câu MCQ 4 lựa chọn A–D.',
        '  * PET Part 6 (6 câu): Open Cloze 6 chỗ trống + 6 câu "short_answer" điền 1 từ ngữ pháp.',
      ];
  }
}

function buildEnglishPartsSummary(parts: EnglishPartsSelection): string {
  const segments: string[] = [];
  if (parts.pet_part1) {
    segments.push(`${parts.pet_part1} câu PET Part 1 (Short Texts • 3 lựa chọn A–C)`);
  }
  if (parts.pet_part2) {
    segments.push(`${parts.pet_part2} câu PET Part 2 (Matching People to Texts • 8 lựa chọn A–H)`);
  }
  if (parts.pet_part3) {
    segments.push(
      `${parts.pet_part3} câu PET Part 3 (Reading Comprehension${
        parts.pet_part3 > 6 ? ' - 2 bài đọc' : ' - 1 bài báo/blog 350–400 từ'
      })`,
    );
  }
  if (parts.pet_part4) {
    segments.push(`${parts.pet_part4} câu PET Part 4 (Gapped Text • 8 lựa chọn A–H)`);
  }
  if (parts.pet_part5) {
    segments.push(
      `${parts.pet_part5} câu PET Part 5 (${
        parts.pet_part5 > 8
          ? `chia 2 đoạn MC Cloze, tổng ${parts.pet_part5} chỗ trống`
          : `1 đoạn MC Cloze ${parts.pet_part5} chỗ trống`
      })`,
    );
  }
  if (parts.pet_part6) {
    segments.push(
      `${parts.pet_part6} câu PET Part 6 (${
        parts.pet_part6 > 8
          ? `chia 2 đoạn Open Cloze, tổng ${parts.pet_part6} chỗ trống`
          : `1 đoạn Open Cloze ${parts.pet_part6} chỗ trống`
      } • điền 1 từ short_answer)`,
    );
  }
  if (parts.vocab_grammar) {
    segments.push(`${parts.vocab_grammar} câu Vocabulary & Grammar in Context (B1–C1)`);
  }
  if (parts.toeic_part5) {
    segments.push(`${parts.toeic_part5} câu TOEIC Part 5 (Incomplete Sentences)`);
  }
  if (parts.toeic_part6) {
    segments.push(`${parts.toeic_part6} câu TOEIC Part 6 (Text Completion)`);
  }
  if (parts.toeic_part7) {
    segments.push(`${parts.toeic_part7} câu TOEIC Part 7 (Reading Comprehension)`);
  }
  if (parts.vstep_reading) {
    segments.push(`${parts.vstep_reading} câu VSTEP Reading (B1–C1)`);
  }
  if (parts.ielts_reading) {
    segments.push(`${parts.ielts_reading} câu IELTS Reading`);
  }
  if (parts.toeic_listening) {
    segments.push(`${parts.toeic_listening} câu TOEIC Listening (Part 1–4)`);
  }
  if (parts.pet_listening_part1) {
    segments.push(`${parts.pet_listening_part1} câu PET Listening Part 1 (Chọn tranh SVG 3 lựa chọn A–C)`);
  }
  if (parts.pet_listening_part2) {
    segments.push(`${parts.pet_listening_part2} câu PET Listening Part 2 (Hội thoại ngắn 3 lựa chọn A–C)`);
  }
  if (parts.pet_listening_part3) {
    segments.push(`${parts.pet_listening_part3} câu PET Listening Part 3 (Độc thoại điền từ short_answer)`);
  }
  if (parts.pet_listening_part4) {
    segments.push(`${parts.pet_listening_part4} câu PET Listening Part 4 (Phỏng vấn dài 3 lựa chọn A–C)`);
  }
  if (parts.vstep_listening) {
    segments.push(`${parts.vstep_listening} câu VSTEP Listening (B1–C1)`);
  }
  if (parts.pet_writing_part1) {
    segments.push(`${parts.pet_writing_part1} bài PET Writing Part 1 (Email + 4 notes • question_type: writing)`);
  }
  if (parts.pet_writing_part2_choice) {
    segments.push(`${parts.pet_writing_part2_choice} bài PET Writing Part 2 (Tự chọn Article hoặc Story • question_type: writing)`);
  }
  if (parts.thpt_ad_cloze) {
    segments.push(`${parts.thpt_ad_cloze} câu Đọc điền Quảng cáo/Thông báo`);
  }
  if (parts.thpt_leaflet_cloze) {
    segments.push(`${parts.thpt_leaflet_cloze} câu Đọc điền Tờ rơi/Hướng dẫn`);
  }
  if (parts.thpt_rearrange) {
    segments.push(`${parts.thpt_rearrange} câu Sắp xếp hội thoại/Thư/Đoạn văn`);
  }
  if (parts.thpt_clause_cloze) {
    segments.push(`${parts.thpt_clause_cloze} câu Đọc điền khuyết Mệnh đề/Cụm từ`);
  }
  if (parts.thpt_short_reading) {
    segments.push(`${parts.thpt_short_reading} câu Đọc hiểu ngắn`);
  }
  if (parts.thpt_long_reading) {
    segments.push(`${parts.thpt_long_reading} câu Đọc hiểu dài`);
  }
  return segments.join(' + ');
}

function getEnglishPartsPromptLines(parts: EnglishPartsSelection): string[] {
  const isThptEng = hasThptEnglishParts(parts);
  const activeCount = getEnglishPartsTotal(parts);

  if (isThptEng) {
    const thptUnselected: string[] = [];
    if (!parts.thpt_ad_cloze) thptUnselected.push('Đọc điền Quảng cáo/Thông báo');
    if (!parts.thpt_leaflet_cloze) thptUnselected.push('Đọc điền Tờ rơi/Hướng dẫn');
    if (!parts.thpt_rearrange) thptUnselected.push('Sắp xếp hội thoại/Thư/Đoạn văn');
    if (!parts.thpt_clause_cloze) thptUnselected.push('Đọc điền khuyết Mệnh đề/Cụm từ');
    if (!parts.thpt_short_reading) thptUnselected.push('Đọc hiểu ngắn');
    if (!parts.thpt_long_reading) thptUnselected.push('Đọc hiểu dài');

    const lines: string[] = [
      `- PHÂN BỔ ĐÚNG ${activeCount} CÂU THEO CẤU TRÚC ĐỀ MINH HỌA TIẾNG ANH THPT 2025–2026 (BỘ GD&ĐT):`,
    ];
    if (parts.thpt_ad_cloze) {
      lines.push(
        `  1) Đọc điền Quảng cáo / Thông báo (${parts.thpt_ad_cloze} câu): đoạn quảng cáo/thông báo 100–130 từ đánh số (1)..(${parts.thpt_ad_cloze}) gán GIỐNG HỆT NHAU vào "passage" cho cả ${parts.thpt_ad_cloze} câu; kiểm tra trật tự cụm danh từ, từ loại, rút gọn mệnh đề quan hệ, giới từ, collocations, động từ nguyên mẫu/danh động từ.`,
      );
    }
    if (parts.thpt_leaflet_cloze) {
      lines.push(
        `  2) Đọc điền Tờ rơi / Hướng dẫn (${parts.thpt_leaflet_cloze} câu): văn bản tờ rơi/hướng dẫn 110–140 từ đánh số chỗ trống gán GIỐNG HỆT NHAU vào "passage" cho cả ${parts.thpt_leaflet_cloze} câu; kiểm tra cụm động từ (phrasal verbs), liên từ/từ nối, lượng từ, từ vựng B1–B2 theo ngữ cảnh.`,
      );
    }
    if (parts.thpt_rearrange) {
      lines.push(
        `  3) Sắp xếp Hội thoại / Thư / Đoạn văn (${parts.thpt_rearrange} câu): mỗi câu đặt các lượt lời/câu đánh nhãn a, b, c (, d, e) xuống dòng gọn trong "content" ("passage": ""); 4 options là các trật tự sắp xếp (VD: "b - a - c", "c - a - b - d - e"). Phối hợp hội thoại ngắn (3 câu), hội thoại dài (5 câu), thư điện tử và đoạn văn học thuật/đời sống.`,
      );
    }
    if (parts.thpt_clause_cloze) {
      lines.push(
        `  4) Đọc điền khuyết Mệnh đề / Cụm từ (${parts.thpt_clause_cloze} câu): đoạn văn 180–220 từ đánh số chỗ trống dài (mệnh đề/cụm phân từ/câu bị động/quan hệ) gán GIỐNG HỆT NHAU vào "passage"; 4 options là các mệnh đề/cụm từ hoàn chỉnh tương đương độ dài & cấu trúc.`,
      );
    }
    if (parts.thpt_short_reading) {
      lines.push(
        `  5) Đọc hiểu ngắn (${parts.thpt_short_reading} câu): bài đọc ~230–280 từ gán GIỐNG HỆT NHAU vào "passage"; hỏi đa dạng NOT mentioned, CLOSEST/OPPOSITE meaning, pronoun reference ("it/they/which" refers to), paraphrase best sentence, TRUE, và "In which paragraph...".`,
      );
    }
    if (parts.thpt_long_reading) {
      lines.push(
        `  6) Đọc hiểu dài (${parts.thpt_long_reading} câu): bài đọc ~320–400 từ có gắn sẵn vị trí [I], [II], [III], [IV] nếu hỏi chèn câu, gán GIỐNG HỆT NHAU vào "passage"; hỏi sentence insertion, CLOSEST/OPPOSITE, TRUE / NOT TRUE, paraphrase, best summary của đoạn và suy luận (inferred from the passage).`,
      );
    }
    if (thptUnselected.length > 0) {
      lines.push(`- CẤM tạo dạng không chọn: ${thptUnselected.join(', ')}.`);
    }
    return lines;
  }

  const unselectedLabels: string[] = [];
  if (!parts.pet_part1) unselectedLabels.push('PET Part 1');
  if (!parts.pet_part2) unselectedLabels.push('PET Part 2');
  if (!parts.pet_part3) unselectedLabels.push('PET Part 3');
  if (!parts.pet_part4) unselectedLabels.push('PET Part 4 Gapped Text');
  if (!parts.pet_part5) unselectedLabels.push('PET Part 5 MC Cloze');
  if (!parts.pet_part6) unselectedLabels.push('PET Part 6 Open Cloze');
  if (!parts.vocab_grammar) unselectedLabels.push('Vocab & Grammar đơn lẻ');
  if (!parts.toeic_part5) unselectedLabels.push('TOEIC Part 5');
  if (!parts.toeic_part6) unselectedLabels.push('TOEIC Part 6');
  if (!parts.toeic_part7) unselectedLabels.push('TOEIC Part 7');
  if (!parts.vstep_reading) unselectedLabels.push('VSTEP Reading');
  if (!parts.ielts_reading) unselectedLabels.push('IELTS Reading');
  if (!parts.toeic_listening) unselectedLabels.push('TOEIC Listening');
  if (!parts.pet_listening_part1) unselectedLabels.push('PET Listening Part 1');
  if (!parts.pet_listening_part2) unselectedLabels.push('PET Listening Part 2');
  if (!parts.pet_listening_part3) unselectedLabels.push('PET Listening Part 3');
  if (!parts.pet_listening_part4) unselectedLabels.push('PET Listening Part 4');
  if (!parts.pet_writing_part1) unselectedLabels.push('PET Writing Part 1');
  if (!parts.pet_writing_part2_choice) unselectedLabels.push('PET Writing Part 2 (Tự chọn: Article / Story)');
  if (!parts.vstep_listening) unselectedLabels.push('VSTEP Listening');

  const lines: string[] = [
    `- PHÂN BỔ ĐÚNG ${activeCount} CÂU THEO PHẦN:`,
  ];

  let idx = 1;
  if (parts.pet_part1) {
    lines.push(
      `  ${idx++}) PET Reading Part 1 (${parts.pet_part1} câu): mỗi câu là 1 văn bản ngắn thực tế 30–60 từ trong "passage" (đa dạng đủ 5 loại: Biển báo \`SIGN:\` / \`NOTICE:\`, Nhãn sản phẩm \`LABEL:\`, Email ngắn \`From:\`/\`Subject:\`, Tin nhắn \`SMS:\` hoặc \`CHAT:\`, Ghi chú \`NOTE:\`), tập trung từ điều kiện/giới hạn (only, must, until, free, unless); "content" hỏi ý nghĩa/mục đích chính; BẮT BUỘC đặt "question_type": "mcq" và "options" CHỈ CÓ ĐÚNG 3 LỰA CHỌN [A, B, C] ("correct_index" 0..2, CẤM phương án thứ 4), 3 lựa chọn paraphrase mượt.`,
    );
  }
  if (parts.pet_part2) {
    lines.push(
      `  ${idx++}) PET Reading Part 2 — Matching People to Texts (${parts.pet_part2} câu, dùng chung 1 "passage" GIỐNG HỆT NHAU): trong "passage" viết 8 đoạn mô tả cùng chủ đề (khóa học/địa điểm/sách/CLB/sự kiện...) đánh nhãn rõ từ **A** đến **H** (mỗi đoạn ~45–60 từ). Mỗi câu trong ${parts.pet_part2} câu hỏi mô tả ngắn nhu cầu của 1 người (hoặc nhóm bạn) gồm ĐÚNG 3 tiêu chí rõ ràng; BẮT BUỘC đặt "question_type": "mcq", "options": ["A", "B", "C", "D", "E", "F", "G", "H"] (đúng 8 lựa chọn), "correct_index" từ 0..7 khớp đoạn thỏa đủ cả 3 tiêu chí; thiết kế sẵn 3 đoạn thừa làm bẫy chỉ đúng 2/3 tiêu chí (trong "explanation" chỉ rõ từng tiêu chí khớp/sai bẫy).`,
    );
  }
  if (parts.pet_part3) {
    lines.push(
      `  ${idx++}) PET Reading Part 3 — Long Text Comprehension (${parts.pet_part3} câu): ${parts.pet_part3 > 6 ? 'chia 2 bài đọc' : '1 bài báo hoặc blog kể chuyện/trải nghiệm dài 350–400 từ'} gán GIỐNG HỆT NHAU vào "passage"; 4 lựa chọn A–D ("correct_index" 0..3). BẮT BUỘC: các câu đầu (${Math.max(1, parts.pet_part3 - 1)} câu đầu) hỏi chi tiết/thái độ/suy luận theo ĐÚNG THỨ TỰ đoạn văn từ trên xuống dưới, câu cuối cùng hỏi ý chính tổng quát / mục đích tác giả / tiêu đề phù hợp nhất cho cả bài.`,
    );
  }
  if (parts.pet_part4) {
    const gapSetCount = parts.pet_part4 > 6 ? 2 : 1;
    lines.push(
      `  ${idx++}) PET Reading Part 4 — Gapped Text (${parts.pet_part4} câu, chia ${gapSetCount} bài đọc ~280–350 từ gán GIỐNG HỆT NHAU vào "passage"): bài đọc bị lược bỏ ${parts.pet_part4 > 6 ? 'mỗi bài 5 câu' : `${parts.pet_part4} câu`}, đánh dấu số thứ tự chỗ trống rõ ràng trong "passage" dạng \`(1) _____\`, \`(2) _____\`... (tăng dần liên tục từ trên xuống). Mỗi câu hỏi ("content": "Gap (1) — Choose the sentence (A–H) that best fits gap (1)."...) BẮT BUỘC dùng "question_type": "mcq" và "options" chứa ĐÚNG 8 CÂU HOÀN CHỈNH [câu A..câu H] (trong đó có 3 câu gây nhiễu; giữ NGUYÊN CÙNG MỘT danh sách 8 câu [A..H] theo đúng thứ tự ở tất cả các câu trong bài đọc để đối chiếu nhất quán; KHÔNG ghi chữ A./H. ở đầu câu vì hệ thống tự đánh nhãn). Kiểm tra chặt mạch liên kết: đại từ quy chiếu (it, they, this, such...), từ nối (however, although, as a result...), và mạch thì động từ.`,
    );
  }
  if (parts.pet_part5) {
    lines.push(
      `  ${idx++}) PET Reading Part 5 — Multiple-Choice Cloze (${parts.pet_part5} câu): đoạn văn 140–180 từ có chỗ trống đánh số \`(1) _____\`, \`(2) _____\`... (${parts.pet_part5 > 8 ? 'chia 2 đoạn' : `1 đoạn ${parts.pet_part5} chỗ trống`}) gán GIỐNG HỆT NHAU vào "passage"; "content" chỉ rõ số chỗ trống ("Gap (1): Choose the best word for gap (1)."); 4 lựa chọn A–D cùng từ loại/hình thái, kiểm tra collocations, phrasal verbs, giới từ và phân biệt từ gần nghĩa.`,
    );
  }
  if (parts.pet_part6) {
    lines.push(
      `  ${idx++}) PET Reading Part 6 — Open Cloze (${parts.pet_part6} câu): 1 email cá nhân hoặc bài giới thiệu ngắn ~110–145 từ có đúng ${parts.pet_part6} chỗ trống đánh số \`(1) _____\`, \`(2) _____\`... KHÔNG cho sẵn từ gợi ý, gán GIỐNG HỆT NHAU vào "passage". BẮT BUỘC đặt "question_type": "short_answer", "options": [], "correct_index": 0, và "short_answers": ["<đúng 1 từ>"] (chỉ điền 1 từ ngữ pháp chuẩn: giới từ, trợ động từ/khiếm khuyết, đại từ quan hệ, liên từ, lượng từ, so sánh, mạo từ...; có thể liệt kê các từ hợp ngữ pháp tương đương trong "short_answers", VD: ["which", "that"]). TRONG "content": nêu ngắn gọn chỉ số chỗ trống ("Gap (1): Write ONE word that best fits gap (1).").`,
    );
  }
  if (parts.vocab_grammar) {
    lines.push(
      `  ${idx++}) Vocab & Grammar (${parts.vocab_grammar} câu, B1–C1): "passage": "", câu đơn có _____; bám collocations, phrasal verbs, word formation, thì, điều kiện, bị động, đảo ngữ, mệnh đề quan hệ; 4 options cùng từ loại, độ dài tương đương.`,
    );
  }
  if (parts.toeic_part5) {
    lines.push(
      `  ${idx++}) TOEIC Part 5 (${parts.toeic_part5} câu): "passage": "", câu đơn ngữ cảnh công sở/kinh doanh có _____; kiểm tra 50% từ loại/ngữ pháp (tense, word form, preposition, conjunction, pronoun) + 50% từ vựng/collocation thương mại.`,
    );
  }
  if (parts.toeic_part6) {
    const passageCount = Math.max(1, Math.ceil(parts.toeic_part6 / 4));
    lines.push(
      `  ${idx++}) TOEIC Part 6 (${parts.toeic_part6} câu, chia ${passageCount} đoạn email/thông báo/bài báo ~130–170 từ): đánh số chỗ trống (1)..(4) mỗi đoạn, gán GIỐNG HỆT NHAU vào "passage"; mỗi đoạn có ít nhất 1 câu chọn câu hoàn chỉnh phù hợp mạch văn.`,
    );
  }
  if (parts.toeic_part7) {
    const passageCount = Math.max(1, Math.ceil(parts.toeic_part7 / 4));
    lines.push(
      `  ${idx++}) TOEIC Part 7 (${parts.toeic_part7} câu, chia ${passageCount} văn bản đơn/kép kiểu email, chat log, invoice, article ~170–320 từ): gán GIỐNG HỆT NHAU vào "passage"; hỏi purpose, detail (paraphrased), NOT mentioned, inference và synonym in context.`,
    );
  }
  if (parts.vstep_reading) {
    const passageCount = Math.max(1, Math.ceil(parts.vstep_reading / 10));
    lines.push(
      `  ${idx++}) VSTEP Reading B1–C1 (${parts.vstep_reading} câu, chia ${passageCount} bài đọc học thuật/đời sống ~320–450 từ, đánh dấu đoạn [A], [B]...): gán GIỐNG HỆT NHAU vào "passage"; hỏi main idea, factual detail, EXCEPT/NOT true, pronoun reference ("it/they" refers to), closest meaning, sentence insertion và inference.`,
    );
  }
  if (parts.ielts_reading) {
    const passageCount = Math.max(1, Math.ceil(parts.ielts_reading / 7));
    lines.push(
      `  ${idx++}) IELTS Reading (${parts.ielts_reading} câu, chia ${passageCount} bài đọc học thuật ~380–520 từ, đánh dấu đoạn [A], [B]...): gán GIỐNG HỆT NHAU vào "passage"; chuyển hóa mượt sang 4-option MCQ hỏi paragraph heading, writer's claims (TRUE/FALSE/NOT GIVEN logic), paraphrase detail, summary completion và inference B2–C1.`,
    );
  }
  if (parts.toeic_listening) {
    lines.push(
      `  ${idx++}) TOEIC Listening Part 1–4 (${parts.toeic_listening} câu): phối hợp mô tả tình huống/hỏi đáp ngắn (1 câu/audio) và hội thoại 2–3 người / bài thông báo ngắn (~3 câu/nhóm audio, các câu trong cùng nhóm BẮT BUỘC có "passage" GIỐNG HỆT NHAU). Mỗi "passage" dùng đúng block markdown:\n` +
        '```audio\nurl: \nmaxPlays: 2\ntranscript: |\n  Man: ...\n  Woman: ...\n```\n' +
        '    (dùng nhãn `Man:`, `Woman:`, `Speaker A:`, `Speaker B:`, hoặc vai đa độ tuổi/vùng miền khi phù hợp ngữ cảnh như `Child:`, `Boy:`, `Girl:`, `Elderly:`, `Grandpa:`, `Grandma:`, `Australian:`, `Indian:`, `American:`, `Irish:`, `Canadian:` hoặc `Man (Australian):`, `Woman (Indian):`; KHÔNG đọc đáp án lộ trong "content", chỉ rõ câu nghe mấu chốt trong "explanation").',
    );
  }
  if (parts.pet_listening_part1) {
    lines.push(
      `  ${idx++}) Cambridge B1 PET Listening Part 1 (${parts.pet_listening_part1} câu chọn tranh A–C = ${parts.pet_listening_part1} tình huống đời sống ngắn độc lập 55–85 từ): GỘP TOÀN BỘ ${parts.pet_listening_part1} câu thành **1 block \`\`\`audio ... \`\`\` DUY NHẤT DÙNG CHUNG CHO CẢ PART 1** và gán NGUYÊN VĂN GIỐNG HỆT NHAU vào \`"passage"\` của mọi câu trong Part 1 (đặt \`maxPlays: 1\` vì hệ thống tự lặp lại mỗi đoạn 2 lần như băng thi thật):\n` +
        '```audio\nurl: \ntitle: Part 1 — Short Extracts\nmaxPlays: 1\ntranscript: |\n  Narrator: Now look at Part One. For each question, choose the correct picture. [pause 4s]\n  Narrator: Question 1. What time will the friends meet? [pause 4s]\n  Man: ...\n  Woman: ...\n  Narrator: Question 2. ...\n```\n' +
        '    (LƯU Ý: Chỉ viết nội dung thoại MỖI CÂU 1 LẦN; TUYỆT ĐỐI KHÔNG tự lặp lại thoại hay ghi "Now listen again." vì Worker tự nối nhân đôi buffer MP3 để tiết kiệm 50% ký tự TTS! Dùng `Narrator:` cố định cho lời dẫn + `[pause 4s]` hoặc `[pause 5s]` ngay sau câu dẫn ngữ cảnh trước mỗi `Question N.` để thí sinh kịp nhìn tranh; có thể gán đa dạng vai nói theo độ tuổi/vùng miền như `Child:`, `Boy:`, `Girl:`, `Elderly:`, `Grandpa:`, `Grandma:`, `Australian:`, `Indian:`, `American:`, `Irish:`, `Canadian:` hoặc `Man (Australian):`, `Woman (Indian):` khi nhân vật có đặc thù phù hợp ngữ cảnh). BẮT BUỘC GÂY NHIỄU ĐỦ CẢ 3 HÌNH: chi tiết của cả 3 phương án A, B, C đều phải được nhắc tới trong đoạn thoại của câu đó (người nói cân nhắc/loại trừ 2 phương án sai trước khi chốt đáp án đúng). Đặt "question_type": "mcq", chỉ dùng ĐÚNG 3 phương án ("correct_index" từ 0 đến 2) theo **CHIẾN LƯỢC HYBRID**:\n' +
        '    • **Nhóm A — Câu hỏi Giờ giấc (đồng hồ kim/số), Ngày tháng / Lịch, Thời tiết, Số lượng / Hình học, Vé / Nhãn giá, Sơ đồ đường đi / Biển báo:** ƯU TIÊN DÙNG SVG TRỰC TIẾP để chính xác 100%: vẽ **3 khối ` ```svg ` line-art chuẩn xác** (`viewBox="0 0 180 130"`, `stroke="currentColor"`, `fill="none"`, `stroke-width="2"`, KHÔNG ghi chữ A/B/C trong SVG) vào 3 phần tử của `"options"` (KHÔNG xuất `option_image_prompts`). Riêng **đồng hồ kim**, BẮT BUỘC tính CHÍNH XÁC tọa độ góc kim giờ (`30°/giờ + 0.5°×phút`, VD `8:30` thì kim giờ nằm giữa số 8 và 9) & kim phút (`6°/phút`), kèm vạch `12, 3, 6, 9`.\n' +
        '    • **Nhóm B — Câu hỏi tình huống đời sống (phương tiện, hành lý, đồ vật, nhạc cụ, hoạt động, bối cảnh công cộng...):** xuất thêm `"option_image_prompts": ["...", "...", "..."]` gồm **3 prompt tiếng Anh** vẽ tranh AI bằng Workers AI; ĐỒNG THỜI vẫn điền 3 khối ` ```svg ` line-art tối giản trong `"options"` (`viewBox="0 0 180 130"`, KHÔNG ghi chữ A/B/C) làm **hình fallback nhẹ**. QUY TẮC BẮT BUỘC CHO `option_image_prompts`:\n' +
        '      1) **Khác biệt rõ rệt về VẬT THỂ hoặc BỐI CẢNH CHÍNH:** 3 tranh A, B, C phải là 3 vật thể/bối cảnh khác nhau hoàn toàn để tranh vẽ ra dễ phân biệt 100% (VD: xe đạp vs xe buýt vs tàu hỏa; vali kéo vs ba lô vs túi xách tay; cây đàn guitar vs máy ảnh vs bộ cọ vẽ; rạp chiếu phim vs thư viện vs công viên). CẤM chỉ đổi chi tiết nhỏ khó nhìn như vị trí một món đồ tí hon hay hoa văn áo.\n' +
        '      2) **CẤM TUYỆT ĐỐI TỪ PHỦ ĐỊNH** (`no`, `without`, `not`, `never`, `empty`, `missing` — ngay cả `no text`/`no letters` cũng CẤM vì model vẽ dễ vẽ ngược lại!). Chỉ dùng cụm khẳng định thuần túy theo mẫu: `clean black-and-white textbook line-art illustration, isolated single subject on plain pure white background, centered composition, bold crisp outlines, <vật thể/bối cảnh chính>`.\n' +
        '      3) Tránh các từ dễ kích nhầm bộ lọc an toàn (`bed`, `bedroom`, `bath`, `shower`, `swimsuit`, `bikini`, `shorts`, `girl`, `boy`, `woman`, `man`, `hot`, `wet`, `wine`, `beer`, `knife`, `naked`), ưu tiên danh từ đồ vật & cảnh công cộng trung tính (`person`, `student`, `park`, `cafe`, `study desk`, `suitcase`, `umbrella`, `bicycle`, `backpack`, `jacket`, `juice cup`, `spoon`).\n' +
        '    • (CẤM `<script>`, `on*`, `<image>`, link ngoài trong SVG fallback).',
    );
  }
  if (parts.pet_listening_part2) {
    lines.push(
      `  ${idx++}) Cambridge B1 PET Listening Part 2 (${parts.pet_listening_part2} câu = ${parts.pet_listening_part2} hội thoại ngắn 2 người độc lập, 60–90 từ/câu): GỘP TOÀN BỘ ${parts.pet_listening_part2} câu thành **1 block \`\`\`audio ... \`\`\` DUY NHẤT DÙNG CHUNG CHO CẢ PART 2** và gán NGUYÊN VĂN GIỐNG HỆT NHAU vào \`"passage"\` của mọi câu trong Part 2 (đặt \`maxPlays: 1\`):\n` +
        '```audio\nurl: \ntitle: Part 2 — Short Conversations\nmaxPlays: 1\ntranscript: |\n  Narrator: Now look at Part Two. For each question, choose the correct answer. [pause 4s]\n  Narrator: Question 8. You will hear two friends talking about a new sports centre. [pause 5s]\n  Woman: ...\n  Man: ...\n  Narrator: Question 9. You will hear...\n```\n' +
        '    (LƯU Ý: Chỉ viết thoại MỖI CÂU 1 LẦN, KHÔNG tự ghi "Now listen again."; dùng `Narrator:` cố định đọc số câu + câu dẫn ngữ cảnh + `[pause 4s]` hoặc `[pause 5s]` để thí sinh kịp đọc 3 đáp án trước lượt `Man:`/`Woman:`/`Speaker A:`/`Speaker B:`, hoặc gán vai theo độ tuổi/vùng miền như `Child:`/`Elderly:`/`Grandpa:`/`Grandma:`/`Australian:`/`Indian:`/`American:`/`Irish:`/`Canadian:`/`Man (Australian):` khi phù hợp ngữ cảnh). TRONG "content": đặt câu dẫn ngắn + câu hỏi về ý chính (gist), thái độ, đồng ý/không đồng ý hoặc mục đích người nói. BẮT BUỘC đặt "question_type": "mcq" và mảng "options" CHỈ CÓ ĐÚNG 3 PHƯƠNG ÁN [A, B, C] ("correct_index" từ 0 đến 2 — TUYỆT ĐỐI KHÔNG thêm phương án thứ 4).',
    );
  }
  if (parts.pet_listening_part3) {
    const monoCount = parts.pet_listening_part3 > 8 ? 2 : 1;
    lines.push(
      `  ${idx++}) Cambridge B1 PET Listening Part 3 (${parts.pet_listening_part3} câu điền từ vào ghi chú / biểu mẫu tóm tắt, ${monoCount} bài độc thoại ~220–320 từ): các câu trong cùng bài độc thoại BẮT BUỘC gán NGUYÊN VĂN GIỐNG HỆT NHAU 1 block \`\`\`audio ... \`\`\` dùng chung vào \`"passage"\` (đặt \`maxPlays: 1\`, có dòng \`Narrator:\` mở đầu kèm \`[pause 12s]\` để thí sinh đọc trước câu hỏi, sau đó mới tới người nói chính đọc 1 LẦN DUY NHẤT):\n` +
        '```audio\nurl: \ntitle: Part 3 — Gap Fill Notes\nmaxPlays: 1\ntranscript: |\n  Narrator: Now look at Part Three. For each question, write the correct answer in the gap. Write one or two words or a number or a date or a time. You will hear a guide talking about a museum visit. [pause 12s]\n  Woman: Hello everyone...\n```\n' +
        '    BẮT BUỘC đặt "question_type": "short_answer", "options": [], "correct_index": 0, và "short_answers": ["<đáp án nghe trực tiếp>"] (CHỈ điền 1–2 từ tiếng Anh, con số, ngày tháng hoặc giờ xuất hiện nguyên dạng trong audio — KHÔNG đổi thì/dạng từ; có thể kèm biến thể viết tương đương nếu là giờ/ngày như ["5.30", "5:30"]). KHUYẾN KHÍCH có 1 chỗ trống nghe đánh vần tên riêng / tên phố / mã bằng chữ hoa nối gạch ngang trong `transcript` (VD `R-A-Y-M-O-N-D` hoặc `[spell:RAYMOND]`) để Azure TTS đọc tách rõ từng chữ cái (trong khi `short_answers` giữ nguyên từ ghép bình thường như `["Raymond"]`). TRONG "content": trình bày tờ thông tin tóm tắt thành **các mục nhỏ rõ ràng** (cùng tiêu đề chính ở dòng đầu mỗi câu, đặt thêm **1–2 dòng mồi không đục lỗ** kiểu `Location: City Museum`, `Day: Saturday` để tạo ngữ cảnh thật chuẩn đề Cambridge B1 Preliminary Revised 2020), giữ **đơn vị / ký hiệu tiền tệ / giờ giấc BÊN NGOÀI chỗ trống** (VD: `Ticket price: £ _______` → `short_answers: ["12"]`; `Starts at: _______ p.m.` → `short_answers: ["5.30", "5:30"]`; `Maximum weight: _______ kg` → `short_answers: ["15"]`) để chỉ chấm đúng từ/số cốt lõi; câu chữ xung quanh chỗ trống PHẢI paraphrase so với transcript, còn trong transcript có 1–2 chi tiết gây nhiễu tự nhiên.',
    );
  }
  if (parts.pet_listening_part4) {
    const intCount = parts.pet_listening_part4 > 8 ? 2 : 1;
    lines.push(
      `  ${idx++}) Cambridge B1 PET Listening Part 4 (${parts.pet_listening_part4} câu, ${intCount} bài phỏng vấn dài ~350–480 từ giữa MC/người dẫn và khách mời): các câu trong cùng bài phỏng vấn BẮT BUỘC gán NGUYÊN VĂN GIỐNG HỆT NHAU 1 block \`\`\`audio ... \`\`\` dùng chung vào \`"passage"\` (đặt \`maxPlays: 1\`, có \`Narrator:\` dẫn nhập + \`[pause 12s]\`, sau đó tới hội thoại \`Speaker A:\` / \`Speaker B:\` viết 1 LẦN DUY NHẤT):\n` +
        '```audio\nurl: \ntitle: Part 4 — Long Interview\nmaxPlays: 1\ntranscript: |\n  Narrator: Now look at Part Four. For each question, choose the correct answer. You will hear an interview with a young photographer called Sam. [pause 12s]\n  Speaker A: ...\n  Speaker B: ...\n```\n' +
        '    (`Speaker A:` là host, `Speaker B:` là khách mời — cũng có thể ghi vai vùng miền/độ tuổi như `Woman (Australian):` hoặc `Elderly:` nếu khách mời có quốc tịch/độ tuổi đặc thù; LUÔN có câu dẫn bối cảnh rõ ràng ở đầu lời mở đầu của `Narrator:` dạng `"You will hear an interview with [Name], who..."` + giữ `[pause 12s]`, và KHÔNG thêm khoảng lặng `[pause ...]` kéo dài ở cuối Part 4). Các câu hỏi đi theo ĐÚNG THỨ TỰ mạch cuộc trò chuyện, **ưu tiên dạng câu hỏi nối vế ngắn gọn, rõ ý** (VD: `"Why did Sam decide to..."`, `"Elena was surprised that the festival..."`, `"How does Sam feel about..."`), dùng paraphrase ở cả câu hỏi lẫn đáp án, kiểm tra chi tiết kết hợp cảm nhận/ý kiến của khách mời. BẮT BUỘC đặt "question_type": "mcq" và mảng "options" CHỈ CÓ ĐÚNG 3 PHƯƠNG ÁN [A, B, C] ("correct_index" từ 0 đến 2 — TUYỆT ĐỐI KHÔNG thêm phương án thứ 4).',
    );
  }
  if (parts.vstep_listening) {
    lines.push(
      `  ${idx++}) VSTEP Listening B1–C1 (${parts.vstep_listening} câu): phối hợp thông báo/hướng dẫn ngắn (1–2 câu/audio), hội thoại (3–4 câu/audio) và bài giảng học thuật ngắn (4–5 câu/audio), gán GIỐNG HỆT NHAU vào "passage" từng nhóm dưới dạng block markdown:\n` +
        '```audio\nurl: \nmaxPlays: 1\ntranscript: |\n  Man: ...\n  Woman: ...\n```\n' +
        '    (hoặc `Speaker A:` / `Narrator:` cho bài nói đơn; hỏi detail, purpose, inference, speaker intention).',
    );
  }
  if (parts.pet_writing_part1) {
    lines.push(
      `  ${idx++}) Cambridge B1 PET Writing Part 1 — Reply Email (${parts.pet_writing_part1} bài, BẮT BUỘC đặt "question_type": "writing", "options": [], "correct_index": 0): trong "passage" viết chuẩn cấu trúc sau:\n` +
        '<!--PET_WRITING:{"part":"part1_email"}-->\nRead this email from your English-speaking friend [Name] and the notes you have made.\n\nFrom: [Name]\nSubject: [Topic]\n\nHi!\n[Nội dung email thân mật ~65–95 từ đặt 3–4 vấn đề thực tế để phản hồi]\n...\n\nNotes:\n1. [Ghi chú ngắn gọn #1, VD: Great!]\n2. [Ghi chú #2, VD: Say which day you prefer]\n3. [Ghi chú #3, VD: Suggest what to bring]\n4. [Ghi chú #4, VD: Ask about the time/price]\n' +
        '    ("content" ghi ngắn: `Write an email to [Name] using all the notes (about 100 words).`; "explanation" viết 1 bài mẫu hoàn chỉnh ~95–115 từ tiếng Anh đạt mức B1+/Xuất sắc đáp ứng đủ 4/4 notes).',
    );
  }
  if (parts.pet_writing_part2_choice) {
    lines.push(
      `  ${idx++}) Cambridge B1 PET Writing Part 2 — Tự chọn Article hoặc Story (${parts.pet_writing_part2_choice} bài, BẮT BUỘC đặt "question_type": "writing", "options": [], "correct_index": 0): trong "passage" cung cấp ĐỦ CẢ 2 LỰA CHỌN chuẩn sau để thí sinh tự chọn 1 trong 2 khi làm bài:\n` +
        '<!--PET_WRITING:{"part":"part2_choice"}-->\n### Option 1: Article\n**Articles wanted!**\n*[Tiêu đề ngắn hấp dẫn]*\n[2–3 câu hỏi gợi mở kích thích chia sẻ quan điểm/kinh nghiệm cá nhân]\nWrite an article answering these questions and we will put it on our website!\n\n### Option 2: Story\nYour English teacher has asked you to write a story.\nYour story must begin with this sentence:\n> [1 câu mở đầu tiếng Anh B1 giàu tính gợi mở tình huống]\n' +
        '    ("content" ghi: `Choose ONE of these questions (Option 1: Article or Option 2: Story). Write your answer in about 100 words.`; "explanation" viết 2 bài mẫu tham khảo ngắn gọn ~100 từ cho cả Option 1 Article & Option 2 Story).',
    );
  }
  if (unselectedLabels.length > 0) {
    lines.push(`- CẤM tạo dạng không chọn: ${unselectedLabels.join(', ')}.`);
  }

  return lines;
}

function getProfilePromptSection(
  profile: PromptProfile,
  courseLabel: string,
  englishFocus?: EnglishFocus,
  englishParts?: EnglishPartsSelection,
  isMatrixCourse = false,
  isStatisticsCourse = false,
  hasHardQuestions = true,
  language: QuizLanguage = 'vi',
  isPhilosophyCourse = false,
): string[] {
  const highCogLine = hasHardQuestions
    ? '- Câu Vận dụng cao bậc Đại học phải kiểm tra tư duy thiết lập mô hình, kết hợp nhiều quy luật/định luật hoặc xử lý dữ kiện mới (tránh chỉ kéo dài phép tính cơ học); phương án nhiễu đại diện cho lỗi sai điều kiện áp dụng hoặc nhầm bước bản chất, không lộ liễu về độ lớn để đoán bừa.'
    : '- Câu mức Thông hiểu / Vận dụng vừa tập trung kiểm tra hiểu đúng bản chất định luật, điều kiện áp dụng và tính toán gọn sạch (KHÔNG ra bài toán Vận dụng cao đánh đố).';

  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ HÓA HỌC / KHTN:',
        '- Danh pháp IUPAC quốc tế (ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); CẤM tên phiên âm cũ (axit axetic, axeton, đồng, oxi, hiđro, benzen).',
        '- Công thức hóa học/ion/phương trình dùng $\\ce{...}$ (hoặc $$\\ce{...}$$); công thức toán/lượng tử/nhiệt động dùng $...$ / $$...$$.',
        '- Trọng tâm phân môn: Hóa đại cương/Lượng tử (de Broglie, 4 số lượng tử $n, l, m_l, m_s$, Slater, Lewis/VSEPR/VB/MO, tương tác liên phân tử); Nhiệt động/Động hóa/Hữu cơ (dấu $\\Delta H/\\Delta G/\\Delta S$, $K$, cơ chế). Nếu quy ước có thể khác giữa giáo trình (thứ tự $m_l$ từ $-l\\to +l$, spin $+1/2$ trước, trạng thái $(g)/(l)/(s)/(aq)$, giản đồ MO trộn $s$-$p$), BẮT BUỘC nêu rõ ngay trong đề.',
        highCogLine,
        '- Nhiễu từ lỗi Hóa phổ biến: nhầm tỉ lệ mol/cân bằng, ngược dấu $\\Delta H/\\Delta G/\\Delta S$, sai chắn Slater, nhầm hình học VSEPR/bậc liên kết MO, chất dư/hết, sai danh pháp IUPAC.',
      ];
    case 'math_it':
      if (isStatisticsCourse) {
        const decimalSample = language === 'en' ? '0.05' : '0,05';
        const decimalRule =
          language === 'en' ? 'dấu chấm thập phân (0.05, 1.96)' : 'dấu phẩy thập phân (0,05; 1,96)';
        return [
          'ĐẶC THÙ THỐNG KÊ (MATH137):',
          `- Công thức viết LaTeX $...$/$$...$$ ($\\bar{x}$, $\\sigma^2$, $\\chi^2$, $\\Phi(z)$); thống nhất ${decimalRule}.`,
          highCogLine,
          '- Nhiễu từ lỗi thống kê hay gặp (nhầm $z_{\\alpha/2}$ vs $t_{\\alpha/2}$, sai lầm loại I/II, sai bước làm tròn/đổi %), giữ cùng định dạng ở 4 phương án.',
          '- Phủ 5 mảng: (1) Xác suất & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$); (2) 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ), tổng thể/mẫu, tham số/thống kê mẫu, outlier; (3) Khoảng tin cậy & tìm ngược $n$/độ lệch chuẩn; (4) Kiểm định $H_0/H_1$ (1 phía/2 phía, $p$-value, $\\alpha = ' + decimalSample + '$, sai lầm loại I $\\alpha$ vs loại II $\\beta$); (5) Tương quan & Hồi quy ($\hat{y}=a+bx$, hệ số góc $b$, $R^2$).',
          '- Mọi câu dùng giá trị tới hạn ($z, t, \\chi^2, \\Phi(z)$) BẮT BUỘC ghi sẵn bảng tra và quy tắc làm tròn ngay trong đề.',
        ];
      }

      return [
        isMatrixCourse
          ? 'ĐẶC THÙ MA TRẬN / ĐẠI SỐ TUYẾN TÍNH (MATH160 — KTHP 60 PHÚT: 24 MCQ × 0,25đ + 8 TLN × 0,5đ = 10đ, KHÔNG MÁY TÍNH CẦM TAY):'
          : 'ĐẶC THÙ TOÁN HỌC / TIN HỌC:',
        isMatrixCourse
          ? '- Mọi công thức, ma trận, định thức, hệ PT viết LaTeX $...$/$$...$$ (VD: $\\frac{a}{b}$, $\\begin{pmatrix}1 & 0 \\\\ 0 & 1\\end{pmatrix}$).'
          : '- Công thức toán/tích phân/xác suất viết LaTeX $...$/$$...$$; Tin học đặt code/cú pháp ngắn trong backticks `...`.',
        highCogLine,
        isMatrixCourse
          ? '- Phân loại cao hơn đề giữa kỳ (tăng biến đổi đại số khéo, biện luận tham số, suy luận từ đẳng thức ma trận & ánh xạ/trị riêng) nhưng giải tay gọn trong 1–2 phút: ưu tiên số nguyên nhỏ (-3..3), nhiều 0, 1, -1, ma trận tam giác/đối xứng, det đẹp (±1, ±2, ±3), $P_A(\\lambda)=\\det(A-\\lambda I)$ nghiệm nguyên đẹp; acgumen chính ghi rõ khoảng $(-\\pi, \\pi]$. CẤM ma trận 3×3, 4×4 số lớn/lẻ.'
          : '- Nhiễu từ lỗi tính toán/thuật toán (sai dấu, thiếu điều kiện biên, nhầm chỉ số/độ phức tạp, sai biến đổi), giữ cùng định dạng 4 phương án.',
        ...(isMatrixCourse
          ? [
              '- VECTƠ RIÊNG: 4 phương án đôi một KHÔNG tỉ lệ với nhau (CẤM tạo nhiễu là bội $t\\vec{v} \\neq \\vec{0}$ của đáp án đúng).',
              '- 5 kỹ thuật ra đề: (1) Đếm/nhận diện mệnh đề đúng (bẫy ma trận vuông, $\\det(A)\\neq 0$, $AB=BA$); (2) Tính tay nhanh det, hạng, trace, phần tử $A^{-1}$, tích, nghiệm; (3) Biện luận tham số $m$ (khả nghịch, hạng $r$, nghiệm duy nhất/vô nghiệm/vô số/không tầm thường, chéo hóa — bẫy thiếu điều kiện đủ số chiều không gian riêng); (4) Khái quát cấp $n\\times n$, $A^{2026}$, det quy nạp/Vandermonde (bẫy $n-1$ vs $n+1$, dấu $(-1)^n$ vs $(-1)^{n(n-1)/2}$); (5) Suy ngược từ $A^2-3A+2I=O$ tìm $A^{-1}$, $\\det(A+I)$, trị riêng (bẫy chia cho ma trận hoặc $A^2=A\\Rightarrow A=I,O$).',
              '- Bẫy 6 chương: Ánh xạ/phép thế (ngược $g\\circ f$, nhân trái→phải, sai dấu $\\text{sgn}(\\sigma)$); Ma trận/det/$A^{-1}$ ($AX=B\\Rightarrow X=BA^{-1}$, $(AB)^T=A^TB^T$, quên $k^n$ trong $\\det(kA)$, quên chuyển vị $A_{ji}$); Hạng/Hệ PTTT ($r(AB)\\le\\min\\{r(A),r(B)\\}$, $\\det(A)=0$ tưởng luôn vô nghiệm); GTR/VTR/Chéo hóa (chọn $\\vec{0}$ làm VTR, lệch cột $P,D$, nhầm $D=P^{-1}AP$ vs $PAP^{-1}$).',
              '- Dạng chuẩn đề cương & tư duy nhanh (1–2p): hệ thuần nhất (hệ nghiệm cơ sở, số chiều), hệ thiếu PT (2 PT, 4 ẩn) hỏi tổ hợp tuyến tính $x+2y+3t$; giải $AX=B, XA=B, AXC=I_3$; tìm cặp $(X,Y)$ để $f(x)$ song ánh (bẫy ngoặc tròn/vuông), nghịch ảnh $f^{-1}([a;b))$, phép thế lũy thừa lớn $(\\sigma^{2026}(1), \\sigma^{-2027}(2))$ theo chu trình, PT $\\sigma\\circ\\tau^2=\\tau^3\\circ\\sigma$; tìm $m$ để $X=(1;m)^T$ là VTR / $\\lambda$ là GTR, cho các GTR tính nhanh $\\det(A^2+I_3)$ hoặc $Av=\\lambda v$ tính $(A^2-3A+I)v$; chéo hóa $P^{-1}CP=D$ tính $A^n$ ($A^{10}, A^{2026}=PD^nP^{-1}$).',
              '- Bài toán thực tế (ưu tiên câu "hard" & "short_answer"): (1) Cân bằng phản ứng hóa học ($\\ce{...}$) bằng hệ thuần nhất; (2) Phân bổ nguồn lực/sản xuất 2–3 SP ra số nguyên đẹp; (3) Phân bổ vốn đầu tư theo bảng tỷ suất %; (4) Chuỗi Markov 2 trạng thái (ma trận chuyển dịch $P$, GTR/VTR, thị phần sau 1–2 kỳ hoặc cân bằng dài hạn, đáp số ≤ 4 ký tự như `0,6`, `40`, `0,75`); (5) Dãy truy hồi tuyến tính $u_{n+2}=au_{n+1}+bu_n$ bằng chéo hóa ma trận.',
              '- Nhiễu đặc trưng: bộ đối xứng 2 cặp cho tham số (`m=1, m=-1, m≠1, m≠-1`) hoặc lũy tiến theo bước giải; "explanation" nêu ngắn gọn mẹo tính tay nhanh.',
            ]
          : []),
      ];
    case 'english': {
      const hasCustomParts = getEnglishPartsTotal(englishParts) > 0;
      const isThptEng = hasThptEnglishParts(englishParts);
      const hasPet3Opt =
        Number(englishParts?.pet_part1) > 0 ||
        Number(englishParts?.pet_listening_part1) > 0 ||
        Number(englishParts?.pet_listening_part2) > 0 ||
        Number(englishParts?.pet_listening_part4) > 0;
      const hasPet8Opt =
        Number(englishParts?.pet_part2) > 0 || Number(englishParts?.pet_part4) > 0;
      const hasPetShortAns =
        Number(englishParts?.pet_part6) > 0 || Number(englishParts?.pet_listening_part3) > 0;
      const expLang =
        language === 'en'
          ? 'Tiếng Anh học thuật ngắn gọn (100% EN)'
          : 'Tiếng Việt ngắn gọn';
      const hasPetWriting =
        Number(englishParts?.pet_writing_part1) > 0 ||
        Number(englishParts?.pet_writing_part2_choice) > 0;
      const optSpecDesc =
        hasPet3Opt || hasPet8Opt || hasPetShortAns || hasPetWriting
          ? '"options" chuẩn từng phần (3 lựa chọn A–C cho PET Part 1 / PET Listening Part 1,2,4; 8 lựa chọn A–H cho PET Part 2 & Part 4; "options": [] + "short_answers" cho PET Part 6 Open Cloze & PET Listening Part 3; "question_type": "writing" + "options": [] cho PET Writing; 4 lựa chọn A–D cho các phần khác)'
          : '4 "options"';
      return [
        isThptEng
          ? 'ĐẶC THÙ TIẾNG ANH ĐỀ MINH HỌA THPT 2025–2026 (BỘ GD&ĐT):'
          : 'ĐẶC THÙ TIẾNG ANH QUỐC TẾ (PET / TOEIC / VSTEP / IELTS / GRAMMAR):',
        `- "passage" (nếu có), "content" và ${optSpecDesc} viết 100% Tiếng Anh CEFR ${
          isThptEng ? 'B1–B2 chuẩn Đề Minh Họa THPT Quốc gia' : 'chuẩn chứng chỉ (A2–C1)'
        }; riêng "explanation" viết bằng ${expLang}, chỉ rõ từ vựng/collocation/ngữ pháp hoặc dẫn chứng đoạn văn.`,
        ...(isThptEng
          ? []
          : [
              '- CHỐNG LỘ CHÉO: Câu Vocab & Grammar TUYỆT ĐỐI KHÔNG trích câu, tên nhân vật hay ngữ cảnh từ các đoạn Part 1, Part 3, Part 5.',
            ]),
        ...(hasCustomParts
          ? getEnglishPartsPromptLines(englishParts!)
          : getEnglishFocusLines(englishFocus)),
      ];
    }
    case 'politics_law':
      return [
        isPhilosophyCourse
          ? 'ĐẶC THÙ TRIẾT HỌC MÁC – LÊNIN (PHIS105 — CHUẨN HNUE):'
          : 'ĐẶC THÙ TRIẾT HỌC / LLCT / PHÁP LUẬT / GDQP:',
        '- Văn phong tiếng Việt học thuật chuẩn giáo trình, bám sát khái niệm/phạm trù/quy luật (hoặc điều luật/mốc lịch sử), phần dẫn cô đọng, không lạm dụng LaTeX.',
        '- Kết hợp 4 dạng: (1) Hoàn thiện mệnh đề kinh điển; (2) Chọn phát biểu đúng / "chưa chuẩn xác" (CẤM phủ định kép); (3) Sắp xếp tiến trình (VD: trực quan sinh động → tư duy trừu tượng → thực tiễn); (4) Phân tích tình huống & giải mã ngữ liệu (câu medium/hard). Tránh hỏi học vẹt kiểu "Theo tác giả X ở trang Y...".',
        ...(isPhilosophyCourse
          ? [
              '- 4 DẠNG NGỮ LIỆU VẬN DỤNG HNUE (medium/hard): (1) Tư tưởng/học thuyết cổ điển (Âm dương, Ngũ hành, triết học cổ Đông–Tây) → xác định nguyên lý/quy luật phép biện chứng duy vật; (2) Thơ ca/ca dao/tục ngữ/hình tượng văn học (kèm dịch nghĩa nếu là thơ Hán-Việt; KHÔNG tự bịa sai tác phẩm kinh điển) → nhận diện nguyên lý/quy luật/cặp phạm trù/lập trường (Biện chứng khách quan, Siêu hình, Duy tâm...); (3) Tình huống thực tiễn sư phạm/chuyển đổi số/AI/sản xuất → hỏi nguyên tắc phương pháp luận (Toàn diện, Phát triển, Lịch sử – cụ thể, Biện chứng khách quan...); (4) Chủ trương, đường lối trong Văn kiện, Nghị quyết các kỳ Đại hội Đảng (công cuộc Đổi mới từ Đại hội VI, định hướng Đại hội XIII, kinh tế thị trường định hướng XHCN, thời kỳ quá độ lên CNXH ở Việt Nam, Nhà nước pháp quyền XHCN, phát huy nhân tố con người, kết hợp sức mạnh dân tộc và thời đại...) → xác định cơ sở lý luận / nguyên lý / quy luật / cặp phạm trù / nguyên tắc phương pháp luận Triết học Mác – Lênin được vận dụng (tránh hỏi học vẹt số liệu/năm tháng khô khan nếu không có trong tài liệu; KHÔNG tự bịa số hiệu nghị quyết hay trích dẫn nguyên văn nếu tài liệu không cung cấp). 4 đáp án phải cùng cấp độ khái niệm; "explanation" chỉ rõ chi tiết ánh xạ vào nguyên lý/quy luật.',
            ]
          : []),
        '- Kỹ thuật nhiễu: đánh tráo thuật ngữ gần nghĩa (thế giới quan ↔ phương pháp luận, tồn tại XH ↔ ý thức XH, điều kiện ↔ nguyên nhân, cái chung ↔ cái tất nhiên); đảo chiều nhân–quả / vật chất–ý thức; ghép đúng từ khóa nhưng sai logic; dùng góc nhìn vật lý hẹp bẫy phạm trù triết học (đồng nhất vật chất với vật thể, vận động với di chuyển cơ học).',
      ];
    case 'pedagogy_psych':
      return [
        'ĐẶC THÙ TÂM LÍ HỌC GIÁO DỤC / GIÁO DỤC HỌC / PPDH (HNUE):',
        '- Đủ 3 tầng: (1) Nhận biết khái niệm/quy luật/đặc trưng lứa tuổi/tác giả (gắn bản chất, tránh hỏi học vẹt "Theo tác giả X trang Y..."); (2) Thông hiểu–So sánh cặp khái niệm (động cơ ↔ hứng thú, ghi nhớ máy móc ↔ có ý nghĩa, nhận thức ↔ tự ý thức), cơ chế lứa tuổi, câu 3 đúng–1 lệch bản chất (CẤM phủ định kép); (3) Tình huống sư phạm lớp học/gia đình gọn ("passage" nếu dùng chung nhiều câu) → chọn cách ứng xử tối ưu theo CT GDPT 2018.',
        '- Kỹ thuật nhiễu: (a) Bẻ từ khóa vai trò ("tiền đề vật chất", "chủ đạo", "quyết định trực tiếp" ↔ "quyết định tuyệt đối", "yếu tố duy nhất"); (b) 4 phương án đều có lý về đạo đức/sư phạm nhưng chỉ 1 phương án trúng trọng tâm; (c) Lệch lứa tuổi (gán THCS cho THPT) hoặc thiếu ý, ranh giới khái niệm rõ ràng.',
        '- CẤM hỏi số liệu điều tra/khảo sát thực nghiệm minh họa vụn vặt ("615 học sinh...", tên địa phương, % khảo sát cục bộ).',
      ];
    case 'general':
    default:
      return [
        `ĐẶC THÙ HỌC PHẦN "${courseLabel}":`,
        '- Giữ đúng hệ khái niệm chuẩn của học phần (CẤM chèn ví dụ Hóa học nếu không phải môn Hóa); chỉ dùng LaTeX khi có công thức; dùng "passage" nếu nhiều câu chung ngữ liệu.',
      ];
  }
}

export function resolveQuizFormatCounts(params: {
  quizFormat?: QuizFormat;
  questionCount?: number;
  mcqCount?: number;
  trueFalseCount?: number;
  shortAnswerCount?: number;
  multiSelectCount?: number;
  dropdownMatchCount?: number;
  isEnglish?: boolean;
}): {
  format: QuizFormat;
  mcqCount: number;
  trueFalseCount: number;
  shortAnswerCount: number;
  multiSelectCount: number;
  dropdownMatchCount: number;
  totalCount: number;
} {
  const totalFallback = Math.max(1, Math.round(Number(params.questionCount) || 10));
  if (params.isEnglish || !params.quizFormat || params.quizFormat === 'mcq_only') {
    return {
      format: 'mcq_only',
      mcqCount: totalFallback,
      trueFalseCount: 0,
      shortAnswerCount: 0,
      multiSelectCount: 0,
      dropdownMatchCount: 0,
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
      multiSelectCount: 0,
      dropdownMatchCount: 0,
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
      multiSelectCount: 0,
      dropdownMatchCount: 0,
      totalCount: sa,
    };
  }
  let mcq = Math.max(0, Math.round(Number(params.mcqCount ?? 12)));
  let tf = Math.max(0, Math.round(Number(params.trueFalseCount ?? 2)));
  const sa = Math.max(0, Math.round(Number(params.shortAnswerCount ?? 0)));
  const ms = Math.max(0, Math.round(Number(params.multiSelectCount ?? 0)));
  const dm = Math.max(0, Math.round(Number(params.dropdownMatchCount ?? 0)));
  if (!Number.isFinite(mcq)) mcq = 0;
  if (!Number.isFinite(tf)) tf = 0;
  const safeSa = Number.isFinite(sa) ? sa : 0;
  const safeMs = Number.isFinite(ms) ? ms : 0;
  const safeDm = Number.isFinite(dm) ? dm : 0;
  if (mcq + tf + safeSa + safeMs + safeDm <= 0) {
    return {
      format: 'mixed_gdpt_2025',
      mcqCount: 12,
      trueFalseCount: 2,
      shortAnswerCount: 0,
      multiSelectCount: 0,
      dropdownMatchCount: 0,
      totalCount: 14,
    };
  }
  return {
    format: 'mixed_gdpt_2025',
    mcqCount: mcq,
    trueFalseCount: tf,
    shortAnswerCount: safeSa,
    multiSelectCount: safeMs,
    dropdownMatchCount: safeDm,
    totalCount: mcq + tf + safeSa + safeMs + safeDm,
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
  tfQuestionCount?: number;
  hasHardQuestions?: boolean;
}): string[] {
  const isPsych = Boolean(opts?.isEducationPsych);
  const spec = resolveTrueFalseSubSpec(isPsych, opts?.tfSubItemCount);
  const tfCount = opts?.tfQuestionCount ?? 1;
  const hasHard = opts?.hasHardQuestions ?? true;

  if (!isPsych) {
    return [
      'QUY TẮC CÂU ĐÚNG / SAI 4 Ý (a, b, c, d — CHUẨN GDPT 2025):',
      '- Gán "question_type": "true_false", "correct_index": 0; "content" nêu 1 ngữ cảnh chung (ngữ liệu dài đặt vào "passage"); "options" gồm đúng 4 mệnh đề khẳng định độc lập.',
      `- Tăng dần tư duy: a) Nhận biết -> b) Thông hiểu -> c) Vận dụng -> d) ${hasHard ? 'Vận dụng cao' : 'Vận dụng vừa / Tổng hợp'}.`,
      '- "tf_answers" gồm 4 boolean khớp 1-1; phân bố đa dạng (2Đ-2S, 3Đ-1S, 1Đ-3S, tránh lặp 1 mẫu cố định); "explanation" giải thích đủ 4 dòng a)–d).',
    ];
  }

  const countInstruction = spec.fixedCount
    ? `${spec.fixedCount} mệnh đề khẳng định độc lập (a–${getTrueFalseSubLabel(spec.fixedCount - 1)})`
    : '4–10 mệnh đề khẳng định độc lập (biến thiên K trong [4, 10])';

  const tfDiversityRule =
    !spec.fixedCount && tfCount > 1
      ? '- Phân bổ đa dạng số lượng ý K (4–10) giữa các câu, KHÔNG ra tất cả các câu cùng số ý.'
      : '';

  const tfAnswersRule = spec.fixedCount
    ? `- "tf_answers" có đúng ${spec.fixedCount} boolean khớp 1-1 với "options"; phân bố đa dạng (2Đ-2S, 3Đ-1S, 1Đ-3S...).`
    : '- "tf_answers" có độ dài đúng bằng số phần tử trong "options" (4–10), khớp 1-1; phân bố đa dạng.';

  const tfExplanationRule = spec.fixedCount
    ? `- "explanation" giải thích đủ ${spec.fixedCount} dòng a)–${getTrueFalseSubLabel(spec.fixedCount - 1)}).`
    : '- "explanation" giải thích đủ K dòng từ a) đến hết K ý.';

  return [
    `QUY TẮC CÂU ĐÚNG / SAI (${spec.rangeText} — CHUẨN TÂM LÍ HỌC GIÁO DỤC HNUE):`,
    '- Gán "question_type": "true_false", "correct_index": 0; "content" nêu 1 bối cảnh chung (ngữ liệu dài đặt vào "passage").',
    tfCount > 1
      ? '- Kết hợp cả tình huống sư phạm thực tế và nhận định lý thuyết cốt lõi (bẫy cặp từ khóa bản chất: lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể...).'
      : '- Có thể dùng tình huống sư phạm thực tế hoặc nhận định lý thuyết cốt lõi (bẫy cặp từ khóa bản chất: lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể...).',
    `- "options" chứa ${countInstruction}.`,
    tfDiversityRule,
    tfAnswersRule,
    tfExplanationRule,
  ].filter(Boolean);
}

function getShortAnswerGdptRules(isMatrixCourse: boolean, shortCount = 1): string[] {
  return [
    'QUY TẮC TRẢ LỜI NGẮN ("question_type": "short_answer" — CHUẨN GDPT 2025–2026):',
    '- Gán "options": [], "correct_index": 0, "short_answers": ["<đáp số duy nhất>"].',
    '- Đáp số BẮT BUỘC là SỐ NGUYÊN hoặc SỐ THẬP PHÂN HỮU HẠN ≤ 4 KÝ TỰ (tính cả "-" và ","; dùng dấu ","; CẤM phân số a/b, căn thức, π/e, chữ, đơn vị). Nếu đáp số gốc lẻ/mũ lớn, đề bài phải ghi sẵn hằng số, quy đổi hoặc dạng $a\\times 10^{-n}$ (hỏi $a$) và quy cách làm tròn.',
    shortCount > 1
      ? '- Tối đa 1–2 câu đếm mệnh đề đúng (4–6 ý, đáp số nguyên); phần lớn ưu tiên bài toán định lượng.'
      : '- Dùng bài toán tính toán hoặc đếm mệnh đề đúng (đáp số nguyên).',
    '- Giải nháp xong 100% ngoài đầu trước khi ghi JSON; chỉ trình bày các bước giải cuối cùng gọn sạch trong "explanation" và khóa "short_answers" khớp 100% với kết luận cuối của "explanation" (chỉ làm tròn ở bước cuối).',
    ...(isMatrixCourse
      ? [
          '- MÔN MA TRẬN: đáp số chỉ là số nguyên/thập phân gọn (như -3, 0,5, -1,5, 12) từ định thức, trace, hạng $r(A)$, phần tử $a_{ij}$ của $A^{-1}$, tham số $m$ hoặc tổng nghiệm/trị riêng (CẤM bắt điền cả ma trận/vectơ); được nhân hệ số khử mẫu (VD hỏi $4b_{23}$, $b_{11}+2b_{22}-b_{12}$, $3(m_0+a+c+e)$) hoặc cho sẵn ma trận mở rộng Gauss-Jordan đã biến đổi một nửa $(X \\mid I_3) \\to (\\dots)$ rồi hỏi phần tử nghịch đảo/biện luận.',
        ]
      : []),
  ];
}

function buildLanguagePromptSection(language?: QuizLanguage, profile?: PromptProfile): string[] {
  if (language !== 'en') return [];
  if (profile === 'english') {
    return [
      'NGÔN NGỮ: 100% Tiếng Anh học thuật cho "passage", "content", "options" và "explanation" (không trộn tiếng Việt).',
    ];
  }
  return [
    'NGÔN NGỮ (ENGLISH-MEDIUM INSTRUCTION):',
    '- Viết TOÀN BỘ "passage", "content", "options", mệnh đề Đ/S và "explanation" bằng Tiếng Anh học thuật chuẩn chuyên ngành (danh pháp IUPAC cho Hóa học, thuật ngữ chuẩn giáo trình EN, KHÔNG dịch word-by-word; giữ nguyên LaTeX $\\ce{...}$, $...$).',
  ];
}

function buildPurposePromptSection(purpose?: QuizPurpose, profile?: PromptProfile): string[] {
  if (purpose === 'learn_new') {
    return [
      'CHẾ ĐỘ — HỌC BÀI MỚI:',
      '- Sắp xếp tuyến tính: Khái niệm nền → Bản chất/Cơ chế → Ví dụ → So sánh dễ nhầm; hỏi trực diện, hạn chế bẫy tiểu tiết.',
      '- "explanation" kiểu gia sư: giải thích rõ bản chất đáp án đúng, vì sao các ý kia sai và mẹo nhớ nhanh.',
    ];
  }
  const expDetail =
    profile === 'english'
      ? 'giải thích ngắn 1–2 câu chỉ thẳng căn cứ từ vựng/ngữ pháp hoặc dẫn chứng đoạn văn.'
      : 'câu lý thuyết gọn 1–2 câu; câu tính toán hoặc nhiều nhận định (4–6 ý) nêu ngắn gọn bước giải / đúng–sai từng ý trước khi chốt đáp án.';
  return [
    'CHẾ ĐỘ — KIỂM TRA (THI THỰC CHIẾN):',
    '- Có thể sinh theo khối ("easy" → "medium" → "hard") để giữ đúng quota; các câu BẮT BUỘC độc lập hoàn toàn.',
    '- Áp dụng đầy đủ bẫy thi cử; giới hạn câu phủ định ≤ 15–20% đề và viết HOA từ phủ định (KHÔNG đúng, CHƯA chính xác).',
    `- "explanation" (chấm thi): ${expDetail}`,
  ];
}

export function buildTopicDirectiveSection(
  topic: string,
  task: 'quiz' | 'study_note' = 'quiz',
  courseLabel?: string,
): string[] {
  const clean = topic.trim();
  if (!clean) return [];

  if (courseLabel) {
    const norm = (s: string) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const nTopic = norm(clean);
    const nCourse = norm(courseLabel);
    if (nTopic && nCourse && (nTopic === nCourse || nCourse.endsWith(` ${nTopic}`))) {
      return [];
    }
  }

  if (task === 'study_note') {
    return [
      `CHỈ THỊ TRỌNG TÂM CỦA TÁC GIẢ (ƯU TIÊN SỐ 1): "${clean}".`,
      '- 90%–99% dung lượng phải xoay quanh trực tiếp chủ đề/phạm vi trên và đúng định hướng lý thuyết vs. bài tập của tác giả.',
    ];
  }

  return [
    `CHỈ THỊ TRỌNG TÂM CỦA TÁC GIẢ (ƯU TIÊN SỐ 1 — GHI ĐÈ MẶC ĐỊNH): "${clean}".`,
    '- Phạm vi: ≥ 90–95% câu hỏi xoáy sâu đúng chương/mục/mảng kiến thức này. Thiên hướng: nếu chỉ định lý thuyết/bản chất → ~99% lý thuyết; nếu chỉ định bài tập/tính toán → ~99% bài tập vận dụng. Giữ đúng sắc thái yêu cầu xuyên suốt đề.',
  ];
}

function buildSourceVisualRules(
  profile: PromptProfile,
  isMatrixCourse: boolean,
  isStatisticsCourse: boolean,
): string[] {
  const items: string[] = [
    'Bảng dữ kiện / Output thống kê: chuyển sang Bảng Markdown trong "passage" hoặc "content".',
  ];
  if (profile === 'chemistry') {
    items.push(
      'Công thức cấu tạo Hóa học 2D: dùng block ```smiles (1 chuỗi SMILES chuẩn, VD: CC(=O)O); CẤM vẽ phân tử bằng SVG.',
    );
  }
  if (
    profile === 'politics_law' ||
    profile === 'pedagogy_psych' ||
    profile === 'general' ||
    (profile === 'math_it' && !isMatrixCourse && !isStatisticsCourse)
  ) {
    items.push(
      'Sơ đồ tư duy / Lưu đồ / Timeline: dùng block ```mermaid (bọc nhãn tiếng Việt/ngoặc trong "...", VD: A["Khái niệm"], escape \\" và \\n).',
    );
  }
  if (profile === 'chemistry' || profile === 'math_it' || profile === 'general') {
    items.push(
      'Biểu đồ số liệu / Đồ thị hàm số: dùng block ```chart chứa JSON chuẩn (type: "bar"|"line"|"pie" với labels/series hoặc "function" với xDomain/yDomain/functions; escape \\" và \\n).',
    );
  }
  if (profile === 'chemistry' || (profile === 'math_it' && !isStatisticsCourse) || profile === 'general') {
    items.push(
      'Hình phẳng / Mạch điện / Thí nghiệm: dùng block ```svg (viewBox="0 0 360 220", stroke/fill="currentColor", escape \\" và \\n, không <script>).',
    );
  }
  items.push(
    'Hình minh họa phức tạp (đồ thị hàm số, hình học, mạch điện, sơ đồ thí nghiệm, biểu đồ, bản đồ, ảnh giải phẫu, phổ... không tái tạo chính xác bằng Markdown): TUYỆT ĐỐI KHÔNG tự bịa mô tả thay thế hay bỏ qua câu đó — bắt buộc đặt "needs_image": true và "image_hint": "Mô tả vị trí/nội dung hình cần chèn (VD: Đồ thị hàm số y=f(x) ở Câu 12)" trong object câu hỏi.',
  );
  return [
    '- XỬ LÝ TÀI LIỆU PDF/ẢNH & TRÍCH DẪN: Chỉ đặt "..." khi chắc chắn nguyên văn (diễn giải dùng "Theo quan điểm của..."); nếu dùng chung "passage", mỗi câu vẫn độc lập đáp án. CẤM hỏi dựa vào hình ngoài đề; khi cần giữ bảng/hình từ tài liệu:',
    ...items.map((item, idx) => `  ${idx + 1}) ${item}`),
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
  const isStatisticsCourse = isStatisticsCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const isEducationPsych = isEducationPsychCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const isPhilosophyCourse = isPhilosophyCourseContext({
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
    multiSelectCount: params.multiSelectCount,
    dropdownMatchCount: params.dropdownMatchCount,
    isEnglish: profile === 'english',
  });
  const effectiveCount =
    profile === 'english' && partsTotal > 0 ? partsTotal : resolvedFormat.totalCount;
  const difficultyDist = resolveDifficultyDistribution(
    params.difficulty,
    effectiveCount,
    params.customDifficultyRatios,
  );
  const hasHardQuestions = difficultyDist.hardCount > 0;
  const englishBreakdown =
    profile === 'english' && partsTotal > 0 ? buildEnglishPartsSummary(sanitizedParts) : '';

  const educationPsychMcqDistributionRule =
    isEducationPsych && resolvedFormat.mcqCount > 0
      ? [
          '- ĐA DẠNG PHẦN I TLGD HNUE: Kết hợp câu trích dẫn quan điểm kinh điển (J. Watson, J. Piaget, L.X. Vưgotxki...), câu trực diện ngắn ("Đặc điểm nào không...", "Vì sao...") và câu tình huống sư phạm thực tế.',
          ...(resolvedFormat.mcqCount >= 60
            ? (() => {
                const theoryCount = Math.round(resolvedFormat.mcqCount * 0.625);
                const scenarioCount = resolvedFormat.mcqCount - theoryCount;
                return [
                  `- PHÂN BỔ ${resolvedFormat.mcqCount} CÂU ABCD: ~60–65% lý thuyết (~${theoryCount} câu) và ~35–40% tình huống sư phạm (~${scenarioCount} câu).`,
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
          `- THANG ĐIỂM TLGD: ${resolvedFormat.trueFalseCount} câu Đ/S 4 ý chấm tuyến tính đều (64 ABCD + 4 Đ/S 4 ý = mỗi ý Đ/S và mỗi câu ABCD đều 0,125đ).`,
        ]
      : [];

  const hasCalculationFocus =
    profile === 'chemistry' || profile === 'math_it' || profile === 'general';

  const hasPetMixedOptionShapes =
    profile === 'english' &&
    (Number(sanitizedParts.pet_part1) > 0 ||
      Number(sanitizedParts.pet_part2) > 0 ||
      Number(sanitizedParts.pet_part4) > 0 ||
      Number(sanitizedParts.pet_part6) > 0 ||
      Number(sanitizedParts.pet_listening_part1) > 0 ||
      Number(sanitizedParts.pet_listening_part2) > 0 ||
      Number(sanitizedParts.pet_listening_part3) > 0 ||
      Number(sanitizedParts.pet_listening_part4) > 0);

  const mcqRules =
    profile === 'english'
      ? [
          'QUY TẮC CHỐNG ĐOÁN MÒ & CHUẨN MCQ TIẾNG ANH:',
          hasPetMixedOptionShapes
            ? '- SỐ PHƯƠNG ÁN THEO TỪNG PHẦN: PET Reading Part 1 & PET Listening Part 1/2/4 CHỈ CÓ ĐÚNG 3 phương án ("options" dài đúng 3 phần tử A, B, C, "correct_index" 0..2); PET Reading Part 2 & Part 4 BẮT BUỘC CÓ ĐÚNG 8 phương án ("options" dài 8 phần tử A–H, "correct_index" 0..7); PET Reading Part 6 (Open Cloze) & PET Listening Part 3 BẮT BUỘC dùng "question_type": "short_answer" ("options": [], "short_answers": ["..."]); các phần trắc nghiệm còn lại dùng 4 phương án A, B, C, D. Trong cùng 1 câu, các options tương đương độ dài (chênh ≤ 20–30%), cùng từ loại/cấu trúc; KHÔNG chêm chú thích/dịch nghĩa trong (...) vào riêng đáp án đúng; CẤM phương án gộp ("All/None of the above", "Both A and B").'
            : '- 4 options tương đương độ dài (chênh ≤ 20–30%), cùng từ loại/cấu trúc; KHÔNG chêm chú thích/dịch nghĩa trong (...) vào riêng đáp án đúng; CẤM phương án gộp ("All/None of the above", "Both A and B"); KHÔNG copy nguyên văn từ khóa câu dẫn vào riêng đáp án đúng (paraphrase ở B1).',
          '- CẤM TỪ TUYỆT ĐỐI làm lộ đáp án sai (only, never, always, every, completely, solely, exclusively, merely / chỉ, không bao giờ, luôn luôn, mọi, tất cả, hoàn toàn, duy nhất, tuyệt đối); giữ giọng trung tính ngang nhau.',
          '- CÂN BẰNG SẮC THÁI TÍCH CỰC/TIÊU CỰC: các options theo dạng cùng sắc thái, cân bằng 2–2 hoặc nhóm đa số (đáp án đúng không đứng lẻ loi 1 sắc thái).',
          '- CẤM GẮN CHỮ CÁI ĐÁP ÁN TRONG "explanation": TUYỆT ĐỐI CẤM nhắc chữ cái vị trí (A, B, C, D, option A/B/C/D, answer C/D) trong "explanation" vì hệ thống sẽ đảo ngẫu nhiên thứ tự phương án khi thi; bắt buộc giải thích trực tiếp bằng nội dung/từ vựng cốt lõi của đáp án đúng và vì sao các nội dung nhiễu sai (CHỈ giữ (1)–(k) cho các nhận định cố định nằm trong đề bài "content").',
          '- Tránh lặp cùng "correct_index" liên tiếp; câu nhiều ý dùng \\n\\n tách câu dẫn và \\n từng ý.',
        ]
      : [
          ...(resolvedFormat.mcqCount > 0
            ? [
                'QUY TẮC CHỐNG ĐOÁN MÒ CHO CÂU MCQ ("question_type": "mcq"):',
                '- 4 phương án A, B, C, D tương đương độ dài (chênh ≤ 20–30%), văn phong & mức độ trừu tượng (nhất là câu xác định khái niệm/nguyên tắc/kĩ năng); KHÔNG chêm giải thích/ví dụ trong (...) vào riêng đáp án đúng; CẤM phương án gộp ("Tất cả đều đúng", "Cả A và B..."); không copy từ khóa câu dẫn vào riêng đáp án đúng.',
                `- CẤM TỪ TUYỆT ĐỐI làm lộ đáp án sai: chỉ, chỉ có/khi, không bao giờ, luôn luôn, mọi, tất cả, hoàn toàn, duy nhất, tuyệt đối (only, never, always, every, completely, solely, exclusively, merely)${profile === 'math_it' || profile === 'chemistry' ? ' (trừ khi thuộc nguyên văn định nghĩa/định lý)' : ''}; phương án nhiễu chỉ sai do nhầm cơ chế, ngược nhân–quả, sai điều kiện hoặc đánh tráo khái niệm.`,
                '- CÂN BẰNG SẮC THÁI TÍCH CỰC/TIÊU CỰC: 4 phương án theo dạng 4 cùng sắc thái, 2–2, hoặc 3–1 (đáp án đúng nằm trong nhóm 3 câu cùng sắc thái, CẤM đứng lẻ loi 1 sắc thái).',
                hasCalculationFocus
                  ? '- Câu ≥ 2 vế ưu tiên đối xứng 2x2; câu tính toán giữ cùng định dạng/đơn vị/số chữ số thập phân ở cả 4 phương án.'
                  : '- Câu ≥ 2 vế ưu tiên đối xứng 2x2 (VD: tăng–tăng, tăng–giảm, giảm–tăng, giảm–giảm).',
                hasHardQuestions || params.purpose !== 'learn_new'
                  ? [
                      '- BẪY ĐÚNG GIÁO TRÌNH NHƯNG LẠC TRỌNG TÂM ("True-but-Irrelevant Trap", ưu tiên câu medium/hard môn KHXH/Triết học/Tâm lí–GD, nhất là dạng "Luận điểm nào KHÔNG phản ánh đúng [vai trò / nguyên tắc / ý nghĩa X]?"): Cả 4 phương án A, B, C, D đều phải là mệnh đề ĐÚNG về học thuật/giáo trình (KHÔNG bịa sai thô thiển, KHÔNG dùng từ cực đoan lộ mẹo), văn phong & độ dài tương đương; 3 phương án gắn trực tiếp với X, còn 1 đáp án đúng là nhận định ĐÚNG ở mục khác (định nghĩa/đặc điểm chung/phân loại/vai trò của yếu tố liên quan khác). Trong "explanation" chỉ rõ 3 phương án kia gắn trực tiếp với X, còn đáp án chọn tuy đúng về kiến thức chung nhưng không phản ánh X.',
                      '- Câu nhiều nhận định (4–6 ý (1)–(k), đặc biệt môn KHXH): rải đều 4/5/6 ý; chọn Đúng/Sai từng ý hoàn toàn ngẫu nhiên trải rộng [1..k] (KHÔNG để ý (1) mặc định luôn Đúng); hỏi luân phiên 2 chiều ("Những nhận định nào ĐÚNG / Số nhận định ĐÚNG" và "KHÔNG ĐÚNG (SAI) / Số nhận định SAI", viết hoa từ phủ định).',
                      '  • Dạng chọn tổ hợp: chốt tổ hợp đúng TRƯỚC (1–5 ý, CẤM cả 4 phương án cùng 3 ý kiểu C(4,3)); tạo 3 phương án nhiễu lệch 1–2 ý bẫy, đa dạng độ dài và tần suất từng chỉ số để chống đếm tần suất đoán mò; không lặp cấu trúc tổ hợp trong đề.',
                      '  • Dạng đếm số lượng ("Có bao nhiêu nhận định ĐÚNG/SAI?"): dùng 4–6 ý với đáp số trải đều [1..6] (không dồn vào 2–3, không lặp cùng 1 con số giữa các câu đếm trong đề), giữ ≤ 10–15% MCQ và luôn đánh giá từng ý "(1) Đúng/Sai..." trong "explanation" trước khi chốt "correct_index".',
                    ].join('\n')
                  : '',
                '- Câu nhiều phát biểu/công thức dùng \\n\\n tách câu dẫn, \\n từng ý; tránh lặp cùng "correct_index" liên tiếp.',
                ...educationPsychMcqDistributionRule,
              ]
            : []),
          ...(resolvedFormat.trueFalseCount > 0
            ? [
                ...getTrueFalseGdptRules({
                  isEducationPsych,
                  tfSubItemCount: params.tfSubItemCount,
                  tfQuestionCount: resolvedFormat.trueFalseCount,
                  hasHardQuestions,
                }),
                ...educationPsychSixtyEightTfNote,
              ]
            : []),
          ...(resolvedFormat.shortAnswerCount > 0
            ? getShortAnswerGdptRules(isMatrixCourse, resolvedFormat.shortAnswerCount)
            : []),
          ...(resolvedFormat.multiSelectCount > 0
            ? [
                `- QUY TẮC CÂU CHỌN NHIỀU ĐÁP ÁN ĐÚNG ("question_type": "multi_select", ${resolvedFormat.multiSelectCount} câu): Mỗi câu có 4–6 phương án trong "options" và mảng "correct_indices" (gồm 2–4 chỉ số đúng, đánh số từ 0). Các phương án phải cùng loại/cấp độ và tránh trùng lặp ý; chấm đúng khít 100% mới đạt điểm. Phù hợp để hỏi tập hợp tính chất đúng, nhiều nhận định đồng thời đúng, hoặc nhiều nghiệm/giá trị thỏa mãn.`,
              ]
            : []),
          ...(resolvedFormat.dropdownMatchCount > 0
            ? [
                `- QUY TẮC CÂU GHÉP DROPDOWN ("question_type": "dropdown_match", ${resolvedFormat.dropdownMatchCount} câu): Đặt "options": [] và dùng mảng "match_items" gồm 2–5 mục { "label": "...", "choices": ["...", "..."], "answer": "..." } ("answer" phải khớp chính xác 1 phần tử trong "choices"). QUAN TRỌNG: tất cả các mục trong cùng 1 câu "dropdown_match" BẮT BUỘC dùng CHUNG MỘT ngân hàng "choices" giống hệt nhau (4–6 lựa chọn hợp lý, không trùng lặp, gồm đủ đáp án đúng của các mục và phương án nhiễu) để người làm không đoán loại trừ theo từng dòng. ĐƯỢC PHÉP và KHUYẾN KHÍCH viết công thức Toán ($...$) và Hóa học ($\\ce{...}$, VD: $\\ce{^{35}_{17}Cl^-}$, $e/m_e$, $a_{11}$) chuẩn LaTeX ngay trong "label", "choices" và "answer" (không viết ký tự thô kiểu 35_17Cl- hay e_0). Rất phù hợp cho: cân bằng hệ số phương trình hóa học (a =, b =, c =), tìm phần tử ma trận ($a_{11} =$, $a_{12} =$...), điền khuyết thuật ngữ/công thức, hoặc ghép định nghĩa với khái niệm.`,
              ]
            : []),
        ].filter(Boolean);

  const mixedPartDescriptions: string[] = [];
  if (resolvedFormat.mcqCount > 0) {
    mixedPartDescriptions.push(
      `Phần I gồm ${resolvedFormat.mcqCount} câu 4 lựa chọn A, B, C, D ("question_type": "mcq")`,
    );
  }
  if (resolvedFormat.multiSelectCount > 0) {
    mixedPartDescriptions.push(
      `${resolvedFormat.multiSelectCount} câu Chọn nhiều đáp án đúng ("question_type": "multi_select")`,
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
  if (resolvedFormat.dropdownMatchCount > 0) {
    mixedPartDescriptions.push(
      `${resolvedFormat.dropdownMatchCount} câu Ghép nối Dropdown ("question_type": "dropdown_match")`,
    );
  }

  const isThptCourse = isThptPromptContext({
    courseCode: params.courseCode,
    courseSchool: params.courseSchool,
  });
  const isThptEnglish = profile === 'english' && (isThptCourse || hasThptEnglishParts(sanitizedParts));
  const leadPromptLine =
    profile === 'english'
      ? englishBreakdown
        ? `Hãy biên soạn đúng ${effectiveCount} câu hỏi ${
            hasPetMixedOptionShapes
              ? '(theo đúng quy cách từng phần: 3 lựa chọn A–C / 8 lựa chọn A–H / điền từ short_answer / 4 lựa chọn A–D'
              : 'trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng'
          } ${
            isThptEnglish
              ? 'theo Đề Minh Họa Tốt nghiệp THPT Quốc gia 2025–2026 của Bộ GD&ĐT'
              : 'theo form Cambridge B1 Preliminary PET / chứng chỉ Tiếng Anh'
          }) gồm: ${englishBreakdown}.`
        : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng) ${
            isThptEnglish
              ? 'theo Đề Minh Họa Tốt nghiệp THPT Quốc gia 2025–2026 (Bộ GD&ĐT)'
              : 'theo form Cambridge B1 Preliminary (PET)'
          }.`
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

  const courseSchool = params.courseSchool?.trim();
  const isOtherSchool = Boolean(
    courseSchool &&
      !isThptCourse &&
      courseSchool !== 'Trường Đại học Sư phạm Hà Nội' &&
      courseSchool !== 'Dùng chung / Trường khác',
  );

  const gradeLevelRule =
    params.gradeLevel === '10'
      ? '- PHẠM VI KHỐI LỚP: CHỈ ra kiến thức trong Chương trình GDPT 2018 Lớp 10 (tuyệt đối không vượt cấp sang kiến thức Lớp 11–12).'
      : params.gradeLevel === '11'
        ? '- PHẠM VI KHỐI LỚP: Trọng tâm Chương trình GDPT 2018 Lớp 11 (có thể lồng ghép nền Lớp 10 liên quan, chưa dùng kiến thức Lớp 12).'
        : params.gradeLevel === '12'
          ? '- PHẠM VI KHỐI LỚP: Trọng tâm Chương trình GDPT 2018 Lớp 12 chuẩn bị thi học kỳ & Tốt nghiệp THPT.'
          : '- Bám sát chuẩn kiến thức – kĩ năng Chương trình GDPT 2018 bậc THPT (tổng ôn trọng tâm thi Tốt nghiệp THPT: chủ yếu Lớp 12 kết hợp câu vận dụng Lớp 10–11 theo ma trận Bộ GD&ĐT).';

  const thptGdpt2018Rules: string[] = isThptCourse
    ? [
        'CHUẨN GDPT 2018 (THI TỐT NGHIỆP THPT 2025–2026 — BỘ GD&ĐT):',
        '- TĂNG CƯỜNG NGỮ CẢNH THỰC TẾ: ưu tiên câu hỏi gắn với số liệu thực nghiệm, bảng biểu, đồ thị, đoạn thông tin khoa học/báo chí hoặc tình huống đời sống, sản xuất, kinh tế – xã hội (hạn chế tối đa hỏi thuộc lòng định nghĩa rời rạc).',
        '- PHÂN HÓA VẬN DỤNG / VẬN DỤNG CAO CHUẨN ĐỀ MINH HỌA: Phần II Đúng/Sai 4 ý (a–d) tăng dần từ Nhận biết → Thông hiểu → Vận dụng → Vận dụng cao cùng khai thác một bối cảnh/dữ kiện thống nhất; Phần III Trả lời ngắn ưu tiên bài toán định lượng có bối cảnh thực tế cho đáp số nguyên hoặc thập phân gọn ≤ 4 ký tự.',
        gradeLevelRule,
        ...(params.courseCode?.trim().toUpperCase() === 'THPT-SINH' || /sinh\s*h[oọ]c/i.test(courseLabel)
          ? [
              '- TRỌNG TÂM SINH HỌC THPT: tập trung Di truyền học phân tử & biến dị, Quy luật di truyền, Di truyền quần thể & người, Tiến hóa, Sinh thái học theo CT GDPT 2018 (chỉ dùng kí hiệu/phương trình sinh hóa khi thật sự cần).',
            ]
          : []),
      ]
    : [];

  const lines = [
    isThptCourse
      ? `Bạn là giáo viên THPT giàu kinh nghiệm luyện thi Tốt nghiệp THPT Quốc gia theo Chương trình GDPT 2018 (Bộ GD&ĐT), chuyên sâu về môn: ${courseLabel}.`
      : `Bạn là giảng viên đại học giàu kinh nghiệm${
          isOtherSchool ? ` tại ${courseSchool}` : ''
        }, chuyên sâu về học phần: ${courseLabel}.`,
    isOtherSchool
      ? `Bối cảnh đào tạo: Biên soạn theo chương trình và chuẩn đánh giá học phần "${courseLabel}" của ${courseSchool} (không áp đặt quy chuẩn riêng của ĐHSP Hà Nội).`
      : '',
    leadPromptLine,
    ...buildTopicDirectiveSection(params.topic || '', 'quiz', courseLabel),
    params.batchInstruction ? `PHẠM VI LƯỢT SINH ĐỀ NÀY: ${params.batchInstruction}` : '',
    buildDifficultyPromptLine(params.difficulty, effectiveCount, params.customDifficultyRatios),
    ...buildPurposePromptSection(params.purpose, profile),
    ...buildLanguagePromptSection(params.language, profile),
    hasSourceMaterial
      ? 'BÁM SÁT TÀI LIỆU: Tôn trọng phạm vi tài liệu/đề cương đính kèm, KHÔNG tự ý ra thêm mục đã tinh giản; không hỏi cỡ mẫu khảo sát vụn vặt; CẤM cụm tự quy chiếu ("theo tài liệu/bảng trên").'
      : isThptCourse
        ? `NGUỒN KIẾN THỨC: Biên soạn chuẩn xác theo Chương trình GDPT 2018 & Đề minh họa Bộ GD&ĐT cho môn ${courseLabel}.`
        : 'NGUỒN KIẾN THỨC: Biên soạn chuẩn xác theo giáo trình đại học của học phần và chủ đề trên.',
    ...(hasSourceMaterial
      ? buildSourceVisualRules(profile, isMatrixCourse, isStatisticsCourse)
      : []),
    '- KHÔNG dùng ví dụ minh họa trong prompt làm câu hỏi thật.',
    ...(hasCalculationFocus
      ? [
          '- MỌI CÂU TOÁN / TÍNH TOÁN: BẮT BUỘC tự nhẩm, thử số, kiểm tra làm tròn và khóa số liệu đẹp xong 100% TRONG ĐẦU TRƯỚC KHI viết bất kỳ trường JSON nào; đảm bảo đề bài khớp tuyệt đối phép tính trong "explanation" và đáp án cuối.',
        ]
      : []),
    '- CẤM ĐỘC THOẠI / TỰ SỬA ĐỀ / NHÁP THỬ SAI TRONG "explanation": Tuyệt đối KHÔNG viết thử rồi bác bỏ hay tự sửa lại đề trong "explanation" (cấm mọi cụm như "Ồ khoan", "khoan đã", "Wait", "đổi đề", "tốt hơn đổi", "ta đổi", "sửa đề", "đổi dữ kiện", "ta viết lại", "hỏi thẳng", "không, hãy đổi", "để đẹp nhất", "kiểm tra làm tròn", "khớp 100% số", "? Không,", "correct_index"). Chỉ trình bày DUY NHẤT lời giải cuối cùng sạch sẽ, mạch lạc và khớp 100% với đáp án đã chốt.',
    '- CẤM GẮN CHỮ CÁI ĐÁP ÁN TRONG "explanation" (với "mcq" và "multi_select"): TUYỆT ĐỐI CẤM nhắc chữ cái vị trí (A, B, C, D, phương án A/B/C/D, đáp án C/D, câu A/B) trong "explanation", vì hệ thống sẽ đảo ngẫu nhiên thứ tự phương án khi thi. Bắt buộc giải thích trực tiếp bằng nội dung/thuật ngữ cốt lõi của phương án đúng và chỉ rõ vì sao nội dung nhiễu sai (CHỈ giữ ký hiệu a)–d) cho dạng "true_false" và (1)–(k) cho các nhận định cố định nằm trong đề bài "content").',
    ...getProfilePromptSection(
      profile,
      courseLabel,
      params.englishFocus,
      sanitizedParts,
      isMatrixCourse,
      isStatisticsCourse,
      hasHardQuestions,
      params.language,
      isPhilosophyCourse,
    ),
    ...thptGdpt2018Rules,
    ...mcqRules,
  ];

  return lines.filter(Boolean).join('\n');
}

export interface ConvertRawQuizPromptParams {
  courseName?: string;
  courseCode?: string;
  courseCategory?: string;
  courseSchool?: string | null;
  gradeLevel?: GradeLevel | null;
  language?: QuizLanguage;
  hasAnswers: boolean;
  explanationMode: 'generate' | 'keep_existing';
  customInstruction?: string;
  textContent?: string;
  attachedFileNames?: string[];
  hasAudioAttached?: boolean;
}

function getConvertFewShotExample(opts: {
  isEnglishContext: boolean;
  certId: 'pet' | 'toeic' | 'vstep' | 'ielts' | 'grammar' | null;
  isThpt: boolean;
  profile: PromptProfile;
}): { trackLabel: string; trackRules: string[]; sampleJson: string } {
  if (opts.isEnglishContext) {
    if (opts.certId === 'pet') {
      return {
        trackLabel: 'Eng Quiz • Cambridge B1 Preliminary (PET)',
        trackRules: [
          '- ĐÚNG BỘ KHUNG CAMBRIDGE B1 PET:',
          '  • Reading Part 1: 3 lựa chọn A–C (`mcq`), mỗi câu gắn biển báo/email/SMS/label vào `"passage"` riêng.',
          '  • Reading Part 2: 8 lựa chọn `["A","B","C","D","E","F","G","H"]` (`mcq`), 5 câu dùng CHUNG `"passage"` chứa 8 mô tả A–H.',
          '  • Reading Part 3 & Part 5: 4 lựa chọn (`mcq`), dùng chung `"passage"`.',
          '  • Reading Part 4 (Gapped Text): 8 câu/mệnh đề A–H trong `"options"`, dùng chung `"passage"` có chỗ trống `(16)`..`(20)`.',
          '  • Reading Part 6 (Open Cloze): `"question_type": "short_answer"`, `"options": []`, `"short_answers": ["<1 từ>"]`.',
          '  • Writing Part 1 / Part 2: `"question_type": "writing"`, `"options": []`, bắt đầu `"passage"` bằng `<!--PET_WRITING:{"part":"part1_email"}-->` hoặc `<!--PET_WRITING:{"part":"part2_choice"}-->`.',
          '  • Listening Part 1–4: block ```` ```audio ... ``` ```` đặt vào `"passage"` (Part 1 & Part 2/4 dùng 3 options A–C; Part 3 dùng `short_answer` kèm đơn vị ngoài chỗ trống `_______`).',
        ],
        sampleJson: `[
  {"question_type":"mcq","passage":"NOTICE:\\nCity Pool closes at 6 p.m. on Fridays instead of 9 p.m.","content":"What does the notice say about Friday evenings?","options":["The pool shuts earlier than usual.","Swimmers can stay until 9 p.m.","Only club members may enter after 6 p.m."],"explanation":"Thông báo ghi hồ bơi đóng cửa lúc 6 giờ tối thứ Sáu thay vì 9 giờ tối.","correct_index":0,"difficulty":"easy"},
  {"question_type":"short_answer","passage":"\`\`\`audio\\nurl: \\ntitle: Part 3 — Museum Visit\\nmaxPlays: 1\\ntranscript: |\\n  Narrator: You will hear a guide talking about a museum visit. [pause 12s]\\n  Woman: Tickets cost 12 pounds each.\\n\`\`\`","content":"Museum Visit\\nLocation: City Centre\\nTicket price: £ _______","options":[],"explanation":"Hướng dẫn viên thông báo giá vé là 12 bảng.","short_answers":["12"],"correct_index":0,"difficulty":"easy"},
  {"question_type":"writing","passage":"<!--PET_WRITING:{"part":"part1_email"}-->\\nFrom: Alex\\nSubject: Weekend trip\\nHi! Can we go on Saturday?\\n\\nNotes:\\n1. Agree!\\n2. Suggest what to bring","content":"Write an email to Alex using all the notes (about 100 words).","options":[],"explanation":"Hi Alex, Yes, Saturday works great for me! ...","correct_index":0,"difficulty":"medium"}
]`,
      };
    }

    if (opts.certId === 'toeic') {
      return {
        trackLabel: 'Eng Quiz • TOEIC Listening & Reading',
        trackRules: [
          '- ĐÚNG BỘ KHUNG TOEIC:',
          '  • Listening Part 1–4: xuất ```` ```audio ... ``` ```` vào `"passage"` (3 hoặc 4 lựa chọn tùy Part, giữ nguyên 100% nội dung gốc).',
          '  • Reading Part 5: câu đơn `"passage": ""`, 4 lựa chọn A–D.',
          '  • Reading Part 6 & Part 7: giữ nguyên toàn bộ đoạn email/thông báo/bài báo dùng chung vào `"passage"` giống hệt nhau cho các câu trong bài.',
        ],
        sampleJson: `[
  {"question_type":"mcq","passage":"","content":"All budget reports must be submitted _____ Friday afternoon.","options":["by","until","among","since"],"explanation":"Giới từ 'by + mốc thời gian' mang nghĩa trước/muộn nhất vào chiều thứ Sáu.","correct_index":0,"difficulty":"easy"}
]`,
      };
    }

    return {
      trackLabel: `Eng Quiz • ${(opts.certId || 'ENGLISH').toUpperCase()}`,
      trackRules: [
        '- GIỮ NGUYÊN 100% VĂN BẢN TIẾNG ANH ở "passage", "content", "options"; các câu dùng chung bài đọc hoặc đoạn audio phải giữ `"passage"` giống hệt nhau.',
      ],
      sampleJson: `[
  {"question_type":"mcq","passage":"Reading text here...","content":"What is the main purpose of the passage?","options":["To explain a new policy","To advertise an event","To compare two studies","To criticize a decision"],"explanation":"Đoạn văn tập trung giải thích chính sách mới được áp dụng.","correct_index":0,"difficulty":"medium"}
]`,
    };
  }

  if (opts.isThpt) {
    return {
      trackLabel: 'THPT Quốc Gia (GDPT 2018 • 3 Phần)',
      trackRules: [
        '- CHUẨN ĐỀ THPTQG GDPT 2018 (3 PHẦN):',
        '  • Phần I ("mcq"): 4 phương án A–D, mỗi câu chỉ có 1 đáp án đúng (`"correct_index": 0..3`).',
        '  • Phần II ("true_false"): giữ phần dẫn chung vào `"content"` và tách ĐÚNG 4 mệnh đề a, b, c, d vào `"options"`, điền `"tf_answers": [bool, bool, bool, bool]`.',
        '  • Phần III ("short_answer"): đáp số gọn tối đa 4 ký tự, thống nhất dấu phẩy thập phân kiểu VN (VD `"1,25"` hoặc `"-3,5"`).',
      ],
      sampleJson: `[
  {"question_type":"mcq","passage":"","content":"Cho hàm số $y = x^3 - 3x + 1$. Điểm cực đại của hàm số là","options":["$x = -1$","$x = 1$","$x = 0$","$x = 3$"],"explanation":"Ta có $y' = 3x^2 - 3 = 0 \\\\Leftrightarrow x = \\\\pm 1$. Qua $x = -1$, $y'$ đổi dấu từ $+$ sang $-$.","correct_index":0,"difficulty":"easy","needs_image":false,"image_hint":""},
  {"question_type":"true_false","passage":"","content":"Xét các phát biểu sau về phản ứng hóa học:","options":["Tốc độ phản ứng tăng khi tăng nhiệt độ.","Chất xúc tác làm thay đổi hằng số cân bằng $K_c$.","Nghiền nhỏ chất rắn làm tăng diện tích tiếp xúc.","Phản ứng thu nhiệt có $\\\\Delta_r H > 0$."],"explanation":"a) Đúng.\\nb) Sai vì xúc tác không làm chuyển dịch cân bằng.\\nc) Đúng.\\nd) Đúng.","tf_answers":[true,false,true,true],"correct_index":0,"difficulty":"medium"},
  {"question_type":"short_answer","passage":"","content":"Tính giá trị nhỏ nhất của biểu thức...","options":[],"explanation":"Đặt ẩn phụ suy ra $\\\\min P = 2,5$.","short_answers":["2,5"],"correct_index":0,"difficulty":"hard"}
]`,
    };
  }

  const isChem = opts.profile === 'chemistry';
  return {
    trackLabel: 'HNUE Quiz (Đại học)',
    trackRules: [
      '- CHUẨN HỌC PHẦN ĐẠI HỌC: Hỗ trợ đủ 5 dạng (`mcq`, `multi_select`, `true_false` 4–10 ý, `short_answer`, `dropdown_match`), giữ nguyên dữ kiện chung vào `"passage"` giống hệt nhau.',
    ],
    sampleJson: isChem
      ? `[
  {"question_type":"mcq","passage":"","content":"Cấu hình electron nào đúng với ion $\\\\ce{Fe^3+}$ ($Z=26$)?","options":["$\\\\ce{[Ar] 3d^5}$","$\\\\ce{[Ar] 3d^3 4s^2}$","$\\\\ce{[Ar] 3d^6}$","$\\\\ce{[Ar] 3d^4 4s^1}$"],"explanation":"Nguyên tử Fe ($[Ar]3d^64s^2$) nhường 2e ở 4s và 1e ở 3d tạo $\\\\ce{[Ar] 3d^5}$.","correct_index":0,"difficulty":"medium"}
]`
      : `[
  {"question_type":"mcq","passage":"","content":"Nội dung câu hỏi chuẩn học phần (LaTeX dùng dấu gạch chéo kép \\\\)","options":["Phương án 1","Phương án 2","Phương án 3","Phương án 4"],"explanation":"Giải thích ngắn gọn bản chất phương án đúng và vì sao phương án nhiễu sai.","correct_index":0,"difficulty":"medium","needs_image":false,"image_hint":""}
]`,
  };
}

export function buildConvertRawQuizPrompt(params: ConvertRawQuizPromptParams): string {
  const courseLabel = params.courseName?.trim() || 'Học phần đại học';
  const language: QuizLanguage = params.language === 'en' ? 'en' : 'vi';
  const profile = detectPromptProfile(courseLabel, '', {
    courseCode: params.courseCode,
    courseCategory: params.courseCategory,
  });
  const isEnglishContext =
    profile === 'english' ||
    language === 'en' ||
    /^(?:ENG|PET|TOEIC|VSTEP|IELTS)/i.test((params.courseCode || '').trim());
  const isThptContext =
    !isEnglishContext &&
    isThptPromptContext({
      courseSchool: params.courseSchool,
      courseCode: params.courseCode,
    });
  const certId = isEnglishContext
    ? resolveEnglishCertificateId({
        courseCode: params.courseCode,
        courseName: params.courseName,
      })
    : null;
  const isMatrixCourse = isMatrixCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
  });
  const isStatisticsCourse = isStatisticsCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
  });

  const fewShotSpec = getConvertFewShotExample({
    isEnglishContext,
    certId,
    isThpt: isThptContext,
    profile,
  });

  const customDirective = params.customInstruction?.trim();
  const priorityBlock = customDirective
    ? [
        '⚠️ CHỈ THỊ TRÍCH XUẤT ƯU TIÊN CAO NHẤT TỪ NGƯỜI RA ĐỀ (PHẢI TUÂN THỦ TUYỆT ĐỐI TRƯỚC MỌI QUY TẮC KHÁC):',
        `- "${customDirective}"`,
        '- Chỉ trích xuất ĐÚNG Test / Part / phạm vi được chỉ định trong chỉ thị trên và bỏ qua phần ngoài phạm vi.',
        '- TRONG PHẠM VI ĐƯỢC CHỌN: BẮT BUỘC xuất ĐỦ 100% TỪNG CÂU HỎI từ đầu đến cuối; TUYỆT ĐỐI KHÔNG tóm tắt, KHÔNG gộp câu, KHÔNG cắt bớt câu bằng dấu "..." hay lời hẹn.',
      ]
    : [
        '⚠️ NGUYÊN TẮC BAO QUÁT TOÀN ĐỀ:',
        '- Đếm và chuyển đổi ĐỦ 100% từng câu hỏi trong tài liệu gốc theo đúng thứ tự; TUYỆT ĐỐI KHÔNG tóm tắt, KHÔNG bỏ sót và KHÔNG dùng "..." để rút gọn danh sách câu hỏi.',
      ];

  const subjectHints: string[] = [];
  if (profile === 'chemistry') {
    subjectHints.push(
      '- MÔN HÓA HỌC: Chuyển toàn bộ công thức hóa học, ion, đồng vị, phương trình phản ứng sang cú pháp mhchem $\\ce{...}$ (hoặc $$\\ce{...}$$ nếu đứng riêng dòng); công thức tính toán/lượng tử viết trong $...$.',
    );
  } else if (profile === 'math_it' || isMatrixCourse || isStatisticsCourse) {
    subjectHints.push(
      '- MÔN TOÁN / THỐNG KÊ / TIN HỌC: Chuyển toàn bộ công thức, phân số, tích phân, ký hiệu xác suất sang LaTeX chuẩn trong $...$ hoặc $$...$$; khi dùng môi trường nhiều dòng (\\begin{pmatrix}, \\begin{bmatrix}, \\begin{cases}...) trong chuỗi JSON, dấu xuống dòng bên trong BẮT BUỘC viết 4 gạch chéo \\\\\\\\ (để sau JSON.parse() còn lại \\\\).',
    );
  } else if (isEnglishContext) {
    subjectHints.push(
      '- MÔN TIẾNG ANH / CAMBRIDGE B1 PET / TOEIC / VSTEP / IELTS: Giữ nguyên văn tiếng Anh ở "passage", "content", "options" (tuyệt đối không tự dịch đề gốc sang tiếng Việt).',
      '- CHUẨN ĐỀ CAMBRIDGE B1 PET ĐẦY ĐỦ 3 KỸ NĂNG (áp dụng đúng khi gặp đề Reading / Writing / Listening):',
      '  • PET READING (6 Part):',
      '    - Part 1 (Biển báo / Tin nhắn / Email ngắn): "question_type": "mcq", ĐÚNG 3 lựa chọn A–C ("options" 3 phần tử), nội dung biển báo/nhãn/email/SMS đưa vào "passage" riêng từng câu.',
      '    - Part 2 (Matching 5 người – 8 mô tả A–H): "question_type": "mcq", mảng "options" có 8 phần tử ["A","B","C","D","E","F","G","H"] (hoặc tiêu đề ngắn của 8 mục A–H); gán NGUYÊN VĂN 8 đoạn mô tả A–H vào "passage" GIỐNG HỆT NHAU cho cả 5 câu, còn nhu cầu từng người vào "content".',
      '    - Part 3 (Đọc hiểu 4 lựa chọn): "question_type": "mcq", 4 phương án A–D, các câu trong bài dùng CHUNG 1 "passage" giống hệt nhau.',
      '    - Part 4 (Gapped Text — Điền câu vào đoạn văn): "question_type": "mcq", mảng "options" 8 phần tử tương ứng 8 câu A–H, các câu dùng CHUNG 1 "passage" bài đọc có đánh số chỗ trống (16), (17)...',
      '    - Part 5 (4-option Multiple-Choice Cloze): "question_type": "mcq", 4 lựa chọn, các câu dùng CHUNG 1 "passage" bài đọc có chỗ trống đánh số.',
      '    - Part 6 (Open Cloze — Điền 1 từ): "question_type": "short_answer", "options": [], "short_answers": ["<1 từ>"], các câu dùng CHUNG 1 "passage" bài đọc có chỗ trống đánh số.',
      '  • PET WRITING (2 Part): Dùng "question_type": "writing", "options": [], "correct_index": 0:',
      '    - Part 1 (Email bắt buộc): Đặt marker <!--PET_WRITING:{"part":"part1_email"}--> ở đầu "passage", theo sau là toàn văn email đề bài và đủ 4 ghi chú gợi ý (Notes).',
      '    - Part 2 (Tự chọn Article / Story): Đặt <!--PET_WRITING:{"part":"part2_choice"}--> ở đầu "passage" và giữ cả 2 đề Article + Story (có nguyên văn opening sentence) để thí sinh tự chọn viết 1 trong 2 (nếu đề gốc chỉ có 1 bài lẻ thì dùng "part2_article" hoặc "part2_story").',
      '    - Nếu đề chưa có bài mẫu và đang bật sinh giải thích, viết 1 bài mẫu B1 (~100 từ) vào "explanation".',
      '  • PET LISTENING (4 Part — từ transcript văn bản HOẶC nghe trực tiếp file Audio đính kèm):',
      '    - Xuất block markdown ```audio\\nurl: \\ntitle: ...\\nmaxPlays: 1\\ntranscript: |\\n  Narrator: ...\\n  Man: ...\\n  Woman: ...\\n``` vào "passage" GIỐNG HỆT NHAU cho các câu dùng chung 1 đoạn băng/Part (hoặc từng câu nếu file nghe tách lẻ từng câu).',
      '    - KHI NGHE FILE AUDIO ĐÍNH KÈM: Bắt buộc nghe hết file, chép nguyên văn lời thoại vào `transcript` kèm nhãn người nói (`Narrator:`, `Man:`, `Woman:`, `Speaker A:`, `Speaker B:`), câu dẫn ngữ cảnh và `[pause Xs]` nếu có; đồng thời giữ nguyên hoặc trích đúng câu hỏi/phương án tương ứng vào từng object câu.',
      '    - Listening Part 1 (Chọn tranh A–C): "question_type": "mcq" 3 lựa chọn; nếu câu dựa trên tranh minh họa trong đề mà chưa có ảnh tách rời, bắt buộc thêm `"needs_image": true`, `"image_hint": "Mô tả 3 tranh A/B/C"` và `"option_image_prompts": ["English line-art description for A", "for B", "for C"]` (hoặc vẽ SVG line-art trong "options" nếu là đồng hồ/lịch/thời tiết/vé đơn giản).',
      '    - Listening Part 2 & Part 4: "question_type": "mcq" 3 lựa chọn A–C.',
      '    - Listening Part 3 (Điền ghi chú / biểu mẫu): "question_type": "short_answer", "options": [], "short_answers": ["<từ/số nghe được>"], đặt CHUNG trong "passage" cả block ```audio ... ``` lẫn toàn bộ nội dung bảng/biểu mẫu ghi chú có chỗ trống `_______`.',
    );
  } else {
    subjectHints.push(
      '- CÔNG THỨC: Nếu đề gốc có công thức Toán viết bằng $...$, nếu có công thức Hóa học viết bằng $\\ce{...}$.',
    );
  }

  const audioNoteLines =
    params.hasAudioAttached || (params.attachedFileNames || []).some((n) => /\.(mp3|wav|m4a|ogg|webm)$/i.test(n))
      ? [
          `- TỆP ÂM THANH ĐÍNH KÈM (${(params.attachedFileNames || []).join(', ') || 'Audio'}): Hãy nghe kỹ toàn bộ file âm thanh từ đầu đến cuối, chép đúng Transcript vào block \`\`\`audio ... \`\`\` trong "passage" theo đúng từng Part/câu và đối chiếu khớp với đề/đáp án kèm theo (nếu có).`,
        ]
      : [];

  const embeddedRawText = params.textContent?.trim();

  const lines = [
    `VAI TRÒ: Bạn là Chuyên gia số hóa đề thi cho hệ thống ${fewShotSpec.trackLabel} (Học phần/Môn: ${courseLabel}${params.courseCode ? ` — ${params.courseCode}` : ''}, Ngôn ngữ: ${language === 'en' ? 'Tiếng Anh học thuật (EN)' : 'Tiếng Việt (VI)'}).`,
    'NHIỆM VỤ: Chuyển đổi chính xác 100% câu hỏi thuộc đúng phạm vi yêu cầu từ tài liệu gốc thành MỘT mảng JSON hợp lệ duy nhất ([ ... ]).',
    '',
    ...priorityBlock,
    '',
    ...fewShotSpec.trackRules,
    '',
    'NGUYÊN TẮC BẮT BUỘC:',
    '- TUYỆT ĐỐI KHÔNG chào hỏi, KHÔNG bình luận, KHÔNG giải thích ngoài JSON; chỉ trả về duy nhất 1 JSON array hợp lệ (có thể bọc trong ```json ... ```).',
    '- GIỮ NGUYÊN 100% NGUYÊN VĂN ĐỀ GỐC: Bảo toàn chính xác câu dẫn, số liệu, đơn vị, điều kiện và từng phương án từ đề gốc (chuẩn hóa công thức Toán sang `$...$` / `$$...$$` và Hóa học sang `$\\ce{...}$`). Với cụm câu dùng chung đoạn văn / audio, BẮT BUỘC sao chép nguyên văn cùng 1 `"passage"` giống hệt nhau cho mọi câu trong cụm (KHÔNG ghi `"Same as above"` hay `"Như trên"`).',
    '- LÀM SẠCH TIỀN TỐ THỪA: Lược bỏ tiền tố đánh số ở đầu khi đưa vào JSON như "Câu 1.", "Question 1.", và lược bỏ "A.", "B.", "C.", "D.", "a)", "b)", "c)", "d)" ở đầu các phần tử trong `"options"`.',
    '- ĐÚNG/SAI TÁCH CHUẨN VÀO "options": Với `"question_type": "true_false"`, giữ phần dẫn chung ở `"content"` và tách riêng 4 ý a, b, c, d (hoặc K ý a..j) vào mảng `"options"`.',
    '- ĐÁNH DẤU RÕ CHỖ THIẾU HÌNH ẢNH / AUDIO / ĐÁP ÁN:',
    '  • Thiếu hình gốc (đồ thị, hình học, mạch điện, tranh PET Part 1...): bắt buộc thêm `"needs_image": true` và `"image_hint": "Mô tả chi tiết hình từ đề gốc ở Câu X"` (TUYỆT ĐỐI KHÔNG tự bịa mô tả chữ thay thế hình rồi bỏ qua).',
    '  • Thiếu file Audio URL: giữ `"url: "` rỗng trong block ```` ```audio ... ``` ```` để tác giả tạo TTS hoặc chọn từ Kho R2.',
    params.hasAnswers
      ? '- TRẠNG THÁI ĐÁP ÁN (ĐÃ CÓ SẴN — CHỈ SỐ 0-BASED): Đối chiếu chính xác đáp án đánh dấu trong đề gốc hoặc bảng đáp án cuối file và quy đổi sang chỉ số 0-based (`A=0, B=1, C=2, D=3...`, `E=4..H=7`) cho `"correct_index"` / `"correct_indices"` / `"tf_answers"` / `"short_answers"` / `"match_items[].answer"`. KHÔNG tự ý sửa đáp án gốc.'
      : '- TRẠNG THÁI ĐÁP ÁN (CHƯA CÓ ĐÁP ÁN — CHỈ SỐ 0-BASED): Tự giải cẩn thận từng câu và kiểm tra kỹ chỉ số 0-based (`A=0, B=1, C=2, D=3...`) trước khi chốt đáp án.',
    params.explanationMode === 'generate'
      ? `- GIẢI THÍCH ("explanation"): Tự viết giải thích ngắn gọn, rõ ý bằng ${language === 'en' ? 'Tiếng Anh học thuật' : 'Tiếng Việt'} (viết "explanation" trước khi chốt đáp án để khớp 100%).`
      : '- GIẢI THÍCH ("explanation"): CHỈ giữ lại lời giải thích đã có sẵn trong đề gốc; nếu không có thì để `"explanation": ""`.',
    '- CẤM GẮN CHỮ CÁI ĐÁP ÁN TRONG "explanation" (với "mcq" và "multi_select"): KHÔNG nhắc A/B/C/D vị trí phương án trong `"explanation"`, giải thích trực tiếp bằng nội dung cốt lõi.',
    ...subjectHints,
    ...audioNoteLines,
    '- CHUẨN ESCAPE JSON: Mọi `\\` của LaTeX (`\\\\frac`, `\\\\ce`...) viết thành 2 gạch chéo `\\\\`, xuống dòng dùng `\\n` trong chuỗi.',
    '',
    `VÍ DỤ JSON MẪU CHUẨN (${fewShotSpec.trackLabel}):`,
    '```json',
    fewShotSpec.sampleJson,
    '```',
    '',
    'ĐỊNH DẠNG ĐỦ 6 DẠNG HỖ TRỢ:',
    '1) `mcq` (3/4/8 options, `correct_index` 0-based) | 2) `multi_select` (`correct_indices`) | 3) `true_false` (`options` + `tf_answers`) | 4) `short_answer` (`options: []`, `short_answers: [...]`) | 5) `dropdown_match` (`match_items`) | 6) `writing` (`<!--PET_WRITING:...-->` ở đầu `passage`, `options: []`)',
    '',
    '=== DÁN TOÀN BỘ NỘI DUNG ĐỀ CÓ SẴN VÀO ĐÂY ===',
    ...(embeddedRawText ? [embeddedRawText] : []),
  ];

  return lines.join('\n');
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

  const latexEscapeWarning =
    '- CHUẨN ESCAPE JSON: Trong chuỗi JSON, MỌI dấu gạch chéo ngược của LaTeX (\\\\frac, \\\\sigma, \\\\alpha, \\\\chi, \\\\,, \\\\{, \\\\}, \\\\text, \\\\rightarrow...) đều BẮT BUỘC escape thành \\\\ để hợp lệ JSON.parse().';

  const matrixJsonRule =
    profile === 'math_it' || profile === 'chemistry'
      ? '\n- MA TRẬN & HỆ PHƯƠNG TRÌNH NHIỀU DÒNG: Khi dùng \\\\begin{pmatrix}...\\\\end{pmatrix}, \\\\begin{bmatrix}...\\\\end{bmatrix}, \\\\begin{cases}...\\\\end{cases}, dấu xuống dòng bên trong BẮT BUỘC viết 4 gạch chéo \\\\\\\\ (để sau JSON.parse() còn lại \\\\) và KHÔNG xuống dòng vật lý bên trong chuỗi JSON.'
      : '';

  const latexRule =
    profile === 'chemistry'
      ? `${latexEscapeWarning}${matrixJsonRule}\n- VD Hóa học: "$\\\\ce{H2SO4}$", "$$\\\\Delta G^\\\\circ = \\\\Delta H^\\\\circ - T\\\\Delta S^\\\\circ$$", "\\\\frac{a}{b}".`
      : profile === 'math_it'
        ? `${latexEscapeWarning}${matrixJsonRule}\n- VD Toán/Thống kê: "\\\\frac{a}{b}", "\\\\begin{pmatrix}1 & 0 \\\\\\\\ 0 & 1\\\\end{pmatrix}", "\\\\sigma^2", "\\\\chi^2".`
        : profile === 'general'
          ? latexEscapeWarning
          : '';

  const isEnglishOutput = params.language === 'en' || profile === 'english';

  const contentSample =
    profile === 'chemistry'
      ? isEnglishOutput
        ? 'Question stem in academic English (use $\\\\ce{...}$ and LaTeX $...$ with double backslashes)'
        : 'Nội dung câu hỏi (dùng $\\\\ce{...}$ và LaTeX $...$ với dấu gạch chéo kép)'
      : profile === 'math_it'
        ? isEnglishOutput
          ? 'Math/Statistics question stem in academic English (LaTeX with double backslashes \\\\)'
          : 'Nội dung câu hỏi Toán/Tin (LaTeX dùng dấu gạch chéo kép \\\\)'
        : profile === 'english'
          ? 'What does the writer say about...? (or Question (1): Choose the word that best fits blank (1).)'
          : isEnglishOutput
            ? 'Question stem in standard academic English for this course'
            : 'Nội dung câu hỏi chuẩn học phần';

  const optionsSample =
    isEnglishOutput
      ? '["Option A", "Option B", "Option C", "Option D"]'
      : '["Phương án A", "Phương án B", "Phương án C", "Phương án D"]';

  const explanationSample =
    params.language === 'en'
      ? 'Concise explanation for the core concept/rule of the correct option.\\nElimination: the other distractors are incorrect because ...'
      : profile === 'english'
        ? 'Giải thích ngắn gọn đáp án đúng (cấu trúc/collocation/dẫn chứng).\\nLoại trừ: các phương án nhiễu sai vì ...'
        : 'Giải thích ngắn gọn nội dung/bản chất đáp án đúng.\\nLoại trừ: các nội dung nhiễu sai vì ...';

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
    multiSelectCount: params.multiSelectCount,
    dropdownMatchCount: params.dropdownMatchCount,
    isEnglish: profile === 'english',
  });

  const tfJsonConstraint =
    isEducationPsych && resolvedFormat.trueFalseCount > 0
      ? tfSpec.fixedCount
        ? `- Với mỗi câu "true_false": mảng "options" và mảng "tf_answers" đều có ĐÚNG ${tfSpec.fixedCount} phần tử khớp 1-1.`
        : '- Với mỗi câu "true_false": mảng "options" và "tf_answers" có độ dài bằng nhau (4–10 phần tử), phân bổ đa dạng.'
      : '';

  const engSanitizedParts =
    profile === 'english' ? sanitizeEnglishParts(params.englishParts) : {};
  const hasEng3OptMcq =
    profile === 'english' &&
    (Number(engSanitizedParts.pet_part1) > 0 ||
      Number(engSanitizedParts.pet_listening_part1) > 0 ||
      Number(engSanitizedParts.pet_listening_part2) > 0 ||
      Number(engSanitizedParts.pet_listening_part4) > 0);
  const hasEng8OptMcq =
    profile === 'english' &&
    (Number(engSanitizedParts.pet_part2) > 0 || Number(engSanitizedParts.pet_part4) > 0);
  const hasEngOpenCloze =
    profile === 'english' && Number(engSanitizedParts.pet_part6) > 0;
  const hasEngListeningPart3 =
    profile === 'english' && Number(engSanitizedParts.pet_listening_part3) > 0;
  const hasEngWriting =
    profile === 'english' &&
    (Number(engSanitizedParts.pet_writing_part1) > 0 ||
      Number(engSanitizedParts.pet_writing_part2_choice) > 0);
  const hasEngShortAns = hasEngOpenCloze || hasEngListeningPart3;
  const hasOnly3OptEngMcq =
    hasEng3OptMcq &&
    getEnglishPartsTotal(engSanitizedParts) ===
      Number(engSanitizedParts.pet_part1 || 0) +
        Number(engSanitizedParts.pet_listening_part1 || 0) +
        Number(engSanitizedParts.pet_listening_part2 || 0) +
        Number(engSanitizedParts.pet_listening_part3 || 0) +
        Number(engSanitizedParts.pet_listening_part4 || 0);

  const shortJsonConstraint =
    hasEngShortAns
      ? [
          hasEngOpenCloze
            ? '- Với mỗi câu PET Reading Part 6 Open Cloze ("question_type": "short_answer"): đặt "options": [], "correct_index": 0 và "short_answers": ["<1 từ ngữ pháp>"] (chỉ 1 từ tiếng Anh hợp lệ điền vào chỗ trống, có thể kèm biến thể đồng nghĩa ngữ pháp như ["which", "that"]).'
            : '',
          hasEngListeningPart3
            ? '- Với mỗi câu PET Listening Part 3 ("question_type": "short_answer"): đặt "options": [], "correct_index": 0 và "short_answers": ["<1–2 từ tiếng Anh, số, ngày hoặc giờ nghe trực tiếp trong transcript>"] (tối đa 3–4 từ nếu cần kèm biến thể viết giờ/ngày như ["5.30", "5:30"]).'
            : '',
        ]
          .filter(Boolean)
          .join('\n')
      : resolvedFormat.shortAnswerCount > 0
        ? '- Với mỗi câu "short_answer": đặt "options": [], "correct_index": 0 và "short_answers": ["<số nguyên hoặc số thập phân gọn <= 4 ký tự, không đơn vị, không phân số>"].'
        : '';

  const eng3OptJsonConstraint = [
    hasEng3OptMcq
      ? '- Với mỗi câu PET Reading Part 1 & PET Listening Part 1/2/4 ("question_type": "mcq"): mảng "options" CHỈ GỒM ĐÚNG 3 PHƯƠNG ÁN [A, B, C] ("correct_index" từ 0 đến 2), TUYỆT ĐỐI KHÔNG thêm phương án thứ 4.' +
        (Number(engSanitizedParts.pet_listening_part1) > 0
          ? ' Riêng câu PET Listening Part 1 tình huống đời sống, thêm "option_image_prompts" (mảng 3 mô tả khẳng định hoàn toàn bằng tiếng Anh — CẤM từ phủ định như no/without/not — mô tả 3 vật thể/bối cảnh chính khác biệt rõ rệt, style "clean black-and-white textbook line-art illustration, isolated single subject on plain pure white background, centered composition, bold crisp outlines") kèm 3 SVG fallback nhẹ trong "options".'
          : '')
      : '',
    hasEng8OptMcq
      ? '- Với mỗi câu PET Reading Part 2 & Part 4 ("question_type": "mcq"): mảng "options" BẮT BUỘC GỒM ĐÚNG 8 PHƯƠNG ÁN [A..H] ("correct_index" từ 0 đến 7). Part 2 dùng ["A","B","C","D","E","F","G","H"]; Part 4 dùng đúng 8 câu hoàn chỉnh giữ nguyên thứ tự chung.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const multiSelectJsonConstraint =
    resolvedFormat.multiSelectCount > 0
      ? '- Với mỗi câu "multi_select": đặt "options" gồm 4–6 phương án và "correct_indices": [<danh sách các chỉ số đúng từ 0, VD: [0, 2]>].'
      : '';

  const dropdownMatchJsonConstraint =
    resolvedFormat.dropdownMatchCount > 0
      ? '- Với mỗi câu "dropdown_match": đặt "options": [] và "match_items": [{ "label": "...", "choices": ["...", "..."], "answer": "..." }] (tối thiểu 2 mục, tất cả mục dùng CHUNG MỘT mảng "choices" giống hệt nhau gồm 4–6 lựa chọn, "answer" nằm trong "choices").'
      : '';

  const answerFieldsPresent: string[] = [];
  if (resolvedFormat.mcqCount > 0) answerFieldsPresent.push('"correct_index"');
  if (resolvedFormat.multiSelectCount > 0) answerFieldsPresent.push('"correct_indices"');
  if (resolvedFormat.trueFalseCount > 0) answerFieldsPresent.push('"tf_answers"');
  if (resolvedFormat.shortAnswerCount > 0 || hasEngShortAns) {
    answerFieldsPresent.push('"short_answers"');
  }
  if (resolvedFormat.dropdownMatchCount > 0) answerFieldsPresent.push('"match_items"');
  const answerFieldsSummary =
    answerFieldsPresent.length > 0 ? answerFieldsPresent.join(' / ') : '"correct_index"';

  const jsonRules = [
    '- Xuất TOÀN BỘ kết quả vào DUY NHẤT 1 khối ```json ... ``` (KHÔNG văn bản ngoài code block).',
    `- Luôn viết "explanation" TRƯỚC khi chốt ${answerFieldsSummary} để lời giải và đáp án khớp 100%.`,
    '- Định dạng "explanation" ở MỌI dạng câu: dùng `\\n` (KHÔNG xuống dòng vật lý trong chuỗi JSON) tách từng ý/bước rõ ràng — tính toán/short_answer tách `Bước 1: ...\\nBước 2: ...\\n→ Kết quả: ...`; câu nhiều nhận định cố định trong "content" dùng `(1) Đúng vì ...\\n(2) Sai vì ...`; câu "true_false" hoặc "dropdown_match" dùng `a) ...\\nb) ...`; câu "mcq" và "multi_select" TUYỆT ĐỐI KHÔNG nhắc chữ cái A/B/C/D mà giải thích thẳng bằng nội dung cốt lõi của phương án đúng và vì sao các nội dung nhiễu sai.',
    eng3OptJsonConstraint,
    tfJsonConstraint,
    shortJsonConstraint,
    multiSelectJsonConstraint,
    dropdownMatchJsonConstraint,
    latexRule,
  ]
    .filter(Boolean)
    .join('\n');

  const mcqOptionsForSample = hasOnly3OptEngMcq
    ? '["Option A", "Option B", "Option C"]'
    : optionsSample;

  const mcqSampleBlock = `  {
    "question_type": "mcq",
    "passage": "",
    "content": "${contentSample}",
    "options": ${mcqOptionsForSample},
    "explanation": "${explanationSample}",
    "correct_index": 0,
    "difficulty": "easy"
  }`;

  const sampleSubCount = tfSpec.fixedCount ?? 6;
  const sampleOptsJson = Array.from(
    { length: sampleSubCount },
    (_, i) => `      "Mệnh đề ${getTrueFalseSubLabel(i)}"`,
  ).join(',\n');
  const sampleTfBoolsJson = Array.from(
    { length: sampleSubCount },
    (_, i) => i === 0 || i === sampleSubCount - 1,
  ).join(', ');
  const sampleExpLines = Array.from(
    { length: sampleSubCount },
    (_, i) => `${getTrueFalseSubLabel(i)}) ${i === 0 || i === sampleSubCount - 1 ? 'Đúng' : 'Sai'} — ...`,
  ).join('\\n');

  const tfSampleBlock = `  {
    "question_type": "true_false",
    "passage": "",
    "content": "Cho bối cảnh / dữ kiện chung để xét tính Đúng hoặc Sai của từng nhận định sau:",
    "options": [
${sampleOptsJson}
    ],
    "explanation": "${sampleExpLines}",
    "correct_index": 0,
    "tf_answers": [${sampleTfBoolsJson}],
    "difficulty": "medium"
  }`;

  const shortSampleBlock = `  {
    "question_type": "short_answer",
    "passage": "",
    "content": "Tính giá trị biểu thức ... (làm tròn kết quả đến hàng phần trăm, không ghi đơn vị).",
    "options": [],
    "explanation": "Bước 1: Xác định dữ kiện và công thức liên hệ ...\\nBước 2: Thay số và rút gọn biểu thức ...\\n→ Kết quả: 0,75.",
    "correct_index": 0,
    "short_answers": ["0,75"],
    "difficulty": "medium"
  }`;

  const multiSelectSampleBlock = `  {
    "question_type": "multi_select",
    "passage": "",
    "content": "Chọn TẤT CẢ các phát biểu đúng về ...",
    "options": ["Phương án thứ nhất", "Phương án thứ hai", "Phương án thứ ba", "Phương án thứ tư"],
    "explanation": "- Phương án thứ nhất: đúng vì ...\\n- Phương án thứ ba: đúng vì ...\\n- Các nội dung nhiễu còn lại: sai vì ...",
    "correct_indices": [0, 2],
    "difficulty": "medium"
  }`;

  const dropdownMatchSampleBlock = `  {
    "question_type": "dropdown_match",
    "passage": "",
    "content": "Chọn giá trị thích hợp cho từng mục sau (VD: cân bằng hệ số phản ứng / phần tử ma trận / khái niệm):",
    "options": [],
    "explanation": "a) Chọn 2 vì ...\\nb) Chọn 3 vì ...",
    "match_items": [
      { "label": "a =", "choices": ["1", "2", "3", "4"], "answer": "2" },
      { "label": "b =", "choices": ["1", "2", "3", "4"], "answer": "3" }
    ],
    "difficulty": "medium"
  }`;

  const sampleBlocks: string[] = [];
  if (resolvedFormat.mcqCount > 0) sampleBlocks.push(mcqSampleBlock);
  if (profile === 'english' && Number(engSanitizedParts.pet_listening_part1) > 0) {
    sampleBlocks.push(`  {
    "question_type": "mcq",
    "passage": "\`\`\`audio\\nurl: \\ntitle: Part 1 — Short Extracts\\nmaxPlays: 1\\ntranscript: |\\n  Narrator: Now look at Part One. For each question, choose the correct picture. [pause 4s]\\n  Narrator: Question 1. What time will the friends meet? [pause 4s]\\n  Man: Let's meet at a quarter past three.\\n  Woman: The museum closes early, so how about half past two instead? Wait—my bus arrives at 2:45.\\n  Man: Quarter to three outside the gate it is!\\n  Narrator: Question 2. Which bag will the speaker take on the trip? [pause 4s]\\n  Speaker A: Are you bringing the large rolling suitcase for the weekend trip?\\n  Speaker B: I thought about the suitcase, or maybe just a small handbag, but my hiking backpack is much easier to carry on the train.\\n  Speaker A: Good choice, a backpack fits right overhead!\\n\`\`\`",
    "content": "What time will the friends meet?",
    "options": [
      "\`\`\`svg\\n<svg viewBox=\\"0 0 180 130\\" fill=\\"none\\" stroke=\\"currentColor\\" stroke-width=\\"2\\" stroke-linecap=\\"round\\" stroke-linejoin=\\"round\\"><circle cx=\\"90\\" cy=\\"65\\" r=\\"46\\"/><line x1=\\"90\\" y1=\\"19\\" x2=\\"90\\" y2=\\"25\\"/><line x1=\\"136\\" y1=\\"65\\" x2=\\"130\\" y2=\\"65\\"/><line x1=\\"90\\" y1=\\"111\\" x2=\\"90\\" y2=\\"105\\"/><line x1=\\"44\\" y1=\\"65\\" x2=\\"50\\" y2=\\"65\\"/><line x1=\\"90\\" y1=\\"65\\" x2=\\"113\\" y2=\\"68\\" stroke-width=\\"3\\"/><line x1=\\"90\\" y1=\\"65\\" x2=\\"126\\" y2=\\"65\\"/></svg>\\n\`\`\`",
      "\`\`\`svg\\n<svg viewBox=\\"0 0 180 130\\" fill=\\"none\\" stroke=\\"currentColor\\" stroke-width=\\"2\\" stroke-linecap=\\"round\\" stroke-linejoin=\\"round\\"><circle cx=\\"90\\" cy=\\"65\\" r=\\"46\\"/><line x1=\\"90\\" y1=\\"19\\" x2=\\"90\\" y2=\\"25\\"/><line x1=\\"136\\" y1=\\"65\\" x2=\\"130\\" y2=\\"65\\"/><line x1=\\"90\\" y1=\\"111\\" x2=\\"90\\" y2=\\"105\\"/><line x1=\\"44\\" y1=\\"65\\" x2=\\"50\\" y2=\\"65\\"/><line x1=\\"90\\" y1=\\"65\\" x2=\\"113\\" y2=\\"59\\" stroke-width=\\"3\\"/><line x1=\\"90\\" y1=\\"65\\" x2=\\"90\\" y2=\\"101\\"/></svg>\\n\`\`\`",
      "\`\`\`svg\\n<svg viewBox=\\"0 0 180 130\\" fill=\\"none\\" stroke=\\"currentColor\\" stroke-width=\\"2\\" stroke-linecap=\\"round\\" stroke-linejoin=\\"round\\"><circle cx=\\"90\\" cy=\\"65\\" r=\\"46\\"/><line x1=\\"90\\" y1=\\"19\\" x2=\\"90\\" y2=\\"25\\"/><line x1=\\"136\\" y1=\\"65\\" x2=\\"130\\" y2=\\"65\\"/><line x1=\\"90\\" y1=\\"111\\" x2=\\"90\\" y2=\\"105\\"/><line x1=\\"44\\" y1=\\"65\\" x2=\\"50\\" y2=\\"65\\"/><line x1=\\"90\\" y1=\\"65\\" x2=\\"113\\" y2=\\"62\\" stroke-width=\\"3\\"/><line x1=\\"90\\" y1=\\"65\\" x2=\\"54\\" y2=\\"65\\"/></svg>\\n\`\`\`"
    ],
    "explanation": "Hai người lần lượt nhắc tới 3:15 và 2:30 nhưng loại trừ vì đóng cửa sớm và xe buýt tới lúc 2:45, nên chốt gặp nhau lúc 2:45 (quarter to three).",
    "correct_index": 2,
    "difficulty": "easy"
  },
  {
    "question_type": "mcq",
    "passage": "\`\`\`audio\\nurl: \\ntitle: Part 1 — Short Extracts\\nmaxPlays: 1\\ntranscript: |\\n  Narrator: Now look at Part One. For each question, choose the correct picture. [pause 4s]\\n  Narrator: Question 1. What time will the friends meet? [pause 4s]\\n  Man: Let's meet at a quarter past three.\\n  Woman: The museum closes early, so how about half past two instead? Wait—my bus arrives at 2:45.\\n  Man: Quarter to three outside the gate it is!\\n  Narrator: Question 2. Which bag will the speaker take on the trip? [pause 4s]\\n  Speaker A: Are you bringing the large rolling suitcase for the weekend trip?\\n  Speaker B: I thought about the suitcase, or maybe just a small handbag, but my hiking backpack is much easier to carry on the train.\\n  Speaker A: Good choice, a backpack fits right overhead!\\n\`\`\`",
    "content": "Which bag will the speaker take on the trip?",
    "options": [
      "\`\`\`svg\\n<svg viewBox=\\"0 0 180 130\\" fill=\\"none\\" stroke=\\"currentColor\\" stroke-width=\\"2\\"><rect x=\\"60\\" y=\\"34\\" width=\\"60\\" height=\\"72\\" rx=\\"6\\"/><path d=\\"M76 34V22h28v12\\"/><circle cx=\\"72\\" cy=\\"110\\" r=\\"4\\"/><circle cx=\\"108\\" cy=\\"110\\" r=\\"4\\"/></svg>\\n\`\`\`",
      "\`\`\`svg\\n<svg viewBox=\\"0 0 180 130\\" fill=\\"none\\" stroke=\\"currentColor\\" stroke-width=\\"2\\"><path d=\\"M54 56h72l-6 48H60z\\"/><path d=\\"M72 56a18 18 0 0 1 36 0\\"/></svg>\\n\`\`\`",
      "\`\`\`svg\\n<svg viewBox=\\"0 0 180 130\\" fill=\\"none\\" stroke=\\"currentColor\\" stroke-width=\\"2\\"><rect x=\\"58\\" y=\\"38\\" width=\\"64\\" height=\\"68\\" rx=\\"14\\"/><path d=\\"M74 38v-8a16 16 0 0 1 32 0v8\\"/><rect x=\\"70\\" y=\\"68\\" width=\\"40\\" height=\\"24\\" rx=\\"4\\"/></svg>\\n\`\`\`"
    ],
    "option_image_prompts": [
      "clean black-and-white textbook line-art illustration, isolated single subject on plain pure white background, centered composition, bold crisp outlines, one large hard-shell rolling suitcase with extendable top handle and bottom wheels",
      "clean black-and-white textbook line-art illustration, isolated single subject on plain pure white background, centered composition, bold crisp outlines, one small ladies tote handbag with short curved handles",
      "clean black-and-white textbook line-art illustration, isolated single subject on plain pure white background, centered composition, bold crisp outlines, one travel hiking backpack with front zipper pocket and shoulder straps"
    ],
    "explanation": "Người nói cân nhắc vali kéo (suitcase) và túi xách nhỏ (handbag) nhưng cuối cùng chọn ba lô (backpack) vì dễ mang lên tàu.",
    "correct_index": 2,
    "difficulty": "easy"
  }`);
  }
  if (resolvedFormat.multiSelectCount > 0) sampleBlocks.push(multiSelectSampleBlock);
  if (resolvedFormat.trueFalseCount > 0) sampleBlocks.push(tfSampleBlock);
  if (resolvedFormat.shortAnswerCount > 0) sampleBlocks.push(shortSampleBlock);
  if (hasEngOpenCloze) {
    sampleBlocks.push(`  {
    "question_type": "short_answer",
    "passage": "Hi Alex,\\nThanks for inviting me (1) _____ your weekend photography walk. The weather (2) _____ look great on Saturday...",
    "content": "Gap (1): Write ONE word that best fits gap (1).",
    "options": [],
    "explanation": "Cấu trúc cố định: invite somebody to something (mời ai tới sự kiện/hoạt động nào).",
    "correct_index": 0,
    "short_answers": ["to"],
    "difficulty": "easy"
  }`);
  }
  if (hasEngListeningPart3) {
    sampleBlocks.push(`  {
    "question_type": "short_answer",
    "passage": "\`\`\`audio\\nurl: \\ntitle: Part 3 — Gap Fill Notes\\nmaxPlays: 1\\ntranscript: |\\n  Narrator: Now look at Part Three. For each question, write the correct answer in the gap. You will hear a guide talking about a museum visit. [pause 12s]\\n  Woman: Welcome everyone to our Museum Visit...\\n\`\`\`",
    "content": "Museum Visit Notes\\nVisitor info • Place: Central Art Gallery\\nMeeting point: outside the _______",
    "options": [],
    "explanation": "Trong bài nghe người hướng dẫn nói sẽ tập trung bên ngoài thư viện (library).",
    "correct_index": 0,
    "short_answers": ["library"],
    "difficulty": "easy"
  }`);
  }
  if (hasEngWriting) {
    sampleBlocks.push(`  {
    "question_type": "writing",
    "passage": "<!--PET_WRITING:{\\"part\\":\\"part1_email\\"}-->\\nRead this email from your English-speaking friend Alex and the notes you have made.\\n\\nFrom: Alex\\nSubject: Weekend cycling trip\\n\\nHi!\\nI'm so excited about our cycling trip next weekend! Do you think we should go on Saturday or Sunday?\\nLet's meet outside the park at 9 a.m. What food or things should we bring?\\nAlso, would you like to invite anyone else from our class?\\nWrite back soon!\\nAlex\\n\\nNotes:\\n1. Great!\\n2. Say which day you prefer and why\\n3. Suggest what to bring\\n4. Say who to invite",
    "content": "Write an email to Alex using all the notes (about 100 words).",
    "options": [],
    "explanation": "Hi Alex,\\nThat sounds great! I can't wait for our cycling trip next weekend... (Model B1+ ~100 words covering all 4 notes)",
    "correct_index": 0,
    "difficulty": "medium"
  }`);
  }
  if (resolvedFormat.dropdownMatchCount > 0) sampleBlocks.push(dropdownMatchSampleBlock);
  const sampleArrayBody = sampleBlocks.length > 0 ? sampleBlocks.join(',\n') : mcqSampleBlock;

  return `${buildQuizSystemInstruction(params)}

YÊU CẦU ĐỊNH DẠNG ĐẦU RA JSON (BẮT BUỘC TUÂN THỦ):
${jsonRules}

KIỂM TRA CUỐI TRƯỚC KHI XUẤT JSON: rà lại mọi câu hỏi — (1) "explanation" tuyệt đối sạch, không chứa câu tự nhẩm/đổi đề và kết quả khớp 100% với đáp án ("short_answers"/"correct_index"/"tf_answers"); (2) mọi phương án sai của câu MCQ không có từ tuyệt đối lộ liễu (chỉ, hoàn toàn, duy nhất, luôn luôn, không bao giờ, mọi, tất cả) không thuộc nguyên văn định nghĩa, BẮT BUỘC viết lại phương án sai đó ngay bằng lỗi sai cơ chế/khái niệm tự nhiên.

Mẫu cấu trúc JSON:
\`\`\`json
[
${sampleArrayBody}
]
\`\`\`` +
    `${fileSection}${
      params.textContent?.trim()
        ? `\nNỘI DUNG TÀI LIỆU THAM KHẢO:\n${params.textContent.trim()}`
        : fileNames.length > 0
          ? '\nNỘI DUNG TÀI LIỆU THAM KHẢO:\n(Hãy đọc kỹ toàn bộ nội dung trong các tệp PDF/Ảnh được tải lên kèm theo prompt này để biên soạn câu hỏi.)'
          : ''
    }\n\nKHÁC VỚI ĐỀ TRÊN`;
}

export interface QuizBatchPlan {
  index: number;
  totalBatches: number;
  label: string;
  questionCount: number;
  quizFormat: QuizFormat;
  mcqCount: number;
  trueFalseCount: number;
  shortAnswerCount: number;
  multiSelectCount: number;
  dropdownMatchCount: number;
  englishParts?: EnglishPartsSelection;
  focusInstruction: string;
}

export const BATCH_TARGET_SIZE = 40;
export const AZURE_BATCH_TARGET_SIZE = 12;

export function planQuizBatches(
  params: GenerateQuizParams,
  options?: { maxBatchSize?: number },
): QuizBatchPlan[] {
  const batchTarget = Math.max(
    5,
    Math.min(BATCH_TARGET_SIZE, Math.round(options?.maxBatchSize ?? BATCH_TARGET_SIZE)),
  );
  const profile = detectPromptProfile(params.courseName, params.topic, params);
  const sanitizedParts = sanitizeEnglishParts(params.englishParts);
  const partsTotal = getEnglishPartsTotal(sanitizedParts);
  const resolved = resolveQuizFormatCounts({
    quizFormat: params.quizFormat,
    questionCount: params.questionCount,
    mcqCount: params.mcqCount,
    trueFalseCount: params.trueFalseCount,
    shortAnswerCount: params.shortAnswerCount,
    multiSelectCount: params.multiSelectCount,
    dropdownMatchCount: params.dropdownMatchCount,
    isEnglish: profile === 'english',
  });
  const effectiveTotal =
    profile === 'english' && partsTotal > 0 ? partsTotal : resolved.totalCount;

  if (effectiveTotal <= batchTarget) {
    return [
      {
        index: 0,
        totalBatches: 1,
        label: `Toàn bộ (${effectiveTotal} câu)`,
        questionCount: effectiveTotal,
        quizFormat: resolved.format,
        mcqCount: resolved.mcqCount,
        trueFalseCount: resolved.trueFalseCount,
        shortAnswerCount: resolved.shortAnswerCount,
        multiSelectCount: resolved.multiSelectCount,
        dropdownMatchCount: resolved.dropdownMatchCount,
        englishParts: profile === 'english' && partsTotal > 0 ? sanitizedParts : undefined,
        focusInstruction: '',
      },
    ];
  }

  const rawSlices: Array<Omit<QuizBatchPlan, 'index' | 'totalBatches' | 'focusInstruction'>> = [];

  const pushChunked = (
    count: number,
    fmt: QuizFormat,
    typeLabel: string,
    makeCounts: (c: number) => {
      mcq: number;
      tf: number;
      short: number;
      multi?: number;
      dropdown?: number;
    },
  ) => {
    if (count <= 0) return;
    const chunks = Math.max(1, Math.ceil(count / batchTarget));
    const base = Math.floor(count / chunks);
    let rem = count % chunks;
    for (let i = 0; i < chunks; i++) {
      const c = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      const counts = makeCounts(c);
      rawSlices.push({
        label: `${c} câu ${typeLabel}`,
        questionCount: c,
        quizFormat: fmt,
        mcqCount: counts.mcq,
        trueFalseCount: counts.tf,
        shortAnswerCount: counts.short,
        multiSelectCount: counts.multi ?? 0,
        dropdownMatchCount: counts.dropdown ?? 0,
      });
    }
  };

  if (profile === 'english' && partsTotal > 0) {
    const entries = (Object.entries(sanitizedParts) as Array<[keyof EnglishPartsSelection, number]>).filter(
      ([, v]) => v > 0,
    );
    let currentParts: EnglishPartsSelection = {};
    let currentSum = 0;
    const flushEnglishSlice = () => {
      if (currentSum <= 0) return;
      rawSlices.push({
        label: `${currentSum} câu Tiếng Anh`,
        questionCount: currentSum,
        quizFormat: 'mcq_only',
        mcqCount: currentSum,
        trueFalseCount: 0,
        shortAnswerCount: 0,
        multiSelectCount: 0,
        dropdownMatchCount: 0,
        englishParts: currentParts,
      });
      currentParts = {};
      currentSum = 0;
    };

    for (const [k, v] of entries) {
      if (v > batchTarget) {
        flushEnglishSlice();
        const chunks = Math.max(1, Math.ceil(v / batchTarget));
        const base = Math.floor(v / chunks);
        let rem = v % chunks;
        for (let i = 0; i < chunks; i++) {
          const c = base + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
          rawSlices.push({
            label: `${c} câu Tiếng Anh`,
            questionCount: c,
            quizFormat: 'mcq_only',
            mcqCount: c,
            trueFalseCount: 0,
            shortAnswerCount: 0,
            multiSelectCount: 0,
            dropdownMatchCount: 0,
            englishParts: { [k]: c },
          });
        }
        continue;
      }
      if (currentSum > 0 && currentSum + v > batchTarget) {
        flushEnglishSlice();
      }
      currentParts[k] = v;
      currentSum += v;
    }
    flushEnglishSlice();
  } else {
    pushChunked(resolved.mcqCount, 'mcq_only', 'MCQ', (c) => ({ mcq: c, tf: 0, short: 0 }));
    pushChunked(resolved.trueFalseCount, 'true_false_only', 'Đúng/Sai', (c) => ({
      mcq: 0,
      tf: c,
      short: 0,
    }));
    pushChunked(resolved.shortAnswerCount, 'short_answer_only', 'Trả lời ngắn', (c) => ({
      mcq: 0,
      tf: 0,
      short: c,
    }));
    pushChunked(resolved.multiSelectCount, 'mixed_gdpt_2025', 'Chọn nhiều', (c) => ({
      mcq: 0,
      tf: 0,
      short: 0,
      multi: c,
    }));
    pushChunked(resolved.dropdownMatchCount, 'mixed_gdpt_2025', 'Dropdown', (c) => ({
      mcq: 0,
      tf: 0,
      short: 0,
      dropdown: c,
    }));
  }

  const totalBatches = rawSlices.length;
  return rawSlices.map((slice, idx) => ({
    ...slice,
    index: idx,
    totalBatches,
    focusInstruction:
      totalBatches > 1
        ? `Đây là Lượt ${idx + 1}/${totalBatches} (${slice.label}). Giữ NGUYÊN CÙNG PHẠM VI & CHỦ ĐỀ TRỌNG TÂM của tác giả cho toàn đề; hãy khai thác các góc độ/tình huống mới và TUYỆT ĐỐI KHÔNG trùng lặp câu hỏi với các lượt khác.`
        : '',
  }));
}

export function applyBatchToQuizParams(
  params: GenerateQuizParams,
  batch: QuizBatchPlan,
): GenerateQuizParams {
  return {
    ...params,
    quizFormat: batch.quizFormat,
    questionCount: batch.questionCount,
    mcqCount: batch.mcqCount,
    trueFalseCount: batch.trueFalseCount,
    shortAnswerCount: batch.shortAnswerCount,
    multiSelectCount: batch.multiSelectCount,
    dropdownMatchCount: batch.dropdownMatchCount,
    englishParts: batch.englishParts,
    batchInstruction: batch.focusInstruction || params.batchInstruction,
  };
}
