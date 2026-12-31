import { CORS_HEADERS } from '../lib/constants.js';
import { jsonResponse, readJsonBodySafe } from '../lib/http.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

// ============================================================================
// 5c. AI GENERATE QUIZ WORKER ENDPOINT (/api/cf/ai/generate-quiz)
// ============================================================================

const AI_GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-2.5-flash'];

const AI_PER_MODEL_TIMEOUT_MS = 50_000;

const AI_TOTAL_WALL_BUDGET_MS = 110_000;

const AI_MAX_POOL_KEYS_PER_REQUEST = 4;

const AI_TIMEOUT_FRIENDLY_ERROR =
  'AI xử lý tài liệu quá lâu. Hãy thử giảm số câu mỗi lần tạo (10–15 câu), chia nhỏ tài liệu, hoặc nhập Gemini API Key cá nhân trong Cài đặt để chạy trực tiếp.';

const AI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          question_type: {
            type: 'STRING',
            enum: ['mcq', 'true_false', 'short_answer', 'multi_select', 'dropdown_match', 'writing'],
          },
          passage: { type: 'STRING' },
          content: { type: 'STRING' },
          options: { type: 'ARRAY', items: { type: 'STRING' } },
          option_image_prompts: { type: 'ARRAY', items: { type: 'STRING' } },
          explanation: { type: 'STRING' },
          correct_index: { type: 'INTEGER' },
          correct_indices: { type: 'ARRAY', items: { type: 'INTEGER' } },
          tf_answers: { type: 'ARRAY', items: { type: 'BOOLEAN' } },
          short_answers: { type: 'ARRAY', items: { type: 'STRING' } },
          match_items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                label: { type: 'STRING' },
                choices: { type: 'ARRAY', items: { type: 'STRING' } },
                answer: { type: 'STRING' },
              },
            },
          },
          difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] },
          needs_image: { type: 'BOOLEAN' },
          image_hint: { type: 'STRING' },
        },
        required: ['question_type', 'content', 'explanation', 'difficulty'],
      },
    },
  },
  required: ['questions'],
};

const AI_STUDY_NOTE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    summary: { type: 'STRING' },
    content: { type: 'STRING' },
  },
  required: ['title', 'summary', 'content'],
};

const AI_DIFFICULTY_SPECS = {
  mixed: {
    promptLabel: 'Ma trận thi chuẩn (30% Dễ • 50% Trung bình • 20% Khó)',
    ratios: { easy: 0.3, medium: 0.5, hard: 0.2 },
  },
  easy: {
    promptLabel: 'Nền tảng / Cơ bản (70% Dễ • 30% Trung bình • 0% Khó)',
    ratios: { easy: 0.7, medium: 0.3, hard: 0 },
  },
  medium: {
    promptLabel: 'Chuẩn kiểm tra (20% Dễ • 60% Trung bình • 20% Khó)',
    ratios: { easy: 0.2, medium: 0.6, hard: 0.2 },
  },
  hard: {
    promptLabel: 'Nâng cao / Phân loại (10% Dễ • 40% Trung bình • 50% Khó)',
    ratios: { easy: 0.1, medium: 0.4, hard: 0.5 },
  },
};

function aiBuildStudyNoteLanguageSection(language, profile, bs) {
  if (language !== 'en') return [];
  if (profile === 'english') {
    return [
      'NGÔN NGỮ BÀI VIẾT — TIẾNG ANH HỌC THUẬT (BẮT BUỘC):',
      '- Toàn bộ "title", "summary" và "content" viết bằng Tiếng Anh học thuật rõ ràng, chuẩn xác (phù hợp sinh viên hệ K / lớp giảng dạy bằng Tiếng Anh).',
    ];
  }
  return [
    'NGÔN NGỮ BÀI VIẾT — TIẾNG ANH HỌC THUẬT (ENGLISH-MEDIUM INSTRUCTION, BẮT BUỘC):',
    '- Viết TOÀN BỘ "title", "summary" và "content" (lý thuyết, định nghĩa, định lý, bảng so sánh, quy trình, công thức và mục cuối `## Key Exam Focus & Common Pitfalls`) bằng Tiếng Anh học thuật chuẩn chuyên ngành (phù hợp sinh viên hệ K tại HNUE).',
    `- Dùng đúng thuật ngữ chuyên môn tiếng Anh (VD: danh pháp IUPAC quốc tế cho Hóa học, thuật ngữ Toán/Thống kê/Triết học/Tâm lí học chuẩn giáo trình tiếng Anh); giữ nguyên Markdown \`##\` và công thức LaTeX/KaTeX ($${bs}ce{...}$, $...$, $$...$$).`,
  ];
}

function aiBuildLanguagePromptSection(language, profile, bs) {
  if (language !== 'en') return [];
  if (profile === 'english') {
    return [
      'NGÔN NGỮ: 100% Tiếng Anh học thuật cho "passage", "content", "options" và "explanation" (không trộn tiếng Việt).',
    ];
  }
  return [
    'NGÔN NGỮ (ENGLISH-MEDIUM INSTRUCTION):',
    `- Viết TOÀN BỘ "passage", "content", "options", mệnh đề Đ/S và "explanation" bằng Tiếng Anh học thuật chuẩn chuyên ngành (danh pháp IUPAC cho Hóa học, thuật ngữ chuẩn giáo trình EN, KHÔNG dịch word-by-word; giữ nguyên LaTeX $${bs}ce{...}$, $...$).`,
  ];
}

function aiBuildPurposePromptSection(purpose, profile) {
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

function aiResolveDifficultyDistribution(difficulty, questionCount, customRatiosRaw) {
  const total = Math.max(1, Math.round(questionCount));
  let ratios = AI_DIFFICULTY_SPECS.mixed.ratios;
  let promptLabel = AI_DIFFICULTY_SPECS.mixed.promptLabel;

  if (difficulty === 'custom' && customRatiosRaw && typeof customRatiosRaw === 'object') {
    const rawEasy = Math.max(0, Math.round(Number(customRatiosRaw.easy ?? 0)));
    const rawMedium = Math.max(0, Math.round(Number(customRatiosRaw.medium ?? 0)));
    const rawHard = Math.max(0, Math.round(Number(customRatiosRaw.hard ?? 0)));
    const sum = rawEasy + rawMedium + rawHard;
    if (sum > 0) {
      const easyPct = Math.round((rawEasy / sum) * 100);
      const hardPct = Math.min(100 - easyPct, Math.round((rawHard / sum) * 100));
      const mediumPct = Math.max(0, 100 - easyPct - hardPct);
      ratios = { easy: easyPct / 100, medium: mediumPct / 100, hard: hardPct / 100 };
      promptLabel = `Tùy chỉnh (${easyPct}% Dễ • ${mediumPct}% Trung bình • ${hardPct}% Khó)`;
    }
  } else {
    const spec = AI_DIFFICULTY_SPECS[difficulty] ?? AI_DIFFICULTY_SPECS.mixed;
    ratios = spec.ratios;
    promptLabel = spec.promptLabel;
  }

  const easyCount = ratios.easy === 0 ? 0 : Math.round(total * ratios.easy);
  let hardCount = ratios.hard === 0 ? 0 : Math.round(total * ratios.hard);
  if (easyCount + hardCount > total) {
    hardCount = Math.max(0, total - easyCount);
  }
  const mediumCount = Math.max(0, total - easyCount - hardCount);

  return { promptLabel, easyCount, mediumCount, hardCount };
}

function aiBuildDifficultyPromptLine(difficulty, questionCount, customRatiosRaw) {
  const total = Math.max(1, Math.round(questionCount));
  const { promptLabel, easyCount, mediumCount, hardCount } = aiResolveDifficultyDistribution(
    difficulty,
    total,
    customRatiosRaw,
  );
  return `Mức độ: ${promptLabel}. Phân bố bắt buộc (tổng ${total} câu): ${easyCount} câu "easy", ${mediumCount} câu "medium", ${hardCount} câu "hard" — hãy gán đúng trường "difficulty" ("easy" | "medium" | "hard") tương ứng cho từng câu theo đúng số lượng trên.`;
}

function aiBuildTopicDirectiveSection(topic, task) {
  const clean = topic.trim();
  if (!clean) return [];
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

function aiBuildSourceVisualRules(profile, isMatrixCourse, isStatisticsCourse) {
  const items = [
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

const AI_ENGLISH_PART_LIMITS = {
  pet_part1: 20,
  pet_part2: 15,
  pet_part3: 20,
  pet_part4: 15,
  pet_part5: 20,
  pet_part6: 20,
  vocab_grammar: 30,
  toeic_part5: 30,
  toeic_part6: 20,
  toeic_part7: 30,
  vstep_reading: 40,
  ielts_reading: 40,
  toeic_listening: 40,
  pet_listening_part1: 15,
  pet_listening_part2: 20,
  pet_listening_part3: 20,
  pet_listening_part4: 20,
  vstep_listening: 35,
  thpt_ad_cloze: 15,
  thpt_leaflet_cloze: 15,
  thpt_rearrange: 15,
  thpt_clause_cloze: 15,
  thpt_short_reading: 15,
  thpt_long_reading: 20,
};

function aiHasThptEnglishParts(parts) {
  if (!parts || typeof parts !== 'object') return false;
  return [
    'thpt_ad_cloze',
    'thpt_leaflet_cloze',
    'thpt_rearrange',
    'thpt_clause_cloze',
    'thpt_short_reading',
    'thpt_long_reading',
  ].some((k) => Number(parts[k]) > 0);
}

function aiSanitizeEnglishParts(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const cleaned = {};
  for (const key of Object.keys(AI_ENGLISH_PART_LIMITS)) {
    const val = Number(raw[key]);
    if (Number.isFinite(val) && val >= 1) {
      cleaned[key] = Math.min(AI_ENGLISH_PART_LIMITS[key], Math.max(1, Math.round(val)));
    }
  }
  const legacyPetListening = Number(raw.pet_listening);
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

function aiGetEnglishPartsTotal(parts) {
  return Object.keys(AI_ENGLISH_PART_LIMITS).reduce((sum, key) => {
    const val = Number(parts[key]);
    return Number.isFinite(val) && val > 0 ? sum + Math.round(val) : sum;
  }, 0);
}

function aiBuildEnglishPartsSummary(parts) {
  const segments = [];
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

function aiGetEnglishPartsPromptLines(parts) {
  const activeCount = aiGetEnglishPartsTotal(parts);
  if (aiHasThptEnglishParts(parts)) {
    const thptUnselected = [];
    if (!parts.thpt_ad_cloze) thptUnselected.push('Đọc điền Quảng cáo/Thông báo');
    if (!parts.thpt_leaflet_cloze) thptUnselected.push('Đọc điền Tờ rơi/Hướng dẫn');
    if (!parts.thpt_rearrange) thptUnselected.push('Sắp xếp hội thoại/Thư/Đoạn văn');
    if (!parts.thpt_clause_cloze) thptUnselected.push('Đọc điền khuyết Mệnh đề/Cụm từ');
    if (!parts.thpt_short_reading) thptUnselected.push('Đọc hiểu ngắn');
    if (!parts.thpt_long_reading) thptUnselected.push('Đọc hiểu dài');

    const lines = [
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

  const unselectedLabels = [];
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
  if (!parts.vstep_listening) unselectedLabels.push('VSTEP Listening');

  const lines = [`- PHÂN BỔ ĐÚNG ${activeCount} CÂU THEO PHẦN:`];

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
        '    (dùng nhãn `Man:`, `Woman:`, `Speaker A:`, `Speaker B:` rõ từng dòng, KHÔNG đọc đáp án lộ trong "content", chỉ rõ câu nghe mấu chốt trong "explanation").',
    );
  }
  if (parts.pet_listening_part1) {
    lines.push(
      `  ${idx++}) Cambridge B1 PET Listening Part 1 (${parts.pet_listening_part1} câu chọn tranh A–C = ${parts.pet_listening_part1} tình huống đời sống ngắn độc lập 55–85 từ): mỗi câu có 1 "passage" RIÊNG dạng block audio:\n` +
        '```audio\nurl: \nmaxPlays: 2\ntranscript: |\n  Man: ...\n  Woman: ...\n```\n' +
        '    (dùng nhãn `Man:`, `Woman:`, `Speaker A:`, `Speaker B:`, hoặc `Narrator:` cho độc thoại thông báo). BẮT BUỘC GÂY NHIỄU ĐỦ CẢ 3 HÌNH: chi tiết của cả 3 phương án A, B, C đều phải được nhắc tới trong transcript (người nói cân nhắc/loại trừ 2 phương án sai trước khi chốt đáp án đúng). Đặt "question_type": "mcq", chỉ dùng ĐÚNG 3 phương án ("correct_index" từ 0 đến 2) theo **CHIẾN LƯỢC HYBRID**:\n' +
        '    • **Nhóm A — Câu hỏi Giờ giấc (đồng hồ kim/số), Ngày tháng / Lịch, Thời tiết, Số lượng / Hình học, Vé / Nhãn giá, Sơ đồ đường đi / Biển báo:** ƯU TIÊN DÙNG SVG TRỰC TIẾP để chính xác 100%: vẽ **3 khối ` ```svg ` line-art chuẩn xác** (`viewBox="0 0 180 130"`, `stroke="currentColor"`, `fill="none"`, `stroke-width="2"`, KHÔNG ghi chữ A/B/C trong SVG) vào 3 phần tử của `"options"` (KHÔNG xuất `option_image_prompts`). Riêng **đồng hồ kim**, BẮT BUỘC tính CHÍNH XÁC tọa độ góc kim giờ (`30°/giờ + 0.5°×phút`, VD `8:30` thì kim giờ nằm giữa số 8 và 9) & kim phút (`6°/phút`), kèm vạch `12, 3, 6, 9`.\n' +
        '    • **Nhóm B — Câu hỏi tình huống đời sống (phương tiện, hành lý, đồ vật, nhạc cụ, hoạt động, bối cảnh công cộng...):** xuất thêm `"option_image_prompts": ["...", "...", "..."]` gồm **3 prompt tiếng Anh** vẽ tranh AI bằng Workers AI; ĐỒNG THỜI vẫn điền 3 khối ` ```svg ` line-art tối giản trong `"options"` (`viewBox="0 0 180 130"`, KHÔNG ghi chữ A/B/C) làm **hình fallback nhẹ**. QUY TẮC BẮT BUỘC CHO `option_image_prompts`:\n' +
        '      1) **Khác biệt rõ rệt về VẬT THỂ hoặc BỐI CẢNH CHÍNH:** 3 tranh A, B, C phải là 3 vật thể/bối cảnh khác nhau hoàn toàn để tranh vẽ ra dễ phân biệt 100% (VD: xe đạp vs xe buýt vs tàu hỏa; vali kéo vs ba lô vs túi xách tay; cây đàn guitar vs máy ảnh vs bộ cọ vẽ). CẤM chỉ đổi chi tiết nhỏ khó nhìn.\n' +
        '      2) **CẤM TUYỆT ĐỐI TỪ PHỦ ĐỊNH** (`no`, `without`, `not`, `never`, `empty`, `missing` — ngay cả `no text`/`no letters` cũng CẤM!). Chỉ dùng cụm khẳng định thuần túy theo mẫu: `clean black-and-white textbook line-art illustration, isolated single subject on plain pure white background, centered composition, bold crisp outlines, <vật thể/bối cảnh chính>`.\n' +
        '      3) Tránh các từ dễ kích nhầm bộ lọc an toàn (`bed`, `bedroom`, `bath`, `shower`, `swimsuit`, `bikini`, `shorts`, `girl`, `boy`, `woman`, `man`, `hot`, `wet`, `wine`, `beer`, `knife`, `naked`), ưu tiên danh từ đồ vật & cảnh công cộng trung tính (`person`, `student`, `park`, `cafe`, `study desk`, `suitcase`, `umbrella`, `bicycle`, `backpack`, `jacket`, `juice cup`, `spoon`).\n' +
        '    • (CẤM `<script>`, `on*`, `<image>`, link ngoài trong SVG fallback).',
    );
  }
  if (parts.pet_listening_part2) {
    lines.push(
      `  ${idx++}) Cambridge B1 PET Listening Part 2 (${parts.pet_listening_part2} câu = ${parts.pet_listening_part2} hội thoại ngắn 2 người độc lập, 1 câu/hội thoại): mỗi câu có 1 "passage" RIÊNG dạng block audio 60–90 từ:\n` +
        '```audio\nurl: \nmaxPlays: 2\ntranscript: |\n  Man: ...\n  Woman: ...\n```\n' +
        '    (dùng nhãn `Man:`, `Woman:`, `Speaker A:`, `Speaker B:`). TRONG "content": đặt 1 câu dẫn bối cảnh ngắn (VD: "You will hear two friends talking about...") + 1 câu hỏi về ý chính (gist), thái độ, đồng ý/không đồng ý hoặc mục đích người nói. BẮT BUỘC đặt "question_type": "mcq" và mảng "options" CHỈ CÓ ĐÚNG 3 PHƯƠNG ÁN [A, B, C] ("correct_index" từ 0 đến 2 — TUYỆT ĐỐI KHÔNG thêm phương án thứ 4).',
    );
  }
  if (parts.pet_listening_part3) {
    const monoCount = parts.pet_listening_part3 > 8 ? 2 : 1;
    lines.push(
      `  ${idx++}) Cambridge B1 PET Listening Part 3 (${parts.pet_listening_part3} câu điền từ vào ghi chú / biểu mẫu tóm tắt, chia ${monoCount} bài độc thoại ~220–320 từ): các câu trong cùng bài độc thoại BẮT BUỘC có "passage" GIỐNG HỆT NHAU dạng block audio (bài thông báo, hướng dẫn chuyến đi, giới thiệu sự kiện/bảo tàng, bắt đầu transcript bằng câu giới thiệu bối cảnh):\n` +
        '```audio\nurl: \nmaxPlays: 2\ntranscript: |\n  Narrator: You will hear...\n```\n' +
        '    BẮT BUỘC đặt "question_type": "short_answer", "options": [], "correct_index": 0, và "short_answers": ["<đáp án nghe trực tiếp>"] (CHỈ điền 1–2 từ tiếng Anh, con số, ngày tháng hoặc giờ xuất hiện nguyên dạng trong audio — KHÔNG đổi thì/dạng từ; có thể kèm biến thể viết tương đương nếu là giờ/ngày như ["5.30", "5:30"]). TRONG "content": viết tóm tắt dạng notes/form có chỗ trống `_______`, câu chữ xung quanh chỗ trống PHẢI paraphrase so với transcript, còn trong transcript có 1–2 chi tiết gây nhiễu tự nhiên.',
    );
  }
  if (parts.pet_listening_part4) {
    const intCount = parts.pet_listening_part4 > 8 ? 2 : 1;
    lines.push(
      `  ${idx++}) Cambridge B1 PET Listening Part 4 (${parts.pet_listening_part4} câu, chia ${intCount} bài phỏng vấn dài ~350–480 từ giữa MC/người dẫn và khách mời): các câu trong cùng bài phỏng vấn BẮT BUỘC có "passage" GIỐNG HỆT NHAU dạng block audio:\n` +
        '```audio\nurl: \nmaxPlays: 2\ntranscript: |\n  Speaker A: ...\n  Speaker B: ...\n```\n' +
        '    (`Speaker A:` là host, `Speaker B:` là khách mời). Các câu hỏi đi theo ĐÚNG THỨ TỰ thông tin trong bài phỏng vấn, dùng paraphrase ở cả câu hỏi lẫn đáp án, kiểm tra chi tiết kết hợp cảm nhận/ý kiến của khách mời. BẮT BUỘC đặt "question_type": "mcq" và mảng "options" CHỈ CÓ ĐÚNG 3 PHƯƠNG ÁN [A, B, C] ("correct_index" từ 0 đến 2 — TUYỆT ĐỐI KHÔNG thêm phương án thứ 4).',
    );
  }
  if (parts.vstep_listening) {
    lines.push(
      `  ${idx++}) VSTEP Listening B1–C1 (${parts.vstep_listening} câu): phối hợp thông báo/hướng dẫn ngắn (1–2 câu/audio), hội thoại (3–4 câu/audio) và bài giảng học thuật ngắn (4–5 câu/audio), gán GIỐNG HỆT NHAU vào "passage" từng nhóm dưới dạng block markdown:\n` +
        '```audio\nurl: \nmaxPlays: 1\ntranscript: |\n  Man: ...\n  Woman: ...\n```\n' +
        '    (hoặc `Speaker A:` / `Narrator:` cho bài nói đơn; hỏi detail, purpose, inference, speaker intention).',
    );
  }
  if (unselectedLabels.length > 0) {
    lines.push(`- CẤM tạo dạng không chọn: ${unselectedLabels.join(', ')}.`);
  }

  return lines;
}

const AI_ENGLISH_PROFILE_REGEX =
  /ti[eế]ng\s*anh|\benglish\b|\bcambridge\b|\bpet\b|\bb1\b|\btoeic\b|\bvstep\b|\bielts\b/i;

const AI_PEDAGOGY_PROFILE_REGEX =
  /t[aâ]m\s*l[iíý]\s*h[oọ]c|gi[aá]o\s*d[uụ]c\s*h[oọ]c|giao\s*ti[eế]p\s*s[uư]\s*ph[aạ]m|l[yý]\s*lu[aậ]n\s*d[aạ]y\s*h[oọ]c|\bppdh\b|ph[uư][oơ]ng\s*ph[aá]p\s*d[aạ]y\s*h[oọ]c|d[aạ]y\s*h[oọ]c|đ[aá]nh\s*gi[aá]\s*(?:trong\s+)?gi[aá]o\s*d[uụ]c|ch[uư][oơ]ng\s*tr[iì]nh\s*nh[aà]\s*tr[uư][oờ]ng|\bnvsp\b|nghi[eệ]p\s*v[uụ]\s*s[uư]\s*ph[aạ]m|s[uư]\s*ph[aạ]m/i;

const AI_MATH_IT_PROFILE_REGEX =
  /\bto[aá]n\b|\bmath\s*\d*\b|th[oố]ng\s*k[eê]|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|vi\s*t[ií]ch\s*ph[aâ]n|đ[aạ]i\s*s[oố]|gi[aả]i\s*t[ií]ch|h[iì]nh\s*h[oọ]c|x[aá]c\s*su[aấ]t|v[aậ]t\s*l[iíý]|khoa\s*h[oọ]c\s*m[aá]y\s*t[ií]nh|tin\s*h[oọ]c|l[aậ]p\s*tr[iì]nh|c[aấ]u\s*tr[uú]c\s*d[uữ]\s*li[eệ]u|thu[aậ]t\s*to[aá]n|c[oơ]\s*s[oở]\s*d[uữ]\s*li[eệ]u|\b(?:math|calculus|algebra|geometry|statistics|physics|computer\s*science|programming)\b/i;

const AI_MATRIX_COURSE_REGEX =
  /\bmath\s*160\b|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|đ[aạ]i\s*s[oố]\s*tuy[eế]n\s*t[ií]nh|\blinear\s*algebra\b|\bmatrix\b|\bdeterminant\b/i;

const AI_EDUCATION_PSYCH_REGEX =
  /\bpsyc\s*101\b|\bpsy\s*202\b|t[aâ]m\s*l[iíý]\s*h[oọ]c\s*gi[aá]o\s*d[uụ]c/i;

const AI_TF_SUB_LABELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

const AI_STATISTICS_COURSE_REGEX =
  /\bmath\s*137\b|th[oố]ng\s*k[eê]|x[aá]c\s*su[aấ]t\s*th[oố]ng\s*k[eê]|\bstatistics\b/i;

const AI_POLITICS_LAW_PROFILE_REGEX =
  /tri[eế]t\s*h[oọ]c|kinh\s*t[eế]|x[aã]\s*h[oộ]i\s*h[oọ]c|v[aă]n\s*h[oọ]c|ng[uữ]\s*v[aă]n|s[uử]\s*h[oọ]c|l[iị]ch\s*s[uử]|đ[iị]a\s*l[iíý]|\bktct\b|\bcnxhkh\b|ch[uủ]\s*ngh[iĩ]a\s*x[aã]\s*h[oộ]i|t[uư]\s*t[uư][oở]ng\s*h[oồ]\s*ch[ií]\s*minh|\btthcm\b|ph[aá]p\s*lu[aậ]t|lu[aậ]t\s*h[oọ]c|\blu[aậ]t\b|qu[oố]c\s*ph[oò]ng|\bgdqp\b|an\s*ninh|qu[aâ]n\s*s[uự]|chi[eế]n\s*đ[aấ]u|ch[ií]nh\s*tr[iị]|c[oô]ng\s*d[aâ]n|gdkt\s*&\s*pl|gi[aá]o\s*d[uụ]c\s*kt\s*&\s*pl/i;

const AI_CHEM_COURSE_TOPIC_REGEX =
  /\bchem(?:istry)?\b|\bbio(?:logy)?\b|sinh\s*h[oọ]c|sinh\s*th[aá]i|di\s*truy[eề]n|h[oó]a\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử]|ch[aấ]t|tr[iị])|ho[aá]\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử])|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|hidrocacbon|hydrocarbon|c[aâ]n\s*b[aằ]ng\s*ion|ph[aâ]n\s*t[ií]ch\s*th[eể]\s*t[ií]ch|ph[aâ]n\s*t[ií]ch\s*c[oô]ng\s*c[uụ]|th\s*ph[aâ]n\s*t[ií]ch|th\s*h[uữ]u\s*c[oơ]|pp\s*ph[oổ]|c[aấ]u\s*tr[uú]c\s*ho[aá]\s*h[oọ]c|c[aấ]u\s*tr[uú]c\s*h[oó]a\s*h[oọ]c|khtn|khoa\s*h[oọ]c\s*t[uự]\s*nhi[eê]n|đ[iị][eệ]n\s*ho[aá]|đ[iị][eệ]n\s*h[oó]a|nhi[eệ]t\s*đ[oộ]ng|đ[oộ]ng\s*h[oó]a|l[uư][oợ]ng\s*t[uử]|iupac/i;

const AI_CHEM_TEXT_REGEX =
  /\\ce\{|h[oó]a\s*h[oọ]c|ho[aá]\s*h[oọ]c|nguy[eê]n\s*t[oố]\s*h[oó]a|ph[aả]n\s*[uứ]ng\s*h[oó]a|li[eê]n\s*k[eế]t\s*h[oó]a|c[aâ]n\s*b[aằ]ng\s*h[oó]a|h[oó]a\s*tr[iị]|h[oó]a\s*ch[aấ]t|chu[aẩ]n\s*đ[oộ]|hiđrocacbon|hidrocacbon|axit\s+cacboxylic|acid\s+carboxylic|iupac|\bpka\b|\bpkb\b|\bmol\/l\b/i;

function aiIsEducationPsychCourseContext(params) {
  const code = params.courseCode?.trim() || '';
  if (/^PSYC\s*101$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return AI_EDUCATION_PSYCH_REGEX.test(combined);
}

function aiIsMatrixCourseContext(params) {
  const code = params.courseCode?.trim() || '';
  if (/^MATH\s*160$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return AI_MATRIX_COURSE_REGEX.test(combined);
}

function aiIsStatisticsCourseContext(params) {
  if (aiIsMatrixCourseContext(params)) return false;
  const code = params.courseCode?.trim() || '';
  if (/^MATH\s*137$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return AI_STATISTICS_COURSE_REGEX.test(combined);
}

function aiIsPhilosophyCourseContext(params) {
  const code = params.courseCode?.trim() || '';
  if (/^(?:PHIL|PHIS)\s*105$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return /tri[eế]t\s*h[oọ]c\s*m[aá]c|\bphil\s*105\b|\bphis\s*105\b/i.test(combined);
}

function aiDetectPromptProfile(courseName = '', topic = '', extra = {}) {
  const code = extra?.courseCode?.trim() || '';
  const upperCode = code.toUpperCase();
  const category = extra?.courseCategory?.trim() || '';
  const headerText = `${courseName} ${topic}`.trim();

  if (
    upperCode === 'THPT-ANH' ||
    upperCode.startsWith('ENG-') ||
    (code && /^ENGL/i.test(code)) ||
    AI_ENGLISH_PROFILE_REGEX.test(headerText)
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
  if ((code && /^PSYC/i.test(code)) || AI_PEDAGOGY_PROFILE_REGEX.test(headerText)) {
    return 'pedagogy_psych';
  }
  if ((code && /^(?:MATH|COMP|PHYS)/i.test(code)) || AI_MATH_IT_PROFILE_REGEX.test(headerText)) {
    return 'math_it';
  }
  if (
    (code && /^(?:PHIL|PHIS|POLI|DEFE|LAWS?)/i.test(code)) ||
    AI_POLITICS_LAW_PROFILE_REGEX.test(headerText)
  ) {
    return 'politics_law';
  }
  if (
    (code && /^(?:CHEM|BIO)/i.test(code)) ||
    AI_CHEM_COURSE_TOPIC_REGEX.test(headerText) ||
    (extra?.textContent && AI_CHEM_TEXT_REGEX.test(extra.textContent.slice(0, 6000)))
  ) {
    return 'chemistry';
  }

  if (category === 'Chuyên ngành Hóa học') return 'chemistry';
  if (category === 'Nghiệp vụ Sư phạm') return 'pedagogy_psych';
  if (category === 'Lý luận & Môn chung' || category === 'GD Quốc phòng' || category === 'THPT • Văn & KHXH') {
    return 'politics_law';
  }
  if (category === 'Toán - Tin & Ngoại ngữ') return 'math_it';
  if (category === 'Tiếng Anh • Chứng chỉ Quốc tế') return 'english';

  return 'general';
}

function aiGetEnglishFocusLines(englishFocus = 'mixed_pet') {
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

function aiGetProfilePromptSection(
  profile,
  courseName,
  bs,
  englishFocus,
  englishParts,
  isMatrixCourse = false,
  isStatisticsCourse = false,
  hasHardQuestions = true,
  language = 'vi',
  isPhilosophyCourse = false,
) {
  const highCogLine = hasHardQuestions
    ? '- Câu Vận dụng cao bậc Đại học phải kiểm tra tư duy thiết lập mô hình, kết hợp nhiều quy luật/định luật hoặc xử lý dữ kiện mới (tránh chỉ kéo dài phép tính cơ học); phương án nhiễu đại diện cho lỗi sai điều kiện áp dụng hoặc nhầm bước bản chất, không lộ liễu về độ lớn để đoán bừa.'
    : '- Câu mức Thông hiểu / Vận dụng vừa tập trung kiểm tra hiểu đúng bản chất định luật, điều kiện áp dụng và tính toán gọn sạch (KHÔNG ra bài toán Vận dụng cao đánh đố).';

  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ HÓA HỌC / KHTN:',
        '- Danh pháp IUPAC quốc tế (ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); CẤM tên phiên âm cũ (axit axetic, axeton, đồng, oxi, hiđro, benzen).',
        `- Công thức hóa học/ion/phương trình dùng $${bs}ce{...}$ (hoặc $$$${bs}ce{...}$$); công thức toán/lượng tử/nhiệt động dùng $...$ / $$...$$.`,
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
          `- Công thức viết LaTeX $...$/$$...$$ ($${bs}bar{x}$, $${bs}sigma^2$, $${bs}chi^2$, $${bs}Phi(z)$); thống nhất ${decimalRule}.`,
          highCogLine,
          '- Nhiễu từ lỗi thống kê hay gặp (nhầm $z_{\\alpha/2}$ vs $t_{\\alpha/2}$, sai lầm loại I/II, sai bước làm tròn/đổi %), giữ cùng định dạng ở 4 phương án.',
          `- Phủ 5 mảng: (1) Xác suất & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$); (2) 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ), tổng thể/mẫu, tham số/thống kê mẫu, outlier; (3) Khoảng tin cậy & tìm ngược $n$/độ lệch chuẩn; (4) Kiểm định $H_0/H_1$ (1 phía/2 phía, $p$-value, $${bs}alpha = ${decimalSample}$, sai lầm loại I $${bs}alpha$ vs loại II $${bs}beta$); (5) Tương quan & Hồi quy ($\\hat{y}=a+bx$, hệ số góc $b$, $R^2$).`,
          '- Mọi câu dùng giá trị tới hạn ($z, t, \\chi^2, \\Phi(z)$) BẮT BUỘC ghi sẵn bảng tra và quy tắc làm tròn ngay trong đề.',
        ];
      }

      return [
        isMatrixCourse
          ? 'ĐẶC THÙ MA TRẬN / ĐẠI SỐ TUYẾN TÍNH (MATH160 — KTHP 60 PHÚT: 24 MCQ × 0,25đ + 8 TLN × 0,5đ = 10đ, KHÔNG MÁY TÍNH CẦM TAY):'
          : 'ĐẶC THÙ TOÁN HỌC / TIN HỌC:',
        isMatrixCourse
          ? `- Mọi công thức, ma trận, định thức, hệ PT viết LaTeX $...$/$$...$$ (VD: $${bs}frac{a}{b}$, $${bs}begin{pmatrix}1 & 0 ${bs}${bs} 0 & 1${bs}end{pmatrix}$).`
          : `- Công thức toán/tích phân viết LaTeX $...$/$$...$$ (VD: $${bs}frac{a}{b}$); Tin học đặt code/cú pháp ngắn trong backticks.`,
        highCogLine,
        isMatrixCourse
          ? `- Phân loại cao hơn đề giữa kỳ (tăng biến đổi đại số khéo, biện luận tham số, suy luận từ đẳng thức ma trận & ánh xạ/trị riêng) nhưng giải tay gọn trong 1–2 phút: ưu tiên số nguyên nhỏ (-3..3), nhiều 0, 1, -1, ma trận tam giác/đối xứng, det đẹp (±1, ±2, ±3), $P_A(${bs}lambda)=${bs}det(A-${bs}lambda I)$ nghiệm nguyên đẹp; acgumen chính ghi rõ khoảng $(-${bs}pi, ${bs}pi]$. CẤM ma trận 3×3, 4×4 số lớn/lẻ.`
          : '- Nhiễu từ lỗi tính toán/thuật toán (sai dấu, thiếu điều kiện biên, nhầm chỉ số/độ phức tạp, sai biến đổi), giữ cùng định dạng 4 phương án.',
        ...(isMatrixCourse
          ? [
              `- VECTƠ RIÊNG: 4 phương án đôi một KHÔNG tỉ lệ với nhau (CẤM tạo nhiễu là bội $t${bs}vec{v} ${bs}neq ${bs}vec{0}$ của đáp án đúng).`,
              `- 5 kỹ thuật ra đề: (1) Đếm/nhận diện mệnh đề đúng (bẫy ma trận vuông, $${bs}det(A)${bs}neq 0$, $AB=BA$); (2) Tính tay nhanh det, hạng, trace, phần tử $A^{-1}$, tích, nghiệm; (3) Biện luận tham số $m$ (khả nghịch, hạng $r$, nghiệm duy nhất/vô nghiệm/vô số/không tầm thường, chéo hóa — bẫy thiếu điều kiện đủ số chiều không gian riêng); (4) Khái quát cấp $n${bs}times n$, $A^{2026}$, det quy nạp/Vandermonde (bẫy $n-1$ vs $n+1$, dấu $(-1)^n$ vs $(-1)^{n(n-1)/2}$); (5) Suy ngược từ $A^2-3A+2I=O$ tìm $A^{-1}$, $${bs}det(A+I)$, trị riêng (bẫy chia cho ma trận hoặc $A^2=A${bs}Rightarrow A=I,O$).`,
              `- Bẫy 6 chương: Ánh xạ/phép thế (ngược $g${bs}circ f$, nhân trái→phải, sai dấu $${bs}text{sgn}(${bs}sigma)$); Ma trận/det/$A^{-1}$ ($AX=B${bs}Rightarrow X=BA^{-1}$, $(AB)^T=A^TB^T$, quên $k^n$ trong $${bs}det(kA)$, quên chuyển vị $A_{ji}$); Hạng/Hệ PTTT ($r(AB)${bs}le${bs}min${bs}{r(A),r(B)${bs}}$, $${bs}det(A)=0$ tưởng luôn vô nghiệm); GTR/VTR/Chéo hóa (chọn $${bs}vec{0}$ làm VTR, lệch cột $P,D$, nhầm $D=P^{-1}AP$ vs $PAP^{-1}$).`,
              `- Dạng chuẩn đề cương & tư duy nhanh (1–2p): hệ thuần nhất (hệ nghiệm cơ sở, số chiều), hệ thiếu PT (2 PT, 4 ẩn) hỏi tổ hợp tuyến tính $x+2y+3t$; giải $AX=B, XA=B, AXC=I_3$; tìm cặp $(X,Y)$ để $f(x)$ song ánh (bẫy ngoặc tròn/vuông), nghịch ảnh $f^{-1}([a;b))$, phép thế lũy thừa lớn $(${bs}sigma^{2026}(1), ${bs}sigma^{-2027}(2))$ theo chu trình, PT $${bs}sigma${bs}circ${bs}tau^2=${bs}tau^3${bs}circ${bs}sigma$; tìm $m$ để $X=(1;m)^T$ là VTR / $${bs}lambda$ là GTR, cho các GTR tính nhanh $${bs}det(A^2+I_3)$ hoặc $Av=${bs}lambda v$ tính $(A^2-3A+I)v$; chéo hóa $P^{-1}CP=D$ tính $A^n$ ($A^{10}, A^{2026}=PD^nP^{-1}$).`,
              `- Bài toán thực tế (ưu tiên câu "hard" & "short_answer"): (1) Cân bằng phản ứng hóa học ($${bs}ce{...}$) bằng hệ thuần nhất; (2) Phân bổ nguồn lực/sản xuất 2–3 SP ra số nguyên đẹp; (3) Phân bổ vốn đầu tư theo bảng tỷ suất %; (4) Chuỗi Markov 2 trạng thái (ma trận chuyển dịch $P$, GTR/VTR, thị phần sau 1–2 kỳ hoặc cân bằng dài hạn, đáp số ≤ 4 ký tự như \`0,6\`, \`40\`, \`0,75\`); (5) Dãy truy hồi tuyến tính $u_{n+2}=au_{n+1}+bu_n$ bằng chéo hóa ma trận.`,
              '- Nhiễu đặc trưng: bộ đối xứng 2 cặp cho tham số (`m=1, m=-1, m≠1, m≠-1`) hoặc lũy tiến theo bước giải; "explanation" nêu ngắn gọn mẹo tính tay nhanh.',
            ]
          : []),
      ];
    case 'english': {
      const hasCustomParts = englishParts ? aiGetEnglishPartsTotal(englishParts) > 0 : false;
      const isThptEng = aiHasThptEnglishParts(englishParts);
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
      const optSpecDesc =
        hasPet3Opt || hasPet8Opt || hasPetShortAns
          ? '"options" chuẩn từng phần (3 lựa chọn A–C cho PET Part 1 / PET Listening Part 1,2,4; 8 lựa chọn A–H cho PET Part 2 & Part 4; "options": [] + "short_answers" cho PET Part 6 Open Cloze & PET Listening Part 3; 4 lựa chọn A–D cho các phần khác)'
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
          ? aiGetEnglishPartsPromptLines(englishParts)
          : aiGetEnglishFocusLines(englishFocus)),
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
        `ĐẶC THÙ HỌC PHẦN "${courseName}":`,
        '- Giữ đúng hệ khái niệm chuẩn của học phần (CẤM chèn ví dụ Hóa học nếu không phải môn Hóa); chỉ dùng LaTeX khi có công thức; dùng "passage" nếu nhiều câu chung ngữ liệu.',
      ];
  }
}

function aiGetStudyNoteProfileSection(profile, courseName, bs, isStatisticsCourse = false) {
  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ TÓM TẮT MÔN HÓA HỌC / KHTN (BẮT BUỘC):',
        '- Dùng danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ.',
        `- Toàn bộ công thức hóa học, ion, phương trình phản ứng viết bằng mhchem dạng $${bs}ce{...}$ hoặc $$$${bs}ce{...}$$; công thức lượng tử/nhiệt động/tính toán dùng LaTeX $...$ hoặc $$...$$.`,
        '- Bao phủ đúng trọng tâm phân môn: Hóa đại cương / Cấu tạo chất & Lượng tử (de Broglie, 4 số lượng tử $n, l, m_l, m_s$, quy tắc Slater, Lewis/VSEPR/VB/MO, tương tác liên phân tử); Nhiệt động/Động hóa/Hữu cơ (dấu $\\Delta H/\\Delta G/\\Delta S$, hằng số cân bằng, cơ chế).',
        '- Nên có bảng tổng hợp phản ứng, điều kiện, hiện tượng hoặc cấu trúc để dễ so sánh và ôn thi.',
      ];
    case 'math_it':
      if (isStatisticsCourse) {
        return [
          'ĐẶC THÙ TÓM TẮT THỐNG KÊ / THỐNG KÊ XÃ HỘI HỌC (MATH137 — BẮT BUỘC):',
          `- Mọi công thức xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}bar{x}$, $${bs}sigma^2$, $${bs}chi^2$, $${bs}Phi(z)$, $H_0/H_1$, $p$-value).`,
          '- Hệ thống hóa 5 mảng trọng tâm: (1) Xác suất & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$); (2) 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ) & tham số/thống kê mẫu; (3) Khoảng ước lượng; (4) Kiểm định giả thuyết & sai lầm loại I/II ($\\alpha, \\beta$); (5) Tương quan & Hồi quy.',
          '- Kèm bảng đối chiếu công thức ước lượng, tiêu chuẩn kiểm định và cách đọc giá trị tới hạn ($z, t, \\chi^2$).',
        ];
      }
      return [
        'ĐẶC THÙ TÓM TẮT TOÁN HỌC / TIN HỌC (BẮT BUỘC):',
        `- Mọi công thức, định lý, ma trận, tích phân, giới hạn viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}frac{a}{b}$, $${bs}det(A)$); đoạn mã/cú pháp Tin học đặt trong backticks.`,
        '- Hệ thống hóa định nghĩa, điều kiện áp dụng, các bước biến đổi/thuật toán, độ phức tạp (nếu là Tin học) và bảng đối chiếu các dạng bài.',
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
        `ĐẶC THÙ TÓM TẮT HỌC PHẦN "${courseName}":`,
        '- Hệ thống hóa kiến thức chuẩn xác theo đúng chuyên ngành của học phần; tuyệt đối KHÔNG tự ý chèn ví dụ Hóa học nếu học phần không thuộc Hóa học.',
        '- Chỉ dùng LaTeX $...$ / $$...$$ khi thực sự có công thức toán/kỹ thuật.',
      ];
  }
}

function aiSanitizeKey(raw) {
  return String(raw || '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();
}

function aiShuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function aiIsValidKeyFormat(key) {
  return key.length >= 20 && !/\s/.test(key);
}

function aiGetGenerateContentUrls(apiKey, model) {
  const encodedKey = encodeURIComponent(apiKey);
  const aiStudioUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodedKey}`;
  const vertexExpressUrl = `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${model}:generateContent?key=${encodedKey}`;
  return apiKey.startsWith('AQ.')
    ? [vertexExpressUrl, aiStudioUrl]
    : [aiStudioUrl, vertexExpressUrl];
}

function aiBuildServerKeyPool(env) {
  const combined = [env.GEMINI_API_KEYS || '', env.GEMINI_API_KEY || '']
    .filter(Boolean)
    .join('\n');

  const unique = new Set();
  for (const part of combined.split(/[\r\n,]+/)) {
    const clean = aiSanitizeKey(part);
    if (clean && aiIsValidKeyFormat(clean)) {
      unique.add(clean);
    }
  }
  return Array.from(unique);
}

export async function handleCfGenerateQuiz(request, env, userId = '') {
  if (request.method.toUpperCase() !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const rlKey = userId || request.headers.get('cf-connecting-ip') || 'anon';
  const rl = await checkKvRateLimit(env, {
    scope: 'ai_generate_quiz',
    key: rlKey,
    limit: 12,
    windowSeconds: 600,
    message: 'Bạn đã tạo đề bằng AI quá 12 lần trong 10 phút. Vui lòng nghỉ tay vài phút trước khi tạo tiếp.',
  });
  if (!rl.allowed) return rateLimitResponse(rl);

  const requestStartedAt = Date.now();

  try {
    const rawHeaderKey = request.headers.get('x-gemini-api-key') || '';
    const personalKey = aiSanitizeKey(rawHeaderKey);

    let keysToTry = [];
    let usingServerPool = false;

    if (personalKey) {
      if (!aiIsValidKeyFormat(personalKey)) {
        return jsonResponse(
          {
            error:
              'Gemini API Key cá nhân không hợp lệ (cần ít nhất 20 ký tự và không chứa khoảng trắng). Hãy kiểm tra lại trong Cài đặt.',
          },
          400,
        );
      }
      keysToTry = [personalKey];
    } else {
      const serverPool = aiBuildServerKeyPool(env);
      if (serverPool.length === 0) {
        return jsonResponse(
          {
            error:
              'Chưa cấu hình GEMINI_API_KEYS / GEMINI_API_KEY hợp lệ trên Worker. Hãy nhập Gemini API Key cá nhân trong Cài đặt hoặc dùng tab Copy Prompt.',
          },
          400,
        );
      }
      usingServerPool = true;
      keysToTry = aiShuffleArray(serverPool).slice(0, AI_MAX_POOL_KEYS_PER_REQUEST);
    }

    const body = await readJsonBodySafe(request);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    const task = body.task === 'study_note' ? 'study_note' : 'quiz';
    const courseName = String(body.courseName || 'Học phần đại học').trim() || 'Học phần đại học';
    const courseCode = body.courseCode ? String(body.courseCode) : '';
    const courseCategory = body.courseCategory ? String(body.courseCategory) : '';
    const courseSchool = body.courseSchool ? String(body.courseSchool).trim() : '';
    const isThptCourse =
      courseSchool === 'Ôn thi THPT Quốc gia' || /^THPT-/i.test(courseCode.trim());
    const topic = String(body.topic || '');
    const textContent = String(body.textContent || '');
    const sanitizedParts = aiSanitizeEnglishParts(body.englishParts);
    const partsTotal = aiGetEnglishPartsTotal(sanitizedParts);
    const count = Math.min(100, Math.max(3, Number(body.questionCount || 10)));
    const rawFormat = String(body.quizFormat || 'mcq_only');
    const quizFormat =
      rawFormat === 'true_false_only' ||
      rawFormat === 'short_answer_only' ||
      rawFormat === 'mixed_gdpt_2025'
        ? rawFormat
        : 'mcq_only';
    const parsedReqMcq = Math.round(Number(body.mcqCount ?? 12));
    const parsedReqTf = Math.round(Number(body.trueFalseCount ?? 2));
    const parsedReqShort = Math.round(Number(body.shortAnswerCount ?? 0));
    const parsedReqMulti = Math.round(Number(body.multiSelectCount ?? 0));
    const parsedReqDropdown = Math.round(Number(body.dropdownMatchCount ?? 0));
    const reqMcqCount = Math.min(80, Math.max(0, Number.isFinite(parsedReqMcq) ? parsedReqMcq : 12));
    const reqTfCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqTf) ? parsedReqTf : 2));
    const reqShortCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqShort) ? parsedReqShort : 0));
    const reqMultiCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqMulti) ? parsedReqMulti : 0));
    const reqDropdownCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqDropdown) ? parsedReqDropdown : 0));
    const rawTfSubItemCount = body.tfSubItemCount;
    const difficulty = String(body.difficulty || 'mixed');
    const rawPurpose = String(body.purpose || 'exam');
    const purpose = rawPurpose === 'learn_new' ? 'learn_new' : 'exam';
    const language = body.language === 'en' ? 'en' : 'vi';
    const batchInstruction = body.batchInstruction ? String(body.batchInstruction).trim() : '';
    const rawFocus = String(body.englishFocus || 'mixed_pet');
    const englishFocus =
      rawFocus === 'pet_part1' ||
      rawFocus === 'pet_part3' ||
      rawFocus === 'pet_part5' ||
      rawFocus === 'vocab_grammar'
        ? rawFocus
        : 'mixed_pet';

    const binaryFiles = [];
    if (Array.isArray(body.files)) {
      for (const f of body.files) {
        if (f && f.base64 && f.mimeType) {
          binaryFiles.push({
            name: f.name ? String(f.name) : undefined,
            mimeType: String(f.mimeType),
            base64: String(f.base64),
          });
        }
      }
    } else if (body.fileBase64 && body.fileMimeType) {
      binaryFiles.push({
        mimeType: String(body.fileMimeType),
        base64: String(body.fileBase64),
      });
    }

    const hasSource = Boolean(textContent.trim()) || binaryFiles.length > 0;
    const bs = String.fromCharCode(92);
    const profile = aiDetectPromptProfile(courseName, topic, {
      courseCode,
      courseCategory,
      textContent,
    });
    const isMatrixCourse = aiIsMatrixCourseContext({ courseName, courseCode, topic });
    const isStatisticsCourse = aiIsStatisticsCourseContext({ courseName, courseCode, topic });
    const isEducationPsych = aiIsEducationPsychCourseContext({ courseName, courseCode, topic });
    const isPhilosophyCourse = aiIsPhilosophyCourseContext({ courseName, courseCode, topic });

    const parsedTfSub = Number(rawTfSubItemCount);
    const fixedTfSubCount = !isEducationPsych
      ? 4
      : Number.isFinite(parsedTfSub) && parsedTfSub >= 4 && parsedTfSub <= 10
        ? Math.round(parsedTfSub)
        : rawTfSubItemCount === 'auto_4_10'
          ? null
          : 4;
    const tfSubRangeText = fixedTfSubCount
      ? `${fixedTfSubCount} ý (a${fixedTfSubCount > 1 ? `–${AI_TF_SUB_LABELS[fixedTfSubCount - 1]}` : ''})`
      : '4–10 ý (a–j)';

    const resolvedFormat =
      profile === 'english' || quizFormat === 'mcq_only'
        ? {
            format: 'mcq_only',
            mcqCount: profile === 'english' && partsTotal > 0 ? Math.min(90, partsTotal) : count,
            trueFalseCount: 0,
            shortAnswerCount: 0,
            multiSelectCount: 0,
            dropdownMatchCount: 0,
            totalCount: profile === 'english' && partsTotal > 0 ? Math.min(90, partsTotal) : count,
          }
        : quizFormat === 'true_false_only'
          ? {
              format: 'true_false_only',
              mcqCount: 0,
              trueFalseCount: Math.min(25, Math.max(1, Number(body.trueFalseCount || count))),
              shortAnswerCount: 0,
              multiSelectCount: 0,
              dropdownMatchCount: 0,
              totalCount: Math.min(25, Math.max(1, Number(body.trueFalseCount || count))),
            }
          : quizFormat === 'short_answer_only'
            ? {
                format: 'short_answer_only',
                mcqCount: 0,
                trueFalseCount: 0,
                shortAnswerCount: Math.min(25, Math.max(1, Number(body.shortAnswerCount || count))),
                multiSelectCount: 0,
                dropdownMatchCount: 0,
                totalCount: Math.min(25, Math.max(1, Number(body.shortAnswerCount || count))),
              }
            : reqMcqCount + reqTfCount + reqShortCount + reqMultiCount + reqDropdownCount <= 0
              ? {
                  format: 'mixed_gdpt_2025',
                  mcqCount: 12,
                  trueFalseCount: 2,
                  shortAnswerCount: 0,
                  multiSelectCount: 0,
                  dropdownMatchCount: 0,
                  totalCount: 14,
                }
              : {
                  format: 'mixed_gdpt_2025',
                  mcqCount: reqMcqCount,
                  trueFalseCount: reqTfCount,
                  shortAnswerCount: reqShortCount,
                  multiSelectCount: reqMultiCount,
                  dropdownMatchCount: reqDropdownCount,
                  totalCount:
                    reqMcqCount + reqTfCount + reqShortCount + reqMultiCount + reqDropdownCount,
                };

    const effectiveCount = resolvedFormat.totalCount;
    const difficultyDist = aiResolveDifficultyDistribution(
      difficulty,
      effectiveCount,
      body.customDifficultyRatios,
    );
    const hasHardQuestions = difficultyDist.hardCount > 0;
    const englishBreakdown =
      profile === 'english' && partsTotal > 0 ? aiBuildEnglishPartsSummary(sanitizedParts) : '';

    const trueFalseRules = !isEducationPsych
      ? [
          'QUY TẮC RA CÂU HỎI TRẮC NGHIỆM ĐÚNG / SAI 4 Ý (a, b, c, d — CHUẨN GDPT 2025, BẮT BUỘC):',
          '- Gán "question_type": "true_false" và "correct_index": 0.',
          '- Trường "content" nêu MỘT ngữ cảnh, giả thiết, số liệu hoặc tình huống chung thống nhất (có thể đặt đoạn văn/bảng dữ kiện dài trong "passage") để cả 4 ý bám cùng một mạch kiến thức.',
          '- Trường "options" chứa ĐÚNG 4 mệnh đề khẳng định độc lập tương ứng với 4 ý a, b, c, d (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ", "b) ", "c) ", "d) " hay "A. " ở đầu chuỗi trong "options").',
          '- Sắp xếp 4 ý tăng dần mức độ tư duy: ý 1 (a) Nhận biết -> ý 2 (b) Thông hiểu -> ý 3 (c) Vận dụng -> ý 4 (d) ' +
            (hasHardQuestions ? 'Vận dụng cao.' : 'Vận dụng vừa / Tổng hợp.'),
          '- Mỗi ý là một phát biểu đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập về mặt logic (KHÔNG phụ thuộc kiểu suy ra đáp án từ ý khác, KHÔNG phủ định chéo làm lộ đáp án).',
          '- Trường "tf_answers" là mảng đúng 4 giá trị boolean [true/false, true/false, true/false, true/false] khớp thứ tự với 4 ý trong "options"; phân bố cân bằng ngẫu nhiên Đúng/Sai.',
          '- Trong "explanation", giải thích rõ từng ý theo 4 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", "c) ...", "d) ...".',
        ]
      : [
          `QUY TẮC RA CÂU HỎI ĐÚNG / SAI (${tfSubRangeText} — CHUẨN TÂM LÍ HỌC GIÁO DỤC HNUE, BẮT BUỘC):`,
          '- Gán "question_type": "true_false" và "correct_index": 0.',
          '- Trường "content" nêu MỘT bối cảnh chung thống nhất: có thể là câu dẫn lý thuyết ngắn gọn về một khái niệm/quy luật trọng tâm HOẶC một tình huống sư phạm/hiện tượng tâm lí học đường (nếu tình huống dài, đặt ngữ liệu trong "passage") để các mệnh đề cùng khai thác.',
          '- KẾT HỢP HAI DẠNG BỐI CẢNH ĐÚNG/SAI (KHÔNG RA 100% TÌNH HUỐNG DÀI): Nếu đề có nhiều câu Đúng/Sai, hãy kết hợp cả (1) dạng tình huống sư phạm thực tế và (2) dạng nhận định lý thuyết cốt lõi (câu dẫn ngắn gọn như "Sự phát triển tâm lí của cá nhân là:" kèm các mệnh đề bẫy tinh tế ở cặp từ khóa bản chất như lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể, bên ngoài–bên trong).',
          fixedTfSubCount
            ? `- Trường "options" chứa ĐÚNG K = ${fixedTfSubCount} mệnh đề khẳng định độc lập tương ứng với các ý a–${AI_TF_SUB_LABELS[fixedTfSubCount - 1]} (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ".."j) " hay "A. " ở đầu chuỗi trong "options").`
            : '- Trường "options" chứa K mệnh đề khẳng định độc lập (4 <= K <= 10, ứng với các ý a..j; TUYỆT ĐỐI KHÔNG viết tiền tố "a) ".."j) " hay "A. " ở đầu chuỗi trong "options").',
          ...(fixedTfSubCount
            ? []
            : [
                '- PHÂN BỔ ĐA DẠNG SỐ LƯỢNG Ý K (4–10) GIỮA CÁC CÂU (BẮT BUỘC): Nếu đề có nhiều câu Đúng/Sai, KHÔNG ra toàn bộ các câu đều 4 ý giống nhau — hãy phân bổ đa dạng theo độ phong phú của từng tình huống/chủ đề (ví dụ xen kẽ câu 4–5 ý, câu 6–7 ý, câu 8–10 ý).',
              ]),
          '- Các ý đi từ Nhận biết -> Thông hiểu -> Vận dụng -> Xử lí tình huống/phân tích bản chất; mỗi ý đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập logic, KHÔNG phủ định chéo làm lộ đáp án (hệ thống chấm điểm tuyến tính đều theo số ý đúng).',
          fixedTfSubCount
            ? `- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K = ${fixedTfSubCount} khớp thứ tự 1-1 với từng ý trong "options"; phân bố cân bằng tự nhiên Đúng/Sai.`
            : '- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K (chính xác bằng số phần tử trong "options", trong khoảng 4 đến 10 phần tử), khớp thứ tự 1-1; phân bố cân bằng tự nhiên Đúng/Sai.',
          fixedTfSubCount
            ? `- Trong "explanation", giải thích rõ từng ý theo đúng ${fixedTfSubCount} dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết ý "${AI_TF_SUB_LABELS[fixedTfSubCount - 1]}) ...".`
            : '- Trong "explanation", giải thích rõ TỪNG Ý theo đúng số lượng K của câu (mỗi ý 1 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết K ý trong phạm vi a..j).',
        ];

    const shortAnswerRules = [
      'QUY TẮC TRẢ LỜI NGẮN ("question_type": "short_answer" — CHUẨN GDPT 2025–2026):',
      '- Gán "options": [], "correct_index": 0, "short_answers": ["<đáp số duy nhất>"].',
      '- Đáp số BẮT BUỘC là SỐ NGUYÊN hoặc SỐ THẬP PHÂN HỮU HẠN ≤ 4 KÝ TỰ (tính cả "-" và ","; dùng dấu ","; CẤM phân số a/b, căn thức, π/e, chữ, đơn vị). Nếu đáp số gốc lẻ/mũ lớn, đề bài phải ghi sẵn hằng số, quy đổi hoặc dạng $a \\times 10^{-n}$ (hỏi $a$) và quy cách làm tròn.',
      resolvedFormat.shortAnswerCount > 1
        ? '- Tối đa 1–2 câu đếm mệnh đề đúng (4–6 ý, đáp số nguyên); phần lớn ưu tiên bài toán định lượng.'
        : '- Dùng bài toán tính toán hoặc đếm mệnh đề đúng (đáp số nguyên).',
      '- Giải nháp xong 100% ngoài đầu trước khi ghi JSON; chỉ trình bày các bước giải cuối cùng gọn sạch trong "explanation" và khóa "short_answers" khớp 100% với kết luận cuối của "explanation" (chỉ làm tròn ở bước cuối).',
      ...(isMatrixCourse
        ? [
            '- MÔN MA TRẬN: đáp số chỉ là số nguyên/thập phân gọn (như -3, 0,5, -1,5, 12) từ định thức, trace, hạng $r(A)$, phần tử $a_{ij}$ của $A^{-1}$, tham số $m$ hoặc tổng nghiệm/trị riêng (CẤM bắt điền cả ma trận/vectơ); được nhân hệ số khử mẫu (VD hỏi $4b_{23}$, $b_{11}+2b_{22}-b_{12}$, $3(m_0+a+c+e)$) hoặc cho sẵn ma trận mở rộng Gauss-Jordan đã biến đổi một nửa $(X \\mid I_3) \\to (\\dots)$ rồi hỏi phần tử nghịch đảo/biện luận.',
          ]
        : []),
    ];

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

    const coreRules =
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
                  hasHardQuestions || purpose !== 'learn_new'
                    ? [
                        '- BẪY ĐÚNG GIÁO TRÌNH NHƯNG LẠC TRỌNG TÂM ("True-but-Irrelevant Trap", ưu tiên câu medium/hard môn KHXH/Triết học/Tâm lí–GD, nhất là dạng "Luận điểm nào KHÔNG phản ánh đúng [vai trò / nguyên tắc / ý nghĩa X]?"): Cả 4 phương án A, B, C, D đều phải là mệnh đề ĐÚNG về học thuật/giáo trình (KHÔNG bịa sai thô thiển, KHÔNG dùng từ cực đoan lộ mẹo), văn phong & độ dài tương đương; 3 phương án gắn trực tiếp với X, còn 1 đáp án đúng là nhận định ĐÚNG ở mục khác (định nghĩa/đặc điểm chung/phân loại/vai trò của yếu tố liên quan khác). Trong "explanation" chỉ rõ 3 phương án kia gắn trực tiếp với X, còn đáp án chọn tuy đúng về kiến thức chung nhưng không phản ánh X.',
                        '- Câu nhiều nhận định (4–6 ý (1)–(k), đặc biệt môn KHXH): rải đều 4/5/6 ý; chọn Đúng/Sai từng ý hoàn toàn ngẫu nhiên trải rộng [1..k] (KHÔNG để ý (1) mặc định luôn Đúng); hỏi luân phiên 2 chiều ("Những nhận định nào ĐÚNG / Số nhận định ĐÚNG" và "KHÔNG ĐÚNG (SAI) / Số nhận định SAI", viết hoa từ phủ định).',
                        '  • Dạng chọn tổ hợp: chốt tổ hợp đúng TRƯỚC (1–5 ý, CẤM cả 4 phương án cùng 3 ý kiểu C(4,3)); tạo 3 phương án nhiễu lệch 1–2 ý bẫy, đa dạng độ dài và tần suất từng chỉ số để chống đếm tần suất đoán mò; không lặp cấu trúc tổ hợp trong đề.',
                        '  • Dạng đếm số lượng ("Có bao nhiêu nhận định ĐÚNG/SAI?"): dùng 4–6 ý với đáp số trải đều [1..6] (không dồn vào 2–3, không lặp cùng 1 con số giữa các câu đếm trong đề), giữ ≤ 10–15% MCQ và luôn đánh giá từng ý "(1) Đúng/Sai..." trong "explanation" trước khi chốt "correct_index".',
                      ].join('\n')
                    : '',
                  '- Câu nhiều phát biểu/công thức dùng \\n\\n tách câu dẫn, \\n từng ý; tránh lặp cùng "correct_index" liên tiếp.',
                  ...(isEducationPsych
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
                    : []),
                ].filter(Boolean)
              : []),
            ...(resolvedFormat.trueFalseCount > 0
              ? [
                  ...trueFalseRules,
                  ...(isEducationPsych &&
                  resolvedFormat.format === 'mixed_gdpt_2025' &&
                  resolvedFormat.mcqCount >= 60 &&
                  fixedTfSubCount === 4
                    ? [
                        `- THANG ĐIỂM TLGD: ${resolvedFormat.trueFalseCount} câu Đ/S 4 ý chấm tuyến tính đều (64 ABCD + 4 Đ/S 4 ý = mỗi ý Đ/S và mỗi câu ABCD đều 0,125đ).`,
                      ]
                    : []),
                ]
              : []),
            ...(resolvedFormat.shortAnswerCount > 0 ? shortAnswerRules : []),
            ...(resolvedFormat.multiSelectCount > 0
              ? [
                  `- QUY TẮC CÂU CHỌN NHIỀU ĐÁP ÁN ĐÚNG ("question_type": "multi_select", ${resolvedFormat.multiSelectCount} câu): Mỗi câu có 4–6 phương án trong "options" và mảng "correct_indices" (gồm 2–4 chỉ số đúng từ 0). Các phương án cùng loại/cấp độ, tránh trùng lặp ý; viết "explanation" trước khi chốt "correct_indices".`,
                ]
              : []),
            ...(resolvedFormat.dropdownMatchCount > 0
              ? [
                  `- QUY TẮC CÂU GHÉP DROPDOWN ("question_type": "dropdown_match", ${resolvedFormat.dropdownMatchCount} câu): Đặt "options": [] và dùng mảng "match_items" gồm 2–5 mục { "label": "...", "choices": ["...", "..."], "answer": "..." } ("answer" khớp chính xác 1 phần tử trong "choices"). QUAN TRỌNG: tất cả các mục trong cùng 1 câu "dropdown_match" BẮT BUỘC dùng CHUNG MỘT ngân hàng "choices" giống hệt nhau (4–6 lựa chọn hợp lý, gồm đủ đáp án đúng và phương án nhiễu). ĐƯỢC PHÉP và KHUYẾN KHÍCH viết công thức Toán ($...$) và Hóa học ($\\ce{...}$, VD: $\\ce{^{35}_{17}Cl^-}$, $e/m_e$, $a_{11}$) chuẩn LaTeX ngay trong "label", "choices" và "answer" (không viết ký tự thô kiểu 35_17Cl- hay e_0). Phù hợp cho cân bằng hệ số phương trình (a =, b =), phần tử ma trận, hoặc điền khái niệm/công thức.`,
                ]
              : []),
          ];

    const mixedPartDescriptions = [];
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
        `Phần II gồm ${resolvedFormat.trueFalseCount} câu Đúng/Sai ${tfSubRangeText} ("question_type": "true_false")`,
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

    const isThptEnglish =
      profile === 'english' && (isThptCourse || aiHasThptEnglishParts(sanitizedParts));
    const thptGdpt2018Rules = isThptCourse
      ? [
          'CHUẨN GDPT 2018 (THI TỐT NGHIỆP THPT 2025–2026 — BỘ GD&ĐT):',
          '- TĂNG CƯỜNG NGỮ CẢNH THỰC TẾ: ưu tiên câu hỏi gắn với số liệu thực nghiệm, bảng biểu, đồ thị, đoạn thông tin khoa học/báo chí hoặc tình huống đời sống, sản xuất, kinh tế – xã hội (hạn chế tối đa hỏi thuộc lòng định nghĩa rời rạc).',
          '- PHÂN HÓA VẬN DỤNG / VẬN DỤNG CAO CHUẨN ĐỀ MINH HỌA: Phần II Đúng/Sai 4 ý (a–d) tăng dần từ Nhận biết → Thông hiểu → Vận dụng → Vận dụng cao cùng khai thác một bối cảnh/dữ kiện thống nhất; Phần III Trả lời ngắn ưu tiên bài toán định lượng có bối cảnh thực tế cho đáp số nguyên hoặc thập phân gọn ≤ 4 ký tự.',
          '- Bám sát chuẩn kiến thức – kĩ năng Chương trình GDPT 2018 bậc THPT (trọng tâm lớp 11–12).',
          ...(courseCode.trim().toUpperCase() === 'THPT-SINH' || /sinh\s*h[oọ]c/i.test(courseName)
            ? [
                '- TRỌNG TÂM SINH HỌC THPT: tập trung Di truyền học phân tử & biến dị, Quy luật di truyền, Di truyền quần thể & người, Tiến hóa, Sinh thái học theo CT GDPT 2018 (chỉ dùng kí hiệu/phương trình sinh hóa khi thật sự cần).',
              ]
            : []),
        ]
      : [];

    const instruction =
      task === 'study_note'
        ? [
            isThptCourse
              ? `Bạn là giáo viên THPT giàu kinh nghiệm luyện thi Tốt nghiệp THPT Quốc gia theo Chương trình GDPT 2018 (Bộ GD&ĐT), chuyên sâu về môn: ${courseName}.`
              : `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseName}.`,
            'Hãy biên soạn bản TÓM TẮT LÝ THUYẾT & CÔNG THỨC TRỌNG TÂM cô đọng, chuẩn sư phạm, tối ưu để ôn thi trắc nghiệm nhanh và chính xác.',
            ...aiBuildTopicDirectiveSection(topic, 'study_note'),
            hasSource
              ? 'BÁM SÁT TÀI LIỆU (BẮT BUỘC): Tổng hợp trung thực và đầy đủ từ tệp đính kèm/nội dung được cung cấp; ưu tiên kiến thức cốt lõi, định nghĩa, định lý, công thức, phản ứng, bảng số liệu bài tập và lập luận trong tài liệu (tránh sa đà trích dẫn cỡ mẫu khảo sát minh họa vụn vặt).'
              : '',
            ...aiGetStudyNoteProfileSection(profile, courseName, bs, isStatisticsCourse),
            ...aiBuildStudyNoteLanguageSection(language, profile, bs),
            'MINH HỌA TRỰC QUAN BẰNG CODE (KHUYẾN KHÍCH KHI CẦN):',
            profile === 'chemistry'
              ? '- Cấu trúc phân tử Hóa học hữu cơ 2D: có thể nhúng block ```smiles (chỉ chứa duy nhất 1 chuỗi SMILES chuẩn, VD: CC(=O)O hoặc c1ccccc1) để hệ thống tự vẽ công thức cấu tạo 2D.'
              : '',
            '- Sơ đồ tư duy (mindmap), Lưu đồ quy trình (flowchart TD/LR), Dòng thời gian (timeline) cho Triết học, Tâm lí học, Giáo dục học, Pháp luật, Tin học: ưu tiên dùng block ```mermaid (BẮT BUỘC bọc nhãn tiếng Việt có dấu/ngoặc trong dấu ngoặc kép, VD: A["Nhãn tiếng Việt"]).',
            '- Biểu đồ số liệu (Thống kê, Hóa lý) & Đồ thị hàm số (Toán học): dùng block ```chart chứa JSON chuẩn (type: "bar" | "line" | "pie" với labels/series; hoặc type: "function" với xDomain/yDomain/functions: [{ expr, label }]).',
            '- Hình học phẳng, mạch điện, sơ đồ thí nghiệm, giản đồ năng lượng: có thể nhúng block ```svg gọn nhẹ có viewBox="0 0 360 220" (hoặc tỉ lệ cân đối), dùng stroke="currentColor" và fill="currentColor" (kèm màu nhấn rõ như #ef4444, #3b82f6, #10b981) để hiển thị sắc nét trên cả Light lẫn Dark/GUTS mode (tuyệt đối không dùng <script> hay link ngoài).',
            'YÊU CẦU CẤU TRÚC & ĐỊNH DẠNG (BẮT BUỘC):',
            '- "title": Tiêu đề ngắn gọn, rõ chủ đề/chương của học phần.',
            '- "summary": 1–2 câu tóm tắt phạm vi kiến thức cốt lõi (hỗ trợ $...$ nếu cần).',
            `- "content": Văn bản Markdown chuẩn gồm các tiêu đề ## (## 1. ..., ## 2. ...), gạch đầu dòng ngắn gọn, bảng Markdown so sánh khi phù hợp, công thức rõ ràng, và cuối bài BẮT BUỘC có mục ${language === 'en' ? '## Key Exam Focus & Common Pitfalls' : '## Điểm trọng tâm dễ ra thi'} liệt kê các bẫy/lưu ý dễ nhầm khi làm bài.`,
            '- TUYỆT ĐỐI KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end] vào tiêu đề, mô tả hay nội dung.',
          ]
            .filter(Boolean)
            .join('\n')
        : [
            isThptCourse
              ? `Bạn là giáo viên THPT giàu kinh nghiệm luyện thi Tốt nghiệp THPT Quốc gia theo Chương trình GDPT 2018 (Bộ GD&ĐT), chuyên sâu về môn: ${courseName}.`
              : `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseName}.`,
            profile === 'english'
              ? englishBreakdown
                ? `Hãy biên soạn đúng ${effectiveCount} câu hỏi ${
                    hasPetMixedOptionShapes
                      ? '(theo đúng quy cách từng phần: 3 lựa chọn A–C / 8 lựa chọn A–H / điền từ short_answer / 4 lựa chọn A–D'
                      : 'trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng'
                  } ${
                    isThptEnglish
                      ? 'theo Đề Minh Họa Tốt nghiệp THPT Quốc gia 2025–2026 của Bộ GD&ĐT'
                      : 'theo form Cambridge B1 Preliminary PET / chứng chỉ Tiếng Anh'
                  }) gồm: ${englishBreakdown}.`
                : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng) ${
                    isThptEnglish
                      ? 'theo Đề Minh Họa Tốt nghiệp THPT Quốc gia 2025–2026 (Bộ GD&ĐT)'
                      : 'theo form Cambridge B1 Preliminary (PET)'
                  }.`
              : resolvedFormat.format === 'true_false_only'
                ? `Hãy biên soạn đúng ${resolvedFormat.trueFalseCount} câu hỏi TRẮC NGHIỆM ĐÚNG / SAI (${
                    isEducationPsych
                      ? `chuẩn TLGD HNUE, mỗi câu gồm 1 tình huống/ngữ cảnh và ${tfSubRangeText}`
                      : 'chuẩn GDPT 2025, mỗi câu gồm 1 câu dẫn ngữ cảnh và 4 ý độc lập a, b, c, d'
                  }) bằng tiếng Việt học thuật chuẩn xác.`
                : resolvedFormat.format === 'short_answer_only'
                  ? `Hãy biên soạn đúng ${resolvedFormat.shortAnswerCount} câu hỏi TRẮC NGHIỆM TRẢ LỜI NGẮN ("question_type": "short_answer" — chuẩn GDPT 2025–2026, đáp số là số nguyên hoặc số thập phân tối đa 4 ký tự, không phân số hay đơn vị) bằng tiếng Việt học thuật chuẩn xác.`
                  : resolvedFormat.format === 'mixed_gdpt_2025'
                    ? `Hãy biên soạn đề thi kết hợp gồm ĐÚNG ${effectiveCount} CÂU theo đúng thứ tự bắt buộc: ${mixedPartDescriptions.join(', ')}.`
                    : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng, "question_type": "mcq") bằng tiếng Việt học thuật chuẩn xác.`,
            ...aiBuildTopicDirectiveSection(topic, 'quiz'),
            batchInstruction ? `PHẠM VI LƯỢT SINH ĐỀ NÀY: ${batchInstruction}` : '',
            aiBuildDifficultyPromptLine(difficulty, effectiveCount, body.customDifficultyRatios),
            ...aiBuildPurposePromptSection(purpose, profile),
            ...aiBuildLanguagePromptSection(language, profile, bs),
            hasSource
              ? 'BÁM SÁT TÀI LIỆU: Tôn trọng phạm vi tài liệu/đề cương đính kèm, KHÔNG tự ý ra thêm mục đã tinh giản; không hỏi cỡ mẫu khảo sát vụn vặt; CẤM cụm tự quy chiếu ("theo tài liệu/bảng trên").'
              : isThptCourse
                ? `NGUỒN KIẾN THỨC: Biên soạn chuẩn xác theo Chương trình GDPT 2018 & Đề minh họa Bộ GD&ĐT cho môn ${courseName}.`
                : 'NGUỒN KIẾN THỨC: Biên soạn chuẩn xác theo giáo trình đại học của học phần và chủ đề trên.',
            ...(hasSource
              ? aiBuildSourceVisualRules(profile, isMatrixCourse, isStatisticsCourse)
              : []),
            '- KHÔNG chèn thẻ [cite...], [cite_start], [cite_end].',
            ...(hasCalculationFocus
              ? [
                  '- MỌI CÂU TOÁN / TÍNH TOÁN: BẮT BUỘC tự nhẩm, thử số, kiểm tra làm tròn và khóa số liệu đẹp xong 100% TRONG ĐẦU TRƯỚC KHI viết bất kỳ trường JSON nào; đảm bảo đề bài khớp tuyệt đối phép tính trong "explanation" và đáp án cuối.',
                ]
              : []),
            '- CẤM ĐỘC THOẠI / TỰ SỬA ĐỀ / NHÁP THỬ SAI TRONG "explanation": Tuyệt đối KHÔNG viết thử rồi bác bỏ hay tự sửa lại đề trong "explanation" (cấm mọi cụm như "Ồ khoan", "khoan đã", "Wait", "đổi đề", "tốt hơn đổi", "ta đổi", "sửa đề", "đổi dữ kiện", "ta viết lại", "hỏi thẳng", "không, hãy đổi", "để đẹp nhất", "kiểm tra làm tròn", "khớp 100% số", "? Không,", "correct_index"). Chỉ trình bày DUY NHẤT lời giải cuối cùng sạch sẽ, mạch lạc và khớp 100% với đáp án đã chốt.',
            '- CẤM GẮN CHỮ CÁI ĐÁP ÁN TRONG "explanation" (với "mcq" và "multi_select"): TUYỆT ĐỐI CẤM nhắc chữ cái vị trí (A, B, C, D, phương án A/B/C/D, đáp án C/D, câu A/B) trong "explanation", vì hệ thống sẽ đảo ngẫu nhiên thứ tự phương án khi thi. Bắt buộc giải thích trực tiếp bằng nội dung/thuật ngữ cốt lõi của phương án đúng và chỉ rõ vì sao nội dung nhiễu sai (CHỈ giữ ký hiệu a)–d) cho dạng "true_false" và (1)–(k) cho các nhận định cố định nằm trong đề bài "content").',
            ...aiGetProfilePromptSection(
              profile,
              courseName,
              bs,
              englishFocus,
              sanitizedParts,
              isMatrixCourse,
              isStatisticsCourse,
              hasHardQuestions,
              language,
              isPhilosophyCourse,
            ),
            ...thptGdpt2018Rules,
            ...coreRules,
            '- Định dạng "explanation" ở MỌI dạng câu: dùng \\n (KHÔNG xuống dòng vật lý trong chuỗi JSON) tách từng ý/bước rõ ràng — tính toán/short_answer tách `Bước 1: ...\\nBước 2: ...\\n→ Kết quả: ...`; câu nhiều nhận định cố định trong "content" dùng `(1) Đúng vì ...\\n(2) Sai vì ...`; câu "true_false" hoặc "dropdown_match" dùng `a) ...\\nb) ...`; câu "mcq" và "multi_select" TUYỆT ĐỐI KHÔNG nhắc chữ cái A/B/C/D mà giải thích thẳng bằng nội dung cốt lõi của phương án đúng và vì sao các nội dung nhiễu sai.',
            'KIỂM TRA CUỐI TRƯỚC KHI XUẤT JSON: rà lại mọi câu hỏi — (1) "explanation" tuyệt đối sạch, không chứa câu tự nhẩm/đổi đề và kết quả khớp 100% với đáp án ("short_answers"/"correct_index"/"tf_answers"); (2) mọi phương án sai của câu MCQ không có từ tuyệt đối lộ liễu (chỉ, hoàn toàn, duy nhất, luôn luôn, không bao giờ, mọi, tất cả) không thuộc nguyên văn định nghĩa, BẮT BUỘC viết lại phương án sai đó ngay bằng lỗi sai cơ chế/khái niệm tự nhiên.',
          ]
            .filter(Boolean)
            .join('\n');

    const activeResponseSchema =
      task === 'study_note' ? AI_STUDY_NOTE_RESPONSE_SCHEMA : AI_RESPONSE_SCHEMA;

    const fileNote =
      binaryFiles.length > 0
        ? `\nCác tệp đính kèm (${binaryFiles.length} tệp): ${binaryFiles.map((f, i) => f.name || `Tệp ${i + 1}`).join(', ')}`
        : '';

    const parts = [
      {
        text: `${instruction}${fileNote}\n\nTài liệu:\n${textContent.trim() || 'Hãy đọc kỹ toàn bộ nội dung trong các tệp đính kèm.'}`,
      },
    ];

    for (const f of binaryFiles) {
      parts.push({ inline_data: { mime_type: f.mimeType, data: f.base64 } });
    }

    let lastStatus = 502;
    let lastError = 'Không thể kết nối tới Gemini API.';

    for (let keyIdx = 0; keyIdx < keysToTry.length; keyIdx++) {
      const apiKey = keysToTry[keyIdx];
      const hasMoreKeys = keyIdx < keysToTry.length - 1;

      for (const model of AI_GEMINI_MODELS) {
        const elapsed = Date.now() - requestStartedAt;
        const remaining = AI_TOTAL_WALL_BUDGET_MS - elapsed;
        if (remaining < 8_000) {
          return jsonResponse({ error: AI_TIMEOUT_FRIENDLY_ERROR }, 504);
        }

        const timeoutMs = Math.min(AI_PER_MODEL_TIMEOUT_MS, remaining);
        const controller = new AbortController();
        const timerId = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const urls = aiGetGenerateContentUrls(apiKey, model);
          let res = null;
          let errText = '';

          for (let uIdx = 0; uIdx < urls.length; uIdx++) {
            const candidateRes = await fetch(urls[uIdx], {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: {
                  temperature: 0.35,
                  maxOutputTokens: task !== 'study_note' && effectiveCount >= 50 ? 65536 : 16384,
                  responseMimeType: 'application/json',
                  responseSchema: activeResponseSchema,
                },
              }),
            });

            if (candidateRes.ok) {
              res = candidateRes;
              break;
            }

            errText = await candidateRes.text();
            const isEndpointAuthError =
              candidateRes.status === 401 ||
              candidateRes.status === 403 ||
              (candidateRes.status === 400 &&
                (errText.includes('API_KEY_INVALID') || errText.includes('API key not valid')));

            if (isEndpointAuthError && uIdx < urls.length - 1) {
              continue;
            }
            res = candidateRes;
            break;
          }

          if (!res || !res.ok) {
            const status = res?.status ?? 502;
            const isInvalidKey =
              status === 401 ||
              status === 403 ||
              (status === 400 &&
                (errText.includes('API_KEY_INVALID') || errText.includes('API key not valid')));

            if (isInvalidKey) {
              if (!usingServerPool) {
                return jsonResponse(
                  {
                    error:
                      'Gemini API Key cá nhân trong Cài đặt không hợp lệ hoặc không có quyền truy cập. Hãy kiểm tra lại hoặc xóa trống để dùng AI chung.',
                  },
                  400,
                );
              }
              lastStatus = status;
              lastError = `Key #${keyIdx + 1} không hợp lệ/bị từ chối (${status}).`;
              break;
            }

            if (status === 429) {
              lastStatus = 429;
              lastError = `Key #${keyIdx + 1} / ${model} chạm giới hạn tốc độ hoặc quota (429).`;
              if (hasMoreKeys) {
                break;
              }
              continue;
            }

            lastStatus = status;
            lastError = `Model ${model} lỗi (${status}): ${errText.slice(0, 220)}`;
            continue;
          }

          const geminiJson = await res.json();
          const outText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!outText) {
            lastError = `Model ${model} trả về rỗng.`;
            continue;
          }

          try {
            const parsed = JSON.parse(outText);
            return jsonResponse({ ...parsed, model }, 200);
          } catch {
            return new Response(outText, {
              status: 200,
              headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
            });
          }
        } catch (fetchErr) {
          const isAbort =
            fetchErr && typeof fetchErr === 'object' && fetchErr.name === 'AbortError'
              ? true
              : String(fetchErr).includes('AbortError');
          if (isAbort) {
            lastStatus = 504;
            lastError = `Model ${model} quá thời gian phản hồi (${Math.round(timeoutMs / 1000)}s).`;
            if (Date.now() - requestStartedAt >= AI_TOTAL_WALL_BUDGET_MS - 8_000) {
              return jsonResponse({ error: AI_TIMEOUT_FRIENDLY_ERROR }, 504);
            }
            continue;
          }
          lastError = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
        } finally {
          clearTimeout(timerId);
        }
      }
    }

    const friendlyPoolError =
      lastStatus === 504
        ? AI_TIMEOUT_FRIENDLY_ERROR
        : lastStatus === 429
          ? 'Các Gemini API Key dùng chung hiện đang chạm giới hạn lượt gọi (429). Vui lòng thử lại sau ít phút, nhập API Key cá nhân trong Cài đặt hoặc dùng tab Copy Prompt.'
          : `Đã thử ${keysToTry.length} key và fallback (${AI_GEMINI_MODELS.join(' -> ')}) nhưng Gemini đều báo lỗi: ${lastError}`;

    return jsonResponse(
      { error: friendlyPoolError },
      lastStatus === 504 ? 504 : lastStatus === 429 ? 429 : 502,
    );
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Lỗi xử lý AI Worker' },
      500,
    );
  }
}
