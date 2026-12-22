import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-gemini-api-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-2.5-flash"];
const PER_MODEL_TIMEOUT_MS = 50_000;
const TOTAL_WALL_BUDGET_MS = 110_000;
const TIMEOUT_FRIENDLY_ERROR =
  "AI xử lý tài liệu quá lâu. Hãy thử giảm số câu mỗi lần tạo (10–15 câu), chia nhỏ tài liệu, hoặc nhập Gemini API Key cá nhân trong Cài đặt để chạy trực tiếp.";

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question_type: {
            type: "STRING",
            enum: ["mcq", "true_false", "short_answer", "multi_select", "dropdown_match"],
          },
          passage: { type: "STRING" },
          content: { type: "STRING" },
          options: { type: "ARRAY", items: { type: "STRING" } },
          explanation: { type: "STRING" },
          correct_index: { type: "INTEGER" },
          correct_indices: { type: "ARRAY", items: { type: "INTEGER" } },
          tf_answers: { type: "ARRAY", items: { type: "BOOLEAN" } },
          short_answers: { type: "ARRAY", items: { type: "STRING" } },
          match_items: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                label: { type: "STRING" },
                choices: { type: "ARRAY", items: { type: "STRING" } },
                answer: { type: "STRING" },
              },
            },
          },
          difficulty: { type: "STRING", enum: ["easy", "medium", "hard"] },
          needs_image: { type: "BOOLEAN" },
          image_hint: { type: "STRING" },
        },
        required: ["question_type", "content", "explanation", "difficulty"],
      },
    },
  },
  required: ["questions"],
};

const STUDY_NOTE_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    summary: { type: "STRING" },
    content: { type: "STRING" },
  },
  required: ["title", "summary", "content"],
};

type PromptProfile =
  | "chemistry"
  | "math_it"
  | "english"
  | "politics_law"
  | "pedagogy_psych"
  | "general";

const DIFFICULTY_SPECS: Record<
  string,
  { promptLabel: string; ratios: { easy: number; medium: number; hard: number } }
> = {
  mixed: {
    promptLabel: "Ma trận thi chuẩn (30% Dễ • 50% Trung bình • 20% Khó)",
    ratios: { easy: 0.3, medium: 0.5, hard: 0.2 },
  },
  easy: {
    promptLabel: "Nền tảng / Cơ bản (70% Dễ • 30% Trung bình • 0% Khó)",
    ratios: { easy: 0.7, medium: 0.3, hard: 0 },
  },
  medium: {
    promptLabel: "Chuẩn kiểm tra (20% Dễ • 60% Trung bình • 20% Khó)",
    ratios: { easy: 0.2, medium: 0.6, hard: 0.2 },
  },
  hard: {
    promptLabel: "Nâng cao / Phân loại (10% Dễ • 40% Trung bình • 50% Khó)",
    ratios: { easy: 0.1, medium: 0.4, hard: 0.5 },
  },
};

function buildStudyNoteLanguageSection(language: string, profile: PromptProfile, bs: string): string[] {
  if (language !== "en") return [];
  if (profile === "english") {
    return [
      "NGÔN NGỮ BÀI VIẾT — TIẾNG ANH HỌC THUẬT (BẮT BUỘC):",
      "- Toàn bộ \"title\", \"summary\" và \"content\" viết bằng Tiếng Anh học thuật rõ ràng, chuẩn xác (phù hợp sinh viên hệ K / lớp giảng dạy bằng Tiếng Anh).",
    ];
  }
  return [
    "NGÔN NGỮ BÀI VIẾT — TIẾNG ANH HỌC THUẬT (ENGLISH-MEDIUM INSTRUCTION, BẮT BUỘC):",
    "- Viết TOÀN BỘ \"title\", \"summary\" và \"content\" (lý thuyết, định nghĩa, định lý, bảng so sánh, quy trình, công thức và mục cuối `## Key Exam Focus & Common Pitfalls`) bằng Tiếng Anh học thuật chuẩn chuyên ngành (phù hợp sinh viên hệ K tại HNUE).",
    `- Dùng đúng thuật ngữ chuyên môn tiếng Anh (VD: danh pháp IUPAC quốc tế cho Hóa học, thuật ngữ Toán/Thống kê/Triết học/Tâm lí học chuẩn giáo trình tiếng Anh); giữ nguyên Markdown \`##\` và công thức LaTeX/KaTeX ($${bs}ce{...}$, $...$, $$...$$).`,
  ];
}

function buildLanguagePromptSection(language: string, profile: PromptProfile, bs: string): string[] {
  if (language !== "en") return [];
  if (profile === "english") {
    return [
      "NGÔN NGỮ BỘ ĐỀ — TIẾNG ANH HỌC THUẬT (BẮT BUỘC):",
      "- Toàn bộ \"passage\", \"content\", \"options\" và cả \"explanation\" đều viết 100% bằng Tiếng Anh học thuật rõ ràng, súc tích (không trộn tiếng Việt).",
    ];
  }
  return [
    "NGÔN NGỮ BỘ ĐỀ — TIẾNG ANH HỌC THUẬT (ENGLISH-MEDIUM INSTRUCTION, BẮT BUỘC):",
    "- Viết TOÀN BỘ nội dung câu dẫn (\"content\"), các phương án trả lời (\"options\"), đoạn văn/tình huống (\"passage\" nếu có) và các mệnh đề Đúng/Sai bằng Tiếng Anh học thuật chuẩn chuyên ngành của học phần này.",
    "- Dùng đúng thuật ngữ chuyên môn tiếng Anh (VD: danh pháp IUPAC quốc tế cho Hóa học, thuật ngữ Toán học/Thống kê/Triết học/Tâm lí học chuẩn giáo trình tiếng Anh); TUYỆT ĐỐI KHÔNG dịch word-by-word gượng gạo từ tiếng Việt.",
    `- Trường "explanation": viết ngắn gọn, rõ ràng, súc tích bằng Tiếng Anh học thuật (vẫn giữ nguyên cấu trúc JSON, quy tắc chống nhiễu và công thức LaTeX/KaTeX như $${bs}ce{...}$ hoặc $...$).`,
  ];
}

function buildPurposePromptSection(purpose: string): string[] {
  if (purpose === "learn_new") {
    return [
      "CHẾ ĐỘ BỘ ĐỀ — HỌC BÀI MỚI (DẪN DẮT TIẾP THU KIẾN THỨC, BẮT BUỘC TUÂN THỦ):",
      "- Thứ tự câu hỏi: BẮT BUỘC sắp xếp tuyến tính theo đúng tiến trình bài học: Khái niệm / Định nghĩa nền -> Bản chất / Đặc điểm / Cơ chế -> Ví dụ minh họa cụ thể -> So sánh phân biệt ý dễ nhầm.",
      "- Phong cách câu hỏi: Hỏi trực diện vào trọng tâm cốt lõi, giúp người mới đọc tài liệu hiểu bản chất; hạn chế tối đa bẫy chữ nghĩa đánh đố tiểu tiết hay câu đếm số lượng mệnh đề quá lắt léo gây nản.",
      "- Phong cách \"explanation\" (Gia sư giảng bài): Viết rõ ràng, dễ hiểu như đang giảng lại bài mới (nêu khái niệm cốt lõi + giải thích vì sao đáp án đúng, vì sao các ý kia dễ nhầm + mẹo nhớ nhanh nếu có).",
    ];
  }
  return [
    "CHẾ ĐỘ BỘ ĐỀ — KIỂM TRA (ĐỀ THI THỰC CHIẾN, BẮT BUỘC TUÂN THỦ):",
    "- Thứ tự & Neo quota độ khó: Có thể sinh theo khối thứ tự (\"easy\" trước -> \"medium\" -> \"hard\") để giữ chính xác tuyệt đối số lượng câu từng mức độ; hệ thống sẽ tự trộn khi thi, nên các câu BẮT BUỘC phải độc lập hoàn toàn (không gợi ý hay làm lộ đáp án cho nhau).",
    "- Phong cách câu hỏi: Áp dụng đầy đủ kỹ thuật bẫy thi cử (đánh tráo thuật ngữ gần nghĩa, câu đếm số lượng 4–6 nhận định, tình huống vận dụng / biện luận ngược); giới hạn câu phủ định tối đa ~15–20% đề và viết hoa rõ từ phủ định (KHÔNG đúng, CHƯA chính xác).",
    "- Phong cách \"explanation\" (Đáp án chấm thi): Câu lý thuyết giữ gọn 1–2 câu chỉ thẳng căn cứ đúng/sai; câu tính toán định lượng hoặc câu nhiều nhận định (4–6 ý) viết 2–4 câu nêu ngắn gọn công thức trung gian hoặc kết luận đúng–sai từng ý trước khi chốt \"correct_index\".",
  ];
}

function resolveDifficultyDistribution(
  difficulty: string,
  questionCount: number,
  customRatiosRaw?: unknown,
): { promptLabel: string; easyCount: number; mediumCount: number; hardCount: number } {
  const total = Math.max(1, Math.round(questionCount));
  let ratios = DIFFICULTY_SPECS.mixed.ratios;
  let promptLabel = DIFFICULTY_SPECS.mixed.promptLabel;

  if (difficulty === "custom" && customRatiosRaw && typeof customRatiosRaw === "object") {
    const cr = customRatiosRaw as Record<string, unknown>;
    const rawEasy = Math.max(0, Math.round(Number(cr.easy ?? 0)));
    const rawMedium = Math.max(0, Math.round(Number(cr.medium ?? 0)));
    const rawHard = Math.max(0, Math.round(Number(cr.hard ?? 0)));
    const sum = rawEasy + rawMedium + rawHard;
    if (sum > 0) {
      const easyPct = Math.round((rawEasy / sum) * 100);
      const hardPct = Math.min(100 - easyPct, Math.round((rawHard / sum) * 100));
      const mediumPct = Math.max(0, 100 - easyPct - hardPct);
      ratios = { easy: easyPct / 100, medium: mediumPct / 100, hard: hardPct / 100 };
      promptLabel = `Tùy chỉnh (${easyPct}% Dễ • ${mediumPct}% Trung bình • ${hardPct}% Khó)`;
    }
  } else {
    const spec = DIFFICULTY_SPECS[difficulty] ?? DIFFICULTY_SPECS.mixed;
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

function buildDifficultyPromptLine(
  difficulty: string,
  questionCount: number,
  customRatiosRaw?: unknown,
): string {
  const total = Math.max(1, Math.round(questionCount));
  const { promptLabel, easyCount, mediumCount, hardCount } = resolveDifficultyDistribution(
    difficulty,
    total,
    customRatiosRaw,
  );

  return `Mức độ: ${promptLabel}. Phân bố bắt buộc (tổng ${total} câu): ${easyCount} câu "easy", ${mediumCount} câu "medium", ${hardCount} câu "hard" — hãy gán đúng trường "difficulty" ("easy" | "medium" | "hard") tương ứng cho từng câu theo đúng số lượng trên.`;
}

function buildTopicDirectiveSection(topic: string, task: "quiz" | "study_note"): string[] {
  const clean = topic.trim();
  if (!clean) return [];

  if (task === "study_note") {
    return [
      `CHỈ THỊ TRỌNG TÂM CỦA TÁC GIẢ (ƯU TIÊN SỐ 1 — TÔN TRỌNG TUYỆT ĐỐI): "${clean}".`,
      "- Toàn bộ bản tóm tắt phải xoay quanh trực tiếp chủ đề/phạm vi trên (chiếm 90%–99% dung lượng), phản ánh đúng tinh thần và yêu cầu riêng của tác giả thay vì dàn trải chung chung.",
      "- Nếu tác giả chỉ định rõ chỉ tập trung lý thuyết/khái niệm hoặc chỉ tập trung công thức/bài tập/dạng toán, hãy bám sát 99% theo đúng định hướng đó.",
    ];
  }

  return [
    `CHỈ THỊ TRỌNG TÂM CỦA TÁC GIẢ CHO TOÀN BỘ ĐỀ (ƯU TIÊN SỐ 1 — GHI ĐÈ MỌI TỶ LỆ MẶC ĐỊNH NẾU XUNG ĐỘT): "${clean}".`,
    "- Hãy xem dòng chỉ thị trên là kim chỉ nam thể hiện ý đồ riêng của người ra đề và tôn trọng tính chủ thể đặc sắc đó một cách linh hoạt, không rập khuôn cứng nhắc theo khuôn mẫu chung:",
    "  1) Về phạm vi kiến thức/chương/mục: Nếu tác giả nêu rõ chương, phần, hoặc mảng kiến thức cụ thể, tối thiểu 90%–95% số câu hỏi trong đề PHẢI tập trung xoáy sâu vào đúng phạm vi đó (chỉ mượn kiến thức nền ngoài phạm vi khi thật sự cần làm cầu nối logic).",
    "  2) Về thiên hướng Lý thuyết vs. Bài tập/Tính toán: Nếu chỉ thị nhấn mạnh chỉ tập trung lý thuyết/bản chất/khái niệm -> ~99% số câu phải là lý thuyết, phân tích bản chất (không tự ý chèn bài tập tính toán dài dòng; nếu có con số thì chỉ dùng để minh họa khái niệm lý thuyết). Ngược lại, nếu chỉ thị nhấn mạnh chỉ tập trung bài tập/tính toán/áp dụng thực tế -> ~99% số câu phải là bài tập vận dụng, tính toán, xử lý tình huống (rất ít hoặc gần như không có câu hỏi định nghĩa suông).",
    "  3) Về sắc thái/yêu cầu đặc thù khác (ví dụ: bẫy hay nhầm, so sánh đối chiếu, gắn thực tiễn sư phạm/nghề nghiệp...): Bám sát tinh thần đó xuyên suốt toàn đề để tạo ra bộ đề đúng 'chất' mà tác giả mong muốn.",
  ];
}

type EnglishPartKey = "pet_part1" | "pet_part3" | "pet_part5" | "vocab_grammar";
type EnglishPartsSelection = Partial<Record<EnglishPartKey, number>>;

const ENGLISH_PART_LIMITS: Record<EnglishPartKey, number> = {
  pet_part1: 20,
  pet_part3: 20,
  pet_part5: 20,
  vocab_grammar: 30,
};

function sanitizeEnglishParts(raw: unknown): EnglishPartsSelection {
  if (!raw || typeof raw !== "object") return {};
  const input = raw as Record<string, unknown>;
  const cleaned: EnglishPartsSelection = {};
  for (const key of Object.keys(ENGLISH_PART_LIMITS) as EnglishPartKey[]) {
    const val = Number(input[key]);
    if (Number.isFinite(val) && val >= 1) {
      cleaned[key] = Math.min(ENGLISH_PART_LIMITS[key], Math.max(1, Math.round(val)));
    }
  }
  return cleaned;
}

function getEnglishPartsTotal(parts: EnglishPartsSelection): number {
  return (Object.keys(ENGLISH_PART_LIMITS) as EnglishPartKey[]).reduce((sum, key) => {
    const val = Number(parts[key]);
    return Number.isFinite(val) && val > 0 ? sum + Math.round(val) : sum;
  }, 0);
}

function buildEnglishPartsSummary(parts: EnglishPartsSelection): string {
  const segments: string[] = [];
  if (parts.pet_part1) {
    segments.push(`${parts.pet_part1} câu PET Part 1 (Short Texts/Emails)`);
  }
  if (parts.pet_part3) {
    segments.push(
      `${parts.pet_part3} câu PET Part 3 (Reading Comprehension${
        parts.pet_part3 > 6 ? " - 2 bài đọc" : " - 1 bài đọc"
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
  return segments.join(" + ");
}

function getEnglishPartsPromptLines(parts: EnglishPartsSelection): string[] {
  const activeCount = getEnglishPartsTotal(parts);
  const unselectedLabels: string[] = [];
  if (!parts.pet_part1) unselectedLabels.push("PET Part 1");
  if (!parts.pet_part3) unselectedLabels.push("PET Part 3");
  if (!parts.pet_part5) unselectedLabels.push("PET Part 5 Cloze");
  if (!parts.vocab_grammar) unselectedLabels.push("Vocabulary & Grammar đơn lẻ");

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
      "     * Chỉ bám cùng chủ điểm/từ vựng mục tiêu, collocations, phrasal verbs, word formation, thì động từ, câu điều kiện, bị động, mệnh đề quan hệ của bài học; TUYỆT ĐỐI KHÔNG trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; 4 options cùng cấu trúc/từ loại, độ dài tương đương.",
    );
  }
  if (unselectedLabels.length > 0) {
    lines.push(
      `- TUYỆT ĐỐI KHÔNG tạo các dạng không được chọn: ${unselectedLabels.join(", ")}.`,
    );
  }

  return lines;
}

type EnglishFocus =
  | "mixed_pet"
  | "pet_part1"
  | "pet_part3"
  | "pet_part5"
  | "vocab_grammar";

const ENGLISH_PROFILE_REGEX =
  /ti[eế]ng\s*anh|\benglish\b|\bcambridge\b|\bpet\b|\bb1\b|\btoeic\b|\bielts\b/i;

const PEDAGOGY_PROFILE_REGEX =
  /t[aâ]m\s*l[iíý]\s*h[oọ]c|gi[aá]o\s*d[uụ]c\s*h[oọ]c|giao\s*ti[eế]p\s*s[uư]\s*ph[aạ]m|l[yý]\s*lu[aậ]n\s*d[aạ]y\s*h[oọ]c|\bppdh\b|ph[uư][oơ]ng\s*ph[aá]p\s*d[aạ]y\s*h[oọ]c|d[aạ]y\s*h[oọ]c|đ[aá]nh\s*gi[aá]\s*(?:trong\s+)?gi[aá]o\s*d[uụ]c|ch[uư][oơ]ng\s*tr[iì]nh\s*nh[aà]\s*tr[uư][oờ]ng|\bnvsp\b|nghi[eệ]p\s*v[uụ]\s*s[uư]\s*ph[aạ]m|s[uư]\s*ph[aạ]m/i;

const MATH_IT_PROFILE_REGEX =
  /\bto[aá]n\b|\bmath\s*\d*\b|th[oố]ng\s*k[eê]|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|vi\s*t[ií]ch\s*ph[aâ]n|đ[aạ]i\s*s[oố]|gi[aả]i\s*t[ií]ch|h[iì]nh\s*h[oọ]c|x[aá]c\s*su[aấ]t|v[aậ]t\s*l[iíý]|khoa\s*h[oọ]c\s*m[aá]y\s*t[ií]nh|tin\s*h[oọ]c|l[aậ]p\s*tr[iì]nh|c[aấ]u\s*tr[uú]c\s*d[uữ]\s*li[eệ]u|thu[aậ]t\s*to[aá]n|c[oơ]\s*s[oở]\s*d[uữ]\s*li[eệ]u|\b(?:math|calculus|algebra|geometry|statistics|physics|computer\s*science|programming)\b/i;

const MATRIX_COURSE_REGEX =
  /\bmath\s*160\b|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|đ[aạ]i\s*s[oố]\s*tuy[eế]n\s*t[ií]nh|\blinear\s*algebra\b|\bmatrix\b|\bdeterminant\b/i;

const EDUCATION_PSYCH_REGEX =
  /\bpsyc\s*101\b|\bpsy\s*202\b|t[aâ]m\s*l[iíý]\s*h[oọ]c\s*gi[aá]o\s*d[uụ]c/i;

const TF_SUB_LABELS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] as const;

function isEducationPsychCourseContext(params: {
  courseName?: string;
  courseCode?: string;
  topic?: string;
}): boolean {
  const code = params.courseCode?.trim() || "";
  if (/^PSYC\s*101$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ""} ${params.topic || ""}`.trim();
  return EDUCATION_PSYCH_REGEX.test(combined);
}

function isMatrixCourseContext(params: {
  courseName?: string;
  courseCode?: string;
  topic?: string;
}): boolean {
  const code = params.courseCode?.trim() || "";
  if (/^MATH\s*160$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ""} ${params.topic || ""}`.trim();
  return MATRIX_COURSE_REGEX.test(combined);
}

const STATISTICS_COURSE_REGEX =
  /\bmath\s*137\b|th[oố]ng\s*k[eê]|x[aá]c\s*su[aấ]t\s*th[oố]ng\s*k[eê]|\bstatistics\b/i;

function isStatisticsCourseContext(params: {
  courseName?: string;
  courseCode?: string;
  topic?: string;
}): boolean {
  if (isMatrixCourseContext(params)) return false;
  const code = params.courseCode?.trim() || "";
  if (/^MATH\s*137$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ""} ${params.topic || ""}`.trim();
  return STATISTICS_COURSE_REGEX.test(combined);
}

function isPhilosophyCourseContext(params: {
  courseName?: string;
  courseCode?: string;
  topic?: string;
}): boolean {
  const code = params.courseCode?.trim() || "";
  if (/^(?:PHIL|PHIS)\s*105$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ""} ${params.topic || ""}`.trim();
  return /tri[eế]t\s*h[oọ]c\s*m[aá]c|\bphil\s*105\b|\bphis\s*105\b/i.test(combined);
}

const POLITICS_LAW_PROFILE_REGEX =
  /tri[eế]t\s*h[oọ]c|kinh\s*t[eế]|x[aã]\s*h[oộ]i\s*h[oọ]c|v[aă]n\s*h[oọ]c|ng[uữ]\s*v[aă]n|s[uử]\s*h[oọ]c|l[iị]ch\s*s[uử]|đ[iị]a\s*l[iíý]|\bktct\b|\bcnxhkh\b|ch[uủ]\s*ngh[iĩ]a\s*x[aã]\s*h[oộ]i|t[uư]\s*t[uư][oở]ng\s*h[oồ]\s*ch[ií]\s*minh|\btthcm\b|ph[aá]p\s*lu[aậ]t|lu[aậ]t\s*h[oọ]c|\blu[aậ]t\b|qu[oố]c\s*ph[oò]ng|\bgdqp\b|an\s*ninh|qu[aâ]n\s*s[uự]|chi[eế]n\s*đ[aấ]u|ch[ií]nh\s*tr[iị]|c[oô]ng\s*d[aâ]n/i;

const CHEM_COURSE_TOPIC_REGEX =
  /\bchem(?:istry)?\b|\bbio(?:logy)?\b|sinh\s*h[oọ]c|sinh\s*th[aá]i|di\s*truy[eề]n|h[oó]a\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử]|ch[aấ]t|tr[iị])|ho[aá]\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử])|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|hidrocacbon|hydrocarbon|c[aâ]n\s*b[aằ]ng\s*ion|ph[aâ]n\s*t[ií]ch\s*th[eể]\s*t[ií]ch|ph[aâ]n\s*t[ií]ch\s*c[oô]ng\s*c[uụ]|th\s*ph[aâ]n\s*t[ií]ch|th\s*h[uữ]u\s*c[oơ]|pp\s*ph[oổ]|c[aấ]u\s*tr[uú]c\s*ho[aá]\s*h[oọ]c|c[aấ]u\s*tr[uú]c\s*h[oó]a\s*h[oọ]c|khtn|khoa\s*h[oọ]c\s*t[uự]\s*nhi[eê]n|đ[iị][eệ]n\s*ho[aá]|đ[iị][eệ]n\s*h[oó]a|nhi[eệ]t\s*đ[oộ]ng|đ[oộ]ng\s*h[oó]a|l[uư][oợ]ng\s*t[uử]|iupac/i;

const CHEM_TEXT_REGEX =
  /\\ce\{|h[oó]a\s*h[oọ]c|ho[aá]\s*h[oọ]c|nguy[eê]n\s*t[oố]\s*h[oó]a|ph[aả]n\s*[uứ]ng\s*h[oó]a|li[eê]n\s*k[eế]t\s*h[oó]a|c[aâ]n\s*b[aằ]ng\s*h[oó]a|h[oó]a\s*tr[iị]|h[oó]a\s*ch[aấ]t|chu[aẩ]n\s*đ[oộ]|hiđrocacbon|hidrocacbon|axit\s+cacboxylic|acid\s+carboxylic|iupac|\bpka\b|\bpkb\b|\bmol\/l\b/i;

function detectPromptProfile(
  courseName = "",
  topic = "",
  extra?: { courseCode?: string; courseCategory?: string; textContent?: string },
): PromptProfile {
  const code = extra?.courseCode?.trim() || "";
  const category = extra?.courseCategory?.trim() || "";
  const headerText = `${courseName} ${topic}`.trim();

  if ((code && /^ENGL/i.test(code)) || ENGLISH_PROFILE_REGEX.test(headerText)) {
    return "english";
  }
  if ((code && /^PSYC/i.test(code)) || PEDAGOGY_PROFILE_REGEX.test(headerText)) {
    return "pedagogy_psych";
  }
  if ((code && /^(?:MATH|COMP|PHYS)/i.test(code)) || MATH_IT_PROFILE_REGEX.test(headerText)) {
    return "math_it";
  }
  if (
    (code && /^(?:PHIL|PHIS|POLI|DEFE|LAWS?)/i.test(code)) ||
    POLITICS_LAW_PROFILE_REGEX.test(headerText)
  ) {
    return "politics_law";
  }
  if (
    (code && /^(?:CHEM|BIO)/i.test(code)) ||
    CHEM_COURSE_TOPIC_REGEX.test(headerText) ||
    (extra?.textContent && CHEM_TEXT_REGEX.test(extra.textContent.slice(0, 6000)))
  ) {
    return "chemistry";
  }

  if (category === "Chuyên ngành Hóa học") return "chemistry";
  if (category === "Nghiệp vụ Sư phạm") return "pedagogy_psych";
  if (category === "Lý luận & Môn chung" || category === "GD Quốc phòng") return "politics_law";
  if (category === "Toán - Tin & Ngoại ngữ") return "math_it";

  return "general";
}

function getEnglishFocusLines(englishFocus: EnglishFocus = "mixed_pet"): string[] {
  switch (englishFocus) {
    case "pet_part1":
      return [
        "- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 1 (Short Texts / Notices / Emails), KHÔNG trộn các dạng khác:",
        "  * Mỗi câu hỏi là một văn bản ngắn độc lập (biển báo, thông báo, tin nhắn, ghi chú hoặc email ngắn dài 30–60 từ) bọc trong blockquote Markdown (thêm `> ` ở đầu mỗi dòng trong trường \"passage\").",
        "  * \"content\" hỏi thông điệp, mục đích hoặc yêu cầu của văn bản (VD: \"What does this notice say?\", \"Why did Mark write this email?\"); 4 options diễn đạt lại ý nghĩa (paraphrase), tránh lặp nguyên văn từ khóa.",
      ];
    case "pet_part3":
      return [
        "- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 3 (Reading Comprehension), KHÔNG tạo câu Cloze điền chỗ trống hay câu ngữ pháp rời:",
        "  * Biên soạn bài đọc hoàn chỉnh dài 220–320 từ (nếu nhiều hơn 6 câu có thể chia 2 bài đọc, mỗi bài dùng cho 4–5 câu liên tiếp) và gán nguyên văn bài đọc GIỐNG HỆT NHAU từng ký tự vào trường \"passage\" của từng câu trong nhóm.",
        "  * Các câu hỏi kiểm tra đúng kỹ năng PET Part 3: detail (paraphrased), writer's attitude/purpose, inference và main idea.",
      ];
    case "pet_part5":
      return [
        "- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 5 (4-option Multiple-Choice Cloze), KHÔNG tạo câu đọc hiểu ý chính hay câu ngữ pháp đơn lẻ:",
        "  * Biên soạn đoạn văn hoàn chỉnh dài 130–180 từ có các chỗ trống đánh số (1), (2), (3)... tương ứng với từng câu hỏi (nếu số câu > 8 có thể chia 2 đoạn văn, mỗi đoạn 5–6 chỗ trống) và gán nguyên văn đoạn văn GIỐNG HỆT NHAU từng ký tự vào \"passage\" của các câu trong nhóm.",
        "  * \"content\" chỉ rõ vị trí chỗ trống (VD: \"Question (1): Choose the word that best fits gap (1).\"); 4 options BẮT BUỘC cùng từ loại và hợp ngữ pháp chỗ trống, kiểm tra collocations, phrasal verbs, prepositions, linking words.",
      ];
    case "vocab_grammar":
      return [
        "- BẮT BUỘC 100% câu hỏi thuộc dạng Vocabulary & Grammar in Context theo chuẩn Destination B1 / Cambridge PET, KHÔNG viết đoạn văn đọc hiểu hay bài Cloze nhiều câu:",
        "  * Tất cả câu hỏi để \"passage\": \"\" (mỗi câu là câu đơn/ngữ cảnh ngắn độc lập có chỗ trống _____ hoặc hỏi cách dùng tương đương).",
        "  * Bám sát từ vựng, collocations, phrasal verbs, word formation, thì động từ, câu điều kiện, bị động, mệnh đề quan hệ trong tài liệu; 4 options cùng cấu trúc/từ loại, độ dài tương đương, chứa lỗi gây nhầm ở trình độ A2–B1; mỗi câu dùng ngữ cảnh độc lập, không lặp lại hay gợi ý đáp án cho câu khác.",
      ];
    case "mixed_pet":
    default:
      return [
        "- Phân bổ câu hỏi bám sát tài liệu theo đúng các dạng bài chuẩn Cambridge B1 Preliminary (PET) & Destination B1:",
        "  * PET Part 1 (Short Texts / Notices / Emails): Các đoạn thông báo, tin nhắn, email ngắn (30–60 từ) đặt trong \"passage\", hỏi ý nghĩa hoặc mục đích.",
        "  * PET Part 3 (Reading Comprehension): Đoạn văn (200–320 từ) đặt trong \"passage\" dùng chung cho 4–5 câu hỏi về detail (paraphrased), writer's attitude/purpose, inference, main idea (gán nguyên văn \"passage\" giống hệt nhau giữa các câu trong nhóm).",
        "  * PET Part 5 (Multiple-Choice Cloze): Đoạn văn (130–180 từ) có các chỗ trống (1), (2), (3)... đặt trong \"passage\" (giống hệt nhau giữa các câu trong nhóm), kiểm tra collocations, phrasal verbs, prepositions, linking words (4 options phải cùng từ loại và hợp ngữ pháp chỗ trống).",
        "  * Vocabulary & Grammar in Context: Các câu đơn lẻ (\"passage\": \"\") chỉ bám cùng chủ điểm/từ vựng mục tiêu của bài học, TUYỆT ĐỐI KHÔNG trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; 4 phương án có độ dài tương đương, dễ gây nhầm lẫn ở trình độ B1.",
      ];
  }
}

function getProfilePromptSection(
  profile: PromptProfile,
  courseName: string,
  bs: string,
  englishFocus?: EnglishFocus,
  englishParts?: EnglishPartsSelection,
  isMatrixCourse = false,
  isStatisticsCourse = false,
  hasHardQuestions = true,
  language = "vi",
  isPhilosophyCourse = false,
): string[] {
  const highCogLine = hasHardQuestions
    ? "- Câu Vận dụng cao bậc Đại học phải kiểm tra tư duy thiết lập mô hình, kết hợp nhiều quy luật/định luật hoặc xử lý dữ kiện mới (tránh chỉ kéo dài phép tính cơ học); phương án nhiễu đại diện cho lỗi sai điều kiện áp dụng hoặc nhầm bước bản chất, không lộ liễu về độ lớn để đoán bừa."
    : "- Câu mức Thông hiểu / Vận dụng vừa tập trung kiểm tra hiểu đúng bản chất định luật, điều kiện áp dụng và tính toán gọn sạch (KHÔNG ra bài toán Vận dụng cao đánh đố).";

  switch (profile) {
    case "chemistry":
      return [
        "ĐẶC THÙ MÔN HÓA HỌC / KHTN (BẮT BUỘC):",
        "- Danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ (axit axetic, axeton, đồng, oxi, hiđro, benzen).",
        `- Công thức hóa học, ion, phương trình dùng mhchem dạng $${bs}ce{...}$ (hoặc $$$${bs}ce{...}$$ đứng riêng dòng); công thức toán/lượng tử/nhiệt động dùng LaTeX $...$ hoặc $$...$$.`,
        "- BAO PHỦ ĐÚNG PHÂN MÔN: Với Hóa đại cương / Cấu tạo chất & Lượng tử, khai thác chuẩn trọng tâm & bẫy của de Broglie, 4 số lượng tử ($n, l, m_l, m_s$), quy tắc Slater, Lewis/VSEPR/VB/MO, tương tác liên phân tử; với Nhiệt động/Động hóa/Hữu cơ, bám chuẩn dấu $\\Delta H/\\Delta G/\\Delta S$, hằng số cân bằng, cơ chế.",
        "- KHÓA RÕ QUY ƯỚC (TRÁNH TRANH CÃI): Khi câu hỏi liên quan đến quy ước có thể khác nhau giữa các giáo trình, BẮT BUỘC nêu rõ ngay trong đề bài (VD: thứ tự điền $m_l$ từ $-l \\to +l$, spin $+1/2$ trước, trạng thái $(g)/(l)/(s)/(aq)$, hoặc giản đồ MO có/không xét trộn lẫn $s$-$p$).",
        highCogLine,
        "- Phương án nhiễu dựa trên lỗi sai phổ biến môn Hóa (nhầm hệ số cân bằng/tỉ lệ mol, ngược dấu $\\Delta H/\\Delta G/\\Delta S$, nhầm hiệu ứng chắn Slater, nhầm hình học VSEPR/bậc liên kết MO, chất dư/hết, nhầm danh pháp IUPAC).",
      ];
    case "math_it":
      if (isStatisticsCourse) {
        const decimalSample = language === "en" ? "0.05" : "0,05";
        const decimalRule =
          language === "en"
            ? "dùng dấu chấm thập phân (VD: 0.05, 1.96)"
            : "dùng dấu phẩy thập phân (VD: 0,05; 1,96)";
        return [
          "ĐẶC THÙ THỐNG KÊ / THỐNG KÊ XÃ HỘI HỌC (MATH137 — BẮT BUỘC):",
          `- Mọi công thức xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}bar{x}$, $${bs}sigma^2$, $${bs}chi^2$, $${bs}Phi(z)$); thống nhất ${decimalRule}.`,
          highCogLine,
          "- Tạo phương án nhiễu từ lỗi sai thống kê thường gặp (nhầm $z_{\\alpha/2}$ vs $t_{\\alpha/2}$, nhầm sai lầm loại I/II, sai bước làm tròn hoặc quy đổi %) và giữ cùng định dạng biểu diễn ở cả 4 phương án.",
          "- BAO PHỦ ĐỦ 5 MẢNG TRỌNG TÂM MATH137:",
          "  1) Xác suất cơ sở & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$): tính xác suất, kỳ vọng, phương sai, chuẩn hóa $Z$.",
          "  2) Mẫu ngẫu nhiên & thang đo: phân loại 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ); phân biệt tổng thể, mẫu, tham số vs thống kê mẫu; tác động của ngoại lai (outlier).",
          "  3) Khoảng ước lượng: xây dựng/diễn giải khoảng tin cậy, tìm ngược cỡ mẫu $n$ hoặc độ lệch chuẩn khi cho trước độ rộng khoảng.",
          `  4) Kiểm định giả thuyết ($H_0/H_1$, $p$-value, sai lầm loại I/II): lập giả thuyết 1 phía/2 phía, kết luận với mức ý nghĩa $${bs}alpha = ${decimalSample}$, phân biệt sai lầm loại I ($${bs}alpha$) và loại II ($${bs}beta$).`,
          "  5) Tương quan & Hồi quy: đọc bảng output, diễn giải hệ số góc $b$ trong $\\hat{y} = a + bx$ và hệ số xác định $R^2$.",
          "- BẮT BUỘC TRA BẢNG & LÀM TRÒN: Mọi câu tính toán có dùng giá trị tới hạn ($z, t, \\chi^2, \\Phi(z)$) BẮT BUỘC ghi sẵn giá trị tra bảng ngay trong đề bài và nêu rõ quy tắc làm tròn.",
        ];
      }

      return [
        isMatrixCourse
          ? "ĐẶC THÙ TOÁN HỌC / ĐẠI SỐ TUYẾN TÍNH (BẮT BUỘC):"
          : "ĐẶC THÙ TOÁN HỌC / TIN HỌC (BẮT BUỘC):",
        isMatrixCourse
          ? `- Mọi công thức toán, ma trận, định thức, hệ phương trình viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}frac{a}{b}$); khi dùng môi trường nhiều dòng (${bs}begin{pmatrix}, ${bs}begin{cases}...) trong chuỗi JSON, dấu xuống dòng phải là 4 gạch chéo (${bs}${bs}${bs}${bs}) và không xuống dòng vật lý.`
          : `- Mọi công thức toán, tích phân viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}frac{a}{b}$); nếu là môn Tin học, đặt đoạn mã/cú pháp ngắn trong backticks.`,
        highCogLine,
        isMatrixCourse
          ? "- Tạo phương án nhiễu từ các lỗi sai biến đổi đại số thường gặp (sai dấu, nhầm thứ tự nhân ma trận, thiếu điều kiện khả nghịch) và giữ cùng định dạng biểu diễn ở cả 4 phương án."
          : "- Tạo phương án nhiễu từ các lỗi sai tính toán hoặc tư duy thuật toán thường gặp (sai dấu, thiếu điều kiện biên, nhầm chỉ số/độ phức tạp, sai công thức biến đổi) và giữ cùng định dạng biểu diễn ở cả 4 phương án.",
        ...(isMatrixCourse
          ? [
              "RÀNG BUỘC MÔN MA TRẬN / ĐẠI SỐ TUYẾN TÍNH (MATH160) — FORM KTHP 60 PHÚT (24 MCQ × 0,25đ + 8 TLN × 0,5đ = 10đ) & KHÔNG MÁY TÍNH CẦM TAY (BẮT BUỘC TUÂN THỦ):",
              "- Chuẩn KTHP MATH160 (60 phút): Mức độ phân loại CAO HƠN đề kiểm tra giữa kỳ (tăng tỉ trọng biến đổi đại số khéo léo, biện luận tham số, suy luận từ đẳng thức ma trận & ánh xạ/trị riêng). Tuy nhiên TUYỆT ĐỐI KHÔNG ĐƯỢC SỬ DỤNG MÁY TÍNH CẦM TAY: mọi câu tính toán (định thức, ma trận nghịch đảo, hạng ma trận, nhân/lũy thừa ma trận, hệ phương trình tuyến tính, trị riêng/vectơ riêng, số phức...) BẮT BUỘC tính được bằng tay gọn nhẹ trong 1–2 phút ra số nguyên hoặc phân số đơn giản.",
              "- RIÊNG CÂU TRẢ LỜI NGẮN (\"short_answer\", 0,5đ/câu): Đáp số BẮT BUỘC là 1 số nguyên hoặc số thập phân gọn TỐI ĐA 4 KÝ TỰ (VD: -3, 12, 0,5, -1,5); tuyệt đối KHÔNG yêu cầu viết cả ma trận, vectơ hay biểu thức phân số cồng kềnh vào ô trả lời ngắn (hãy hỏi định thức, vết trace, hạng r(A), phần tử a_{ij} của A^{-1}, tham số m, hoặc tổng các nghiệm/trị riêng).",
              `- Ưu tiên số nguyên nhỏ (chủ yếu từ -3 đến 3), bố trí nhiều số 0, 1, -1, ma trận tam giác, đối xứng hoặc có quy luật đặc biệt; chọn det(A) đẹp (như ±1, ±2, ±3) để nghịch đảo/nghiệm không ra phân số cồng kềnh; đa thức đặc trưng ưu tiên ký hiệu $P_A(${bs}lambda) = ${bs}det(A - ${bs}lambda I)$ có nghiệm nguyên đẹp; với câu acgumen số phức phải ghi rõ khoảng acgumen chính (VD: $(-${bs}pi, ${bs}pi]$).`,
              `- VECTƠ RIÊNG: Với câu hỏi tìm vectơ riêng, bắt buộc 4 phương án đôi một KHÔNG tỉ lệ với nhau (tuyệt đối tránh tạo phương án nhiễu là bội $t${bs}vec{v} ${bs}neq ${bs}vec{0}$ của đáp án đúng).`,
              "- TUYỆT ĐỐI TRÁNH ra ma trận 3×3, 4×4 toàn số lớn/lẻ lộn xộn hoặc phép tính số học phức tạp phải dùng máy tính cầm tay.",
              "- ĐA DẠNG 5 KỸ THUẬT RA ĐỀ TRẮC NGHIỆM TOÁN CAO CẤP HNUE:",
              `  1) Nhận diện mệnh đề / Đếm số mệnh đề đúng: Kiểm tra bản chất lý thuyết hoặc cho 3–4 mệnh đề rồi hỏi "Có bao nhiêu mệnh đề đúng?" (bẫy bỏ sót điều kiện ma trận vuông, $${bs}det(A) ${bs}neq 0$, hoặc đánh đồng giao hoán $AB = BA$).`,
              "  2) Tính tay nhanh: Định thức, hạng, vết (trace), phần tử của $A^{-1}$, tích ma trận, nghiệm hệ.",
              "  3) Biện luận tham số: Tìm $m$ để khả nghịch, hạng bằng $r$, hệ có nghiệm duy nhất/vô nghiệm/vô số nghiệm/không tầm thường, hoặc chéo hóa được (bẫy đáp án thỏa điều kiện cần nhưng thiếu điều kiện đủ như số chiều không gian riêng).",
              `  4) Khái quát hóa & Lũy thừa cao: Ma trận cấp $n ${bs}times n$, $A^{2026}$, định thức quy nạp/Vandermonde (bẫy $n-1$ vs $n+1$, dấu $(-1)^n$ vs $(-1)^{n(n-1)/2}$).`,
              `  5) Suy luận ngược từ đẳng thức ma trận: Cho $A^2 - 3A + 2I = O$ rồi hỏi $A^{-1}$, $${bs}det(A+I)$ hoặc giá trị riêng (bẫy chia trực tiếp cho ma trận hoặc suy từ $A^2=A$ ra $A=I,O$ mà quên trường hợp suy biến).`,
              "- BẪY KINH ĐIỂN THEO 6 CHƯƠNG MATH160 (TÍCH HỢP VÀO PHƯƠNG ÁN NHIỄU):",
              `  * Ánh xạ & Phép thế: Ngược thứ tự $g ${bs}circ f$, nhân phép thế từ trái sang phải, đếm thiếu nghịch thế làm sai dấu $${bs}text{sgn}(${bs}sigma)$.`,
              `  * Ma trận, Định thức & Nghịch đảo: Nhầm vị trí nhân $AX = B ${bs}Rightarrow X = BA^{-1}$, nhầm $(AB)^T = A^T B^T$, quên $k^n$ trong $${bs}det(kA) = k^n ${bs}det(A)$, quên chuyển vị $A_{ji}$ khi lấy phần tử $(i,j)$ của $A^{-1}$.`,
              `  * Hạng & Hệ PTTT: Nhầm $r(AB) ${bs}le ${bs}min${bs}{r(A), r(B)${bs}}$ thành dấu bằng; tưởng $${bs}det(A) = 0$ luôn vô nghiệm thay vì có thể vô số nghiệm.`,
              `  * Trị riêng, VTR & Chéo hóa: Chọn $${bs}vec{0}$ làm VTR, xếp lệch thứ tự cột $P$ và $D$, nhầm $D = P^{-1}AP$ với $PAP^{-1}$.`,
              "- CẤU TRÚC 4 PHƯƠNG ÁN NHIỄU ĐẶC TRƯNG: Ưu tiên dùng bộ đối xứng 2 cặp cho câu tham số (VD: `m = 1`, `m = -1`, `m ≠ 1`, `m ≠ -1`) hoặc bộ lũy tiến theo bước giải (kết quả trung gian / quên đổi dấu hoặc chuyển vị / đáp án đúng / sai dấu).",
              "- Trong trường \"explanation\", trình bày ngắn gọn mẹo biến đổi / cách tính tay nhanh (như khai triển theo dòng/cột nhiều số 0, biến đổi sơ cấp, tính chất định thức...).",
            ]
          : []),
      ];
    case "english": {
      const hasCustomParts = englishParts ? getEnglishPartsTotal(englishParts) > 0 : false;
      return [
        "ĐẶC THÙ TIẾNG ANH CHUẨN CAMBRIDGE B1 PRELIMINARY (PET) & DESTINATION B1 (BẮT BUỘC):",
        "- Toàn bộ \"passage\" (nếu có), \"content\" và 4 \"options\" viết 100% bằng Tiếng Anh tự nhiên chuẩn CEFR A2–B1 (British/International English). Riêng \"explanation\" viết bằng Tiếng Việt ngắn gọn, chỉ rõ từ vựng/collocation/cấu trúc ngữ pháp hoặc dẫn chứng trong đoạn văn.",
        "- CHỐNG LỘ ĐÁP ÁN CHÉO GIỮA CÁC PHẦN (BẮT BUỘC): Các câu Vocabulary & Grammar chỉ bám cùng chủ điểm/từ vựng mục tiêu của bài học, TUYỆT ĐỐI KHÔNG được trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; không để nội dung hay từ khóa giữa các phần gợi ý hoặc làm lộ đáp án chéo cho nhau.",
        ...(hasCustomParts
          ? getEnglishPartsPromptLines(englishParts!)
          : getEnglishFocusLines(englishFocus)),
      ];
    }
    case "politics_law":
      return [
        isPhilosophyCourse
          ? "ĐẶC THÙ TRIẾT HỌC MÁC – LÊNIN (PHIS105 — CHUẨN ĐỀ THI HNUE, BẮT BUỘC):"
          : "ĐẶC THÙ TRIẾT HỌC / LÝ LUẬN CHÍNH TRỊ / PHÁP LUẬT / GDQP BẬC ĐẠI HỌC (BẮT BUỘC):",
        "- Dùng văn phong tiếng Việt học thuật chuẩn giáo trình; bám sát chính xác khái niệm, phạm trù, quy luật (hoặc điều luật / mốc lịch sử nếu thuộc môn Pháp luật/Lịch sử), phần dẫn cô đọng không dài dòng loãng ý, không lạm dụng LaTeX không cần thiết.",
        "- ĐA DẠNG CẤU TRÚC CÂU HỎI: Kết hợp linh hoạt giữa: (1) Hoàn thiện mệnh đề / luận điểm kinh điển; (2) Xác định phát biểu đúng hoặc \"chưa chuẩn xác\" (tuyệt đối KHÔNG dùng phủ định kép); (3) Sắp xếp thứ tự / tiến trình nhận thức hoặc phát triển (VD: trực quan sinh động -> tư duy trừu tượng -> thực tiễn); (4) Phân tích tình huống & giải mã ngữ liệu vận dụng Triết học (đặc biệt cho câu mức \"medium\" và \"hard\").",
        ...(isPhilosophyCourse
          ? [
              "- BẮT BUỘC ĐA DẠNG 3 DẠNG NGỮ LIỆU VẬN DỤNG CHUẨN ĐỀ THI TRIẾT HỌC HNUE (cho câu mức medium / hard):",
              "  1) Ngữ liệu tư tưởng / học thuyết cổ điển: Trích dẫn ngắn gọn luận điểm/học thuyết (VD: học thuyết Âm dương, Ngũ hành, tư tưởng triết học cổ phương Đông/phương Tây) để người học xác định nội dung, nguyên lý hoặc quy luật tương ứng của phép biện chứng duy vật.",
              "  2) Ngữ liệu thơ ca / ca dao / tục ngữ / hình tượng văn học: Đưa 1 đoạn thơ ngắn (kèm dịch nghĩa rõ ràng nếu là thơ Hán-Việt) hoặc câu tục ngữ/hình tượng tự nhiên giàu ẩn dụ để nhận diện nguyên lý, quy luật, cặp phạm trù hoặc lập trường phương pháp luận (Biện chứng khách quan / Siêu hình / Duy tâm...). Chỉ trích nguyên văn câu quen thuộc chắc chắn đúng, hoặc diễn đạt tình huống văn học rõ nghĩa, TUYỆT ĐỐI KHÔNG tự bịa sai tác phẩm kinh điển.",
              "  3) Tình huống thực tiễn sư phạm / chuyển đổi số / sản xuất đời sống: Mô tả tình huống cụ thể (VD: giáo viên ứng dụng AI vào dạy học, nông dân làm vụ mùa theo quy luật tự nhiên, chuyển đổi công nghệ...) và hỏi bài học triết học / nguyên tắc phương pháp luận thể hiện qua tình huống đó (Nguyên tắc toàn diện, Nguyên tắc phát triển, Nguyên tắc lịch sử – cụ thể, Biện chứng khách quan...).",
              "  * RÀNG BUỘC ĐÁP ÁN CÂU NGỮ LIỆU: 4 phương án trả lời phải cùng cấp độ khái niệm triết học (ngắn gọn, ngang tầm trừu tượng, không lộ đáp án); phần \"explanation\" phải phân tích rõ vì sao chi tiết trong ngữ liệu ánh xạ đúng vào nguyên lý/quy luật đó.",
            ]
          : []),
        "- TRÁNH HỌC VẸT & CHỐNG PHƯƠNG ÁN GỘP: Tránh hỏi học vẹt kiểu \"Theo tác giả X ở trang Y...\", tuyệt đối KHÔNG dùng phương án \"Tất cả đều đúng\", \"Cả A và B\", đảm bảo 4 phương án có ranh giới khái niệm rõ ràng.",
        "- KỸ THUẬT TẠO PHƯƠNG ÁN NHIỄU (DISTRACTORS) SẮC BÉN:",
        "  * Đánh tráo thuật ngữ gần nghĩa/dễ nhầm (thế giới quan ↔ phương pháp luận, tồn tại xã hội ↔ ý thức xã hội, điều kiện ↔ nguyên nhân, cái chung ↔ cái tất nhiên);",
        "  * Đảo ngược vế quan hệ nhân–quả hoặc quan hệ vật chất–ý thức;",
        "  * Dùng đúng hệ từ khóa học thuật (biện chứng, khách quan, thực tiễn, vận động) nhưng ghép sai logic quan hệ;",
        "  * Dùng góc nhìn khoa học thường thức/vật lý hẹp để bẫy tư duy phạm trù triết học khái quát (VD: đồng nhất vật chất với vật thể cụ thể hay vận động với di chuyển cơ học);",
        "  * Bóp méo phạm vi áp dụng một cách tinh tế nhưng vẫn tránh lạm dụng các từ tuyệt đối lộ liễu (luôn luôn, tất cả, duy nhất) để chống đoán mò.",
      ];
    case "pedagogy_psych":
      return [
        "ĐẶC THÙ TÂM LÍ HỌC GIÁO DỤC / GIÁO DỤC HỌC / PPDH (BẮT BUỘC):",
        "- ĐA DẠNG ĐỦ 3 TẦNG NHẬN THỨC:",
        "  * Nhận biết: Xác định khái niệm/thuật ngữ từ mô tả hiện tượng tâm lí, phân loại/dấu hiệu đặc trưng theo lứa tuổi, tác giả & học thuyết/quy luật phát triển tâm lí (gắn với bản chất quy luật, không hỏi học vẹt kiểu \"Theo tác giả X ở trang Y...\").",
        "  * Thông hiểu – So sánh: So sánh cặp khái niệm dễ nhầm (động cơ ↔ hứng thú, ghi nhớ máy móc ↔ ghi nhớ có ý nghĩa, nhận thức ↔ tự ý thức), hỏi nguyên nhân – cơ chế biến đổi tâm lí lứa tuổi, và dạng 3 đúng – 1 lệch bản chất (\"chưa chính xác / ngoại trừ\", tuyệt đối KHÔNG dùng phủ định kép).",
        "  * Vận dụng – Xử lý tình huống sư phạm: Kể tình huống lớp học/gia đình ngắn gọn cô đọng (giữ \"passage\" cho tình huống dùng chung nhiều câu nếu cần); yêu cầu rút ra kết luận sư phạm từ quy luật tâm lí hoặc chọn cách ứng xử tối ưu/mang tính giáo dục nhất trong 4 cách phản ứng theo định hướng CT GDPT 2018.",
        "- KỸ THUẬT TẠO PHƯƠNG ÁN NHIỄU (DISTRACTORS) ĐẶC THÙ TLHGD:",
        "  * Bẫy bẻ từ khóa vai trò: Đánh tráo mức độ vai trò giữa các yếu tố phát triển nhân cách (VD: \"tiền đề vật chất\", \"vai trò chủ đạo\", \"quyết định trực tiếp\" ↔ \"quyết định tuyệt đối\", \"yếu tố duy nhất\");",
        "  * Bẫy 4 phương án đều \"có lý\": Cả 4 phương án đều nói điều đúng về mặt sư phạm/đạo đức, nhưng chỉ 1 phương án giải quyết đúng trọng tâm câu hỏi đặt ra;",
        "  * Bẫy lệch lứa tuổi / thiếu ý: Dùng đặc điểm đúng ở lứa tuổi khác (VD: đặc điểm THCS gán cho THPT) hoặc chỉ đúng một phần khái niệm làm phương án nhiễu; đảm bảo 4 phương án có ranh giới khái niệm rõ ràng.",
        "- Với câu hỏi xác định khái niệm, quy luật, đặc điểm, nguyên tắc hoặc kĩ năng: 4 phương án chỉ nêu ngắn gọn tên khái niệm/kĩ năng ngang tầm trừu tượng với 3 phương án nhiễu; CẤM TUYỆT ĐỐI chêm chú thích, định nghĩa hay liên hệ trong ngoặc đơn (...) hoặc vế phụ vào riêng đáp án đúng.",
        "- TUYỆT ĐỐI KHÔNG hỏi số liệu điều tra/khảo sát thực nghiệm minh họa vụn vặt trong giáo trình (VD: số lượng mẫu khảo sát \"615 học sinh...\", tên địa phương khảo sát hay tỷ lệ % điều tra cục bộ); chỉ khai thác bản chất tâm lí, quy luật, nguyên tắc, kĩ năng và vận dụng sư phạm.",
      ];
    case "general":
    default:
      return [
        `ĐẶC THÙ HỌC PHẦN "${courseName}":`,
        "- Giữ đúng văn phong, hệ khái niệm và kiến thức chuẩn của học phần; tuyệt đối KHÔNG tự ý chèn ví dụ/thuật ngữ của môn Hóa học nếu đề không thuộc Hóa học.",
        "- Chỉ dùng LaTeX $...$ / $$...$$ khi thực sự có công thức toán/kỹ thuật; hỗ trợ trường \"passage\" cho nhóm câu hỏi dùng chung đoạn văn bản/tình huống.",
      ];
  }
}

function getStudyNoteProfileSection(
  profile: PromptProfile,
  courseName: string,
  bs: string,
  isStatisticsCourse = false,
): string[] {
  switch (profile) {
    case "chemistry":
      return [
        "ĐẶC THÙ TÓM TẮT MÔN HÓA HỌC / KHTN (BẮT BUỘC):",
        "- Dùng danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ.",
        `- Toàn bộ công thức hóa học, ion, phương trình phản ứng viết bằng mhchem dạng $${bs}ce{...}$ hoặc $$$${bs}ce{...}$$; công thức lượng tử/nhiệt động/tính toán dùng LaTeX $...$ hoặc $$...$$.`,
        "- Bao phủ đúng trọng tâm phân môn: Hóa đại cương / Cấu tạo chất & Lượng tử (de Broglie, 4 số lượng tử $n, l, m_l, m_s$, quy tắc Slater, Lewis/VSEPR/VB/MO, tương tác liên phân tử); Nhiệt động/Động hóa/Hữu cơ (dấu $\\Delta H/\\Delta G/\\Delta S$, hằng số cân bằng, cơ chế).",
        "- Nên có bảng tổng hợp phản ứng, điều kiện, hiện tượng hoặc cấu trúc để dễ so sánh và ôn thi.",
      ];
    case "math_it":
      if (isStatisticsCourse) {
        return [
          "ĐẶC THÙ TÓM TẮT THỐNG KÊ / THỐNG KÊ XÃ HỘI HỌC (MATH137 — BẮT BUỘC):",
          `- Mọi công thức xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}bar{x}$, $${bs}sigma^2$, $${bs}chi^2$, $${bs}Phi(z)$, $H_0/H_1$, $p$-value).`,
          "- Hệ thống hóa 5 mảng trọng tâm: (1) Xác suất & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$); (2) 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ) & tham số/thống kê mẫu; (3) Khoảng ước lượng; (4) Kiểm định giả thuyết & sai lầm loại I/II ($\\alpha, \\beta$); (5) Tương quan & Hồi quy.",
          "- Kèm bảng đối chiếu công thức ước lượng, tiêu chuẩn kiểm định và cách đọc giá trị tới hạn ($z, t, \\chi^2$).",
        ];
      }
      return [
        "ĐẶC THÙ TÓM TẮT TOÁN HỌC / TIN HỌC (BẮT BUỘC):",
        `- Mọi công thức, định lý, ma trận, tích phân, giới hạn viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}frac{a}{b}$, $${bs}det(A)$); đoạn mã/cú pháp Tin học đặt trong backticks.`,
        "- Hệ thống hóa định nghĩa, điều kiện áp dụng, các bước biến đổi/thuật toán, độ phức tạp (nếu là Tin học) và bảng đối chiếu các dạng bài.",
      ];
    case "english":
      return [
        "ĐẶC THÙ TÓM TẮT TIẾNG ANH CHUẨN CAMBRIDGE B1 (PET) & DESTINATION B1 (BẮT BUỘC):",
        "- Trình bày hệ thống Vocabulary (kèm nghĩa Tiếng Việt ngắn gọn), Collocations, Phrasal Verbs, Idioms/Prepositions và Grammar Structures trọng tâm.",
        "- Dùng bảng Markdown đối chiếu các cặp từ/cấu trúc dễ nhầm lẫn kèm ví dụ tiếng Anh tự nhiên trình độ A2–B1 và giải thích Tiếng Việt ngắn gọn.",
      ];
    case "politics_law":
      return [
        "ĐẶC THÙ TÓM TẮT LÝ LUẬN CHÍNH TRỊ / PHÁP LUẬT / GDQP (BẮT BUỘC):",
        "- Hệ thống hóa chính xác khái niệm, phạm trù, quy luật, nguyên tắc, điều luật hoặc mốc lịch sử theo văn phong giáo trình; ưu tiên bảng so sánh và gạch đầu dòng mạch lạc, không lạm dụng LaTeX.",
      ];
    case "pedagogy_psych":
      return [
        "ĐẶC THÙ TÓM TẮT TÂM LÍ HỌC / GIÁO DỤC HỌC / PPDH (BẮT BUỘC):",
        "- Hệ thống hóa khái niệm, quy luật tâm lí/giáo dục, quy trình tổ chức dạy học & đánh giá theo CT GDPT 2018; kèm bảng so sánh và gợi ý xử lý tình huống sư phạm điển hình.",
      ];
    case "general":
    default:
      return [
        `ĐẶC THÙ TÓM TẮT HỌC PHẦN "${courseName}":`,
        "- Hệ thống hóa kiến thức chuẩn xác theo đúng chuyên ngành của học phần; tuyệt đối KHÔNG tự ý chèn ví dụ Hóa học nếu học phần không thuộc Hóa học.",
        "- Chỉ dùng LaTeX $...$ / $$...$$ khi thực sự có công thức toán/kỹ thuật.",
      ];
  }
}

const MAX_POOL_KEYS_PER_REQUEST = 4;

function sanitizeKey(raw: string): string {
  return raw.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function isValidKeyFormat(key: string): boolean {
  return key.length >= 20 && !/\s/.test(key);
}

function getGenerateContentUrls(apiKey: string, model: string): string[] {
  const encodedKey = encodeURIComponent(apiKey);
  const aiStudioUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodedKey}`;
  const vertexExpressUrl = `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${model}:generateContent?key=${encodedKey}`;
  return apiKey.startsWith("AQ.")
    ? [vertexExpressUrl, aiStudioUrl]
    : [aiStudioUrl, vertexExpressUrl];
}

function buildServerKeyPool(): string[] {
  const combined = [Deno.env.get("GEMINI_API_KEYS") || "", Deno.env.get("GEMINI_API_KEY") || ""]
    .filter(Boolean)
    .join("\n");

  const unique = new Set<string>();
  for (const part of combined.split(/[\r\n,]+/)) {
    const clean = sanitizeKey(part);
    if (clean && isValidKeyFormat(clean)) {
      unique.add(clean);
    }
  }
  return Array.from(unique);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const requestStartedAt = Date.now();

  try {
    const rawHeaderKey = req.headers.get("x-gemini-api-key") || "";
    const personalKey = sanitizeKey(rawHeaderKey);

    let keysToTry: string[] = [];
    let usingServerPool = false;

    if (personalKey) {
      if (!isValidKeyFormat(personalKey)) {
        return new Response(
          JSON.stringify({
            error:
              "Gemini API Key cá nhân không hợp lệ (cần ít nhất 20 ký tự và không chứa khoảng trắng). Hãy kiểm tra lại trong Cài đặt.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      keysToTry = [personalKey];
    } else {
      const serverPool = buildServerKeyPool();
      if (serverPool.length === 0) {
        return new Response(
          JSON.stringify({
            error:
              "Chưa cấu hình GEMINI_API_KEYS / GEMINI_API_KEY hợp lệ trên Supabase. Hãy nhập Gemini API Key cá nhân trong Cài đặt hoặc dùng tab Copy Prompt.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      usingServerPool = true;
      keysToTry = shuffleArray(serverPool).slice(0, MAX_POOL_KEYS_PER_REQUEST);
    }

    const body = await req.json();
    const task = body.task === "study_note" ? "study_note" : "quiz";
    const courseName = String(body.courseName || "Học phần đại học").trim() || "Học phần đại học";
    const courseCode = body.courseCode ? String(body.courseCode) : "";
    const courseCategory = body.courseCategory ? String(body.courseCategory) : "";
    const topic = String(body.topic || "");
    const textContent = String(body.textContent || "");
    const sanitizedParts = sanitizeEnglishParts(body.englishParts);
    const partsTotal = getEnglishPartsTotal(sanitizedParts);
    const count = Math.min(100, Math.max(3, Number(body.questionCount || 10)));
    const rawFormat = String(body.quizFormat || "mcq_only");
    const quizFormat =
      rawFormat === "true_false_only" ||
      rawFormat === "short_answer_only" ||
      rawFormat === "mixed_gdpt_2025"
        ? rawFormat
        : "mcq_only";
    const parsedReqMcq = Math.round(Number(body.mcqCount ?? 12));
    const parsedReqTf = Math.round(Number(body.trueFalseCount ?? 2));
    const parsedReqShort = Math.round(Number(body.shortAnswerCount ?? 0));
    const parsedReqMulti = Math.round(Number(body.multiSelectCount ?? 0));
    const parsedReqDropdown = Math.round(Number(body.dropdownMatchCount ?? 0));
    const reqMcqCount = Math.min(80, Math.max(0, Number.isFinite(parsedReqMcq) ? parsedReqMcq : 12));
    const reqTfCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqTf) ? parsedReqTf : 2));
    const reqShortCount = Math.min(
      20,
      Math.max(0, Number.isFinite(parsedReqShort) ? parsedReqShort : 0),
    );
    const reqMultiCount = Math.min(
      20,
      Math.max(0, Number.isFinite(parsedReqMulti) ? parsedReqMulti : 0),
    );
    const reqDropdownCount = Math.min(
      20,
      Math.max(0, Number.isFinite(parsedReqDropdown) ? parsedReqDropdown : 0),
    );
    const rawTfSubItemCount = body.tfSubItemCount;
    const difficulty = String(body.difficulty || "mixed");
    const rawPurpose = String(body.purpose || "exam");
    const purpose = rawPurpose === "learn_new" ? "learn_new" : "exam";
    const language = body.language === "en" ? "en" : "vi";
    const batchInstruction = body.batchInstruction ? String(body.batchInstruction).trim() : "";
    const rawFocus = String(body.englishFocus || "mixed_pet");
    const englishFocus: EnglishFocus =
      rawFocus === "pet_part1" ||
      rawFocus === "pet_part3" ||
      rawFocus === "pet_part5" ||
      rawFocus === "vocab_grammar"
        ? rawFocus
        : "mixed_pet";

    const binaryFiles: Array<{ name?: string; mimeType: string; base64: string }> = [];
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
    const profile = detectPromptProfile(courseName, topic, {
      courseCode,
      courseCategory,
      textContent,
    });
    const isMatrixCourse = isMatrixCourseContext({
      courseName,
      courseCode,
      topic,
    });
    const isStatisticsCourse = isStatisticsCourseContext({
      courseName,
      courseCode,
      topic,
    });
    const isEducationPsych = isEducationPsychCourseContext({
      courseName,
      courseCode,
      topic,
    });
    const isPhilosophyCourse = isPhilosophyCourseContext({
      courseName,
      courseCode,
      topic,
    });
    const parsedTfSub = Number(rawTfSubItemCount);
    const fixedTfSubCount = !isEducationPsych
      ? 4
      : Number.isFinite(parsedTfSub) && parsedTfSub >= 4 && parsedTfSub <= 10
        ? Math.round(parsedTfSub)
        : rawTfSubItemCount === "auto_4_10"
          ? null
          : 4;
    const tfSubRangeText = fixedTfSubCount
      ? `${fixedTfSubCount} ý (a${fixedTfSubCount > 1 ? `–${TF_SUB_LABELS[fixedTfSubCount - 1]}` : ""})`
      : "4–10 ý (a–j)";
    const resolvedFormat =
      profile === "english" || quizFormat === "mcq_only"
        ? {
            format: "mcq_only" as const,
            mcqCount: profile === "english" && partsTotal > 0 ? Math.min(90, partsTotal) : count,
            trueFalseCount: 0,
            shortAnswerCount: 0,
            multiSelectCount: 0,
            dropdownMatchCount: 0,
            totalCount: profile === "english" && partsTotal > 0 ? Math.min(90, partsTotal) : count,
          }
        : quizFormat === "true_false_only"
          ? {
              format: "true_false_only" as const,
              mcqCount: 0,
              trueFalseCount: Math.min(25, Math.max(1, Number(body.trueFalseCount || count))),
              shortAnswerCount: 0,
              multiSelectCount: 0,
              dropdownMatchCount: 0,
              totalCount: Math.min(25, Math.max(1, Number(body.trueFalseCount || count))),
            }
          : quizFormat === "short_answer_only"
            ? {
                format: "short_answer_only" as const,
                mcqCount: 0,
                trueFalseCount: 0,
                shortAnswerCount: Math.min(25, Math.max(1, Number(body.shortAnswerCount || count))),
                multiSelectCount: 0,
                dropdownMatchCount: 0,
                totalCount: Math.min(25, Math.max(1, Number(body.shortAnswerCount || count))),
              }
            : reqMcqCount + reqTfCount + reqShortCount + reqMultiCount + reqDropdownCount <= 0
              ? {
                  format: "mixed_gdpt_2025" as const,
                  mcqCount: 12,
                  trueFalseCount: 2,
                  shortAnswerCount: 0,
                  multiSelectCount: 0,
                  dropdownMatchCount: 0,
                  totalCount: 14,
                }
              : {
                  format: "mixed_gdpt_2025" as const,
                  mcqCount: reqMcqCount,
                  trueFalseCount: reqTfCount,
                  shortAnswerCount: reqShortCount,
                  multiSelectCount: reqMultiCount,
                  dropdownMatchCount: reqDropdownCount,
                  totalCount:
                    reqMcqCount + reqTfCount + reqShortCount + reqMultiCount + reqDropdownCount,
                };
    const effectiveCount = resolvedFormat.totalCount;
    const difficultyDist = resolveDifficultyDistribution(
      difficulty,
      effectiveCount,
      body.customDifficultyRatios,
    );
    const hasHardQuestions = difficultyDist.hardCount > 0;
    const englishBreakdown =
      profile === "english" && partsTotal > 0 ? buildEnglishPartsSummary(sanitizedParts) : "";

    const trueFalseRules = !isEducationPsych
      ? [
          "QUY TẮC RA CÂU HỎI TRẮC NGHIỆM ĐÚNG / SAI 4 Ý (a, b, c, d — CHUẨN GDPT 2025, BẮT BUỘC):",
          "- Gán \"question_type\": \"true_false\" và \"correct_index\": 0.",
          "- Trường \"content\" nêu MỘT ngữ cảnh, giả thiết, số liệu hoặc tình huống chung thống nhất (có thể đặt đoạn văn/bảng dữ kiện dài trong \"passage\") để cả 4 ý bám cùng một mạch kiến thức.",
          "- Trường \"options\" chứa ĐÚNG 4 mệnh đề khẳng định độc lập tương ứng với 4 ý a, b, c, d (TUYỆT ĐỐI KHÔNG viết tiền tố \"a) \", \"b) \", \"c) \", \"d) \" hay \"A. \" ở đầu chuỗi trong \"options\").",
          "- Sắp xếp 4 ý tăng dần mức độ tư duy: ý 1 (a) Nhận biết -> ý 2 (b) Thông hiểu -> ý 3 (c) Vận dụng -> ý 4 (d) " + (hasHardQuestions ? "Vận dụng cao." : "Vận dụng vừa / Tổng hợp."),
          "- Mỗi ý là một phát biểu đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập về mặt logic (KHÔNG phụ thuộc kiểu suy ra đáp án từ ý khác, KHÔNG phủ định chéo làm lộ đáp án).",
          "- Trường \"tf_answers\" là mảng đúng 4 giá trị boolean [true/false, true/false, true/false, true/false] khớp thứ tự với 4 ý trong \"options\"; phân bố cân bằng ngẫu nhiên Đúng/Sai.",
          "- Trong \"explanation\", giải thích rõ từng ý theo 4 dòng bắt đầu bằng \"a) Đúng — ...\", \"b) Sai — ...\", \"c) ...\", \"d) ...\".",
        ]
      : [
          `QUY TẮC RA CÂU HỎI ĐÚNG / SAI (${tfSubRangeText} — CHUẨN TÂM LÍ HỌC GIÁO DỤC HNUE, BẮT BUỘC):`,
          "- Gán \"question_type\": \"true_false\" và \"correct_index\": 0.",
          "- Trường \"content\" nêu MỘT bối cảnh chung thống nhất: có thể là câu dẫn lý thuyết ngắn gọn về một khái niệm/quy luật trọng tâm HOẶC một tình huống sư phạm/hiện tượng tâm lí học đường (nếu tình huống dài, đặt ngữ liệu trong \"passage\") để các mệnh đề cùng khai thác.",
          "- KẾT HỢP HAI DẠNG BỐI CẢNH ĐÚNG/SAI (KHÔNG RA 100% TÌNH HUỐNG DÀI): Nếu đề có nhiều câu Đúng/Sai, hãy kết hợp cả (1) dạng tình huống sư phạm thực tế và (2) dạng nhận định lý thuyết cốt lõi (câu dẫn ngắn gọn như \"Sự phát triển tâm lí của cá nhân là:\" kèm các mệnh đề bẫy tinh tế ở cặp từ khóa bản chất như lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể, bên ngoài–bên trong).",
          fixedTfSubCount
            ? `- Trường "options" chứa ĐÚNG K = ${fixedTfSubCount} mệnh đề khẳng định độc lập tương ứng với các ý a–${TF_SUB_LABELS[fixedTfSubCount - 1]} (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ".."j) " hay "A. " ở đầu chuỗi trong "options").`
            : '- Trường "options" chứa K mệnh đề khẳng định độc lập (4 <= K <= 10, ứng với các ý a..j; TUYỆT ĐỐI KHÔNG viết tiền tố "a) ".."j) " hay "A. " ở đầu chuỗi trong "options").',
          ...(fixedTfSubCount
            ? []
            : [
                "- PHÂN BỔ ĐA DẠNG SỐ LƯỢNG Ý K (4–10) GIỮA CÁC CÂU (BẮT BUỘC): Nếu đề có nhiều câu Đúng/Sai, KHÔNG ra toàn bộ các câu đều 4 ý giống nhau — hãy phân bổ đa dạng theo độ phong phú của từng tình huống/chủ đề (ví dụ xen kẽ câu 4–5 ý, câu 6–7 ý, câu 8–10 ý).",
              ]),
          "- Các ý đi từ Nhận biết -> Thông hiểu -> Vận dụng -> Xử lí tình huống/phân tích bản chất; mỗi ý đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập logic, KHÔNG phủ định chéo làm lộ đáp án (hệ thống chấm điểm tuyến tính đều theo số ý đúng).",
          fixedTfSubCount
            ? `- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K = ${fixedTfSubCount} khớp thứ tự 1-1 với từng ý trong "options"; phân bố cân bằng tự nhiên Đúng/Sai.`
            : '- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K (chính xác bằng số phần tử trong "options", trong khoảng 4 đến 10 phần tử), khớp thứ tự 1-1; phân bố cân bằng tự nhiên Đúng/Sai.',
          fixedTfSubCount
            ? `- Trong "explanation", giải thích rõ từng ý theo đúng ${fixedTfSubCount} dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết ý "${TF_SUB_LABELS[fixedTfSubCount - 1]}) ...".`
            : '- Trong "explanation", giải thích rõ TỪNG Ý theo đúng số lượng K của câu (mỗi ý 1 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết K ý trong phạm vi a..j).',
        ];

    const shortAnswerRules = [
      "QUY TẮC RA CÂU HỎI TRẮC NGHIỆM TRẢ LỜI NGẮN (\"question_type\": \"short_answer\" — CHUẨN GDPT 2025–2026, BẮT BUỘC):",
      "- Gán \"question_type\": \"short_answer\", \"options\": [], \"correct_index\": 0.",
      "- Trường \"short_answers\" là mảng chứa đáp số chuẩn duy nhất ở phần tử đầu tiên (VD: [\"0,5\"], [\"-1,5\"], [\"12,4\"], [\"2025\"]).",
      "- Đáp số trong \"short_answers\" BẮT BUỘC là SỐ NGUYÊN hoặc SỐ THẬP PHÂN HỮU HẠN gọn TỐI ĐA 4 KÝ TỰ (tính cả dấu \"-\" và dấu \",\"; viết kiểu Việt Nam dùng dấu \",\"; TUYỆT ĐỐI KHÔNG ghi phân số a/b, căn thức, π/e, chữ cái hay đơn vị).",
      "- Nếu kết quả lí thuyết là phân số vô hạn, căn thức hoặc số mũ quá lớn/quá nhỏ (10^{-18}, 10^{-34}...), đề bài (\"content\") BẮT BUỘC ghi rõ hằng số vật lý cần dùng, đơn vị quy đổi hoặc đặt dạng $a \\times 10^{-n}$ (yêu cầu tìm $a$), kèm quy cách làm tròn (VD: \"làm tròn đến hàng phần mười/phần trăm\") sao cho đáp số cuối ≤ 4 ký tự.",
      resolvedFormat.shortAnswerCount > 1
        ? "- KHÓA TRẦN DẠNG ĐẾM MỆNH ĐỀ: Tối đa 1–2 câu dạng đếm mệnh đề đúng (4–6 phát biểu (1)–(6), đáp số nguyên); phần lớn còn lại ưu tiên bài toán định lượng tính toán."
        : "- Có thể dùng bài toán tính toán định lượng hoặc câu đếm số lượng mệnh đề đúng (đáp số nguyên).",
      "- Trong \"explanation\", trình bày từng bước giải trước khi chốt \"short_answers\" và chỉ làm tròn ở bước cuối cùng.",
      ...(isMatrixCourse
        ? [
            "- ĐẶC BIỆT (MÔN MA TRẬN KHÔNG MÁY TÍNH): mọi phép tính trong câu trả lời ngắn BẮT BUỘC tính được bằng tay gọn nhẹ ra số nguyên hoặc số thập phân đơn giản (như -1,5; 0,5; 2,5; 12).",
          ]
        : []),
    ];

    const hasCalculationFocus =
      profile === "chemistry" || profile === "math_it" || profile === "general";

    const coreRules =
      profile === "english"
        ? [
            "QUY TẮC CỐT LÕI CHỐNG ĐOÁN MÒ & CHUẨN ĐỀ TIẾNG ANH (BẮT BUỘC):",
            "- Cả 4 options phải có độ dài, từ loại và cấu trúc ngữ pháp tương đương nhau (chênh lệch ≤ 20–30%).",
            "- KHÔNG chêm chú thích, định nghĩa, dịch nghĩa trong ngoặc đơn (...) vào riêng đáp án đúng; đẩy 100% giải thích xuống \"explanation\".",
            "- CẤM phương án gộp (\"All of the above\", \"None of the above\", \"Both A and B\").",
            "- CẤM BẪY \"TỪ TUYỆT ĐỐI\" LÀM LỘ ĐÁP ÁN SAI (BẮT BUỘC): Tránh dùng các từ lộ liễu để tạo phương án sai: only, never, always, every, completely, solely, exclusively, merely (và chỉ, chỉ có, chỉ khi, không bao giờ, luôn luôn, mọi, tất cả, hoàn toàn, duy nhất, tuyệt đối). KHÔNG thêm từ tuyệt đối để biến câu đúng thành sai; cả 4 options phải có giọng điệu trung tính, cân xứng ngang nhau. Tự kiểm tra: nếu người không học bài chỉ cần lọc bỏ phương án chứa only/never/always/chỉ/không bao giờ đã đoán trúng đáp án → phải viết lại ngay phương án nhiễu đó.",
            "- KHÔNG copy nguyên văn cụm từ khóa trong câu dẫn/đoạn văn vào riêng đáp án đúng; diễn đạt lại (paraphrase) tương đương ở trình độ B1.",
            "- Tránh lặp cùng 1 vị trí \"correct_index\" nhiều câu liên tiếp; trình bày câu nhiều ý bằng \\n\\n tách câu dẫn và \\n cho từng ý.",
          ]
        : [
            ...(resolvedFormat.mcqCount > 0
              ? [
                  "QUY TẮC CỐT LÕI CHO CÂU 4 LỰA CHỌN (\"question_type\": \"mcq\"):",
                  "- Cả 4 phương án A, B, C, D tương đương về độ dài, văn phong và mức độ trừu tượng (chênh lệch ≤ 20–30%; ngoại trừ câu đếm số lượng hoặc tổ hợp ý).",
                  "- KHÔNG chêm giải thích, định nghĩa hay ví dụ trong ngoặc đơn (...) vào riêng đáp án đúng; đẩy 100% diễn giải xuống \"explanation\".",
                  "- CẤM phương án gộp (\"Tất cả đều đúng\", \"Cả A và B đều đúng\"); không copy từ khóa câu dẫn vào riêng đáp án đúng.",
                  `- CẤM BẪY "TỪ TUYỆT ĐỐI" LÀM LỘ ĐÁP ÁN SAI (BẮT BUỘC): Tránh dùng các từ lộ liễu để tạo phương án sai: chỉ, chỉ có, chỉ khi, không bao giờ, luôn luôn, mọi, tất cả, hoàn toàn, duy nhất, tuyệt đối (và tiếng Anh: only, never, always, every, completely, solely, exclusively, merely). TUYỆT ĐỐI KHÔNG dùng chiêu thêm chữ "chỉ", "luôn luôn", "không bao giờ"... để biến một phát biểu đúng thành phương án sai; cả 4 phương án A, B, C, D phải giữ giọng điệu học thuật trung tính, cân xứng ngang nhau và phương án nhiễu chỉ sai do nhầm cơ chế, ngược chiều nhân–quả, sai điều kiện áp dụng hoặc đánh tráo khái niệm/thuật ngữ.${profile === "math_it" || profile === "chemistry" ? " (Ngoại lệ duy nhất: từ đó thuộc nguyên văn định nghĩa/định lý chuẩn xác của môn Toán/Lý/Hóa)." : ""} Tự kiểm tra: nếu người không học bài chỉ cần lọc bỏ phương án có từ "chỉ / không bao giờ / hoàn toàn / only / never" đã đoán trúng đáp án → phải viết lại ngay phương án nhiễu đó.`,
                  hasCalculationFocus
                    ? "- Câu hỏi ≥ 2 vế ưu tiên phương án đối xứng 2x2; câu tính toán giữ cùng định dạng/đơn vị/số chữ số thập phân ở cả 4 phương án."
                    : "- Câu hỏi ≥ 2 vế ưu tiên thiết kế 4 phương án đối xứng 2x2 (VD: tăng–tăng, tăng–giảm, giảm–tăng, giảm–giảm).",
                  hasHardQuestions || purpose !== "learn_new"
                    ? "- Câu nhiều nhận định (4–6 phát biểu (1)–(6)): ưu tiên chọn tổ hợp ý trộn lẫn số lượng ý (1, 2, 3, 4 ý — CẤM ra 4 phương án cùng số lượng ý kiểu C(4,3)); giới hạn dạng đếm số lượng (\"Có bao nhiêu nhận định đúng/sai?\") tối đa ~10–15% tổng số câu MCQ và BẮT BUỘC đánh giá rõ từng ý \"(1) Đúng/Sai — ... (2) Đúng/Sai — ...\" rồi cộng tổng trong \"explanation\" trước khi chốt \"correct_index\"."
                    : "",
                  "- Với câu nhiều phát biểu (1)–(6) hoặc nhiều công thức, dùng \\n\\n tách câu dẫn, \\n cho mỗi ý và tách câu hỏi chốt xuống cuối.",
                  "- Tránh lặp cùng 1 vị trí \"correct_index\" nhiều câu liên tiếp.",
                  ...(isEducationPsych
                    ? [
                        "- ĐA DẠNG DẠNG CÂU PHẦN I TLGD HNUE (BẮT BUỘC):",
                        "  * Bổ sung dạng CÂU TRÍCH DẪN PHÁT BIỂU / QUAN ĐIỂM KINH ĐIỂN (VD: câu nói nổi tiếng của J. Watson, J. Piaget, L.X. Vưgotxki, \"Trẻ em không phải người lớn thu nhỏ lại\"...) yêu cầu xác định trường phái/học thuyết tâm lí hoặc chỉ ra hạt nhân hợp lí / sai lầm trong quan điểm đó.",
                        "  * Kết hợp hài hòa CÂU HỎI NGẮN GỌN TRỰC DIỆN (\"Đặc điểm nào không...\", \"Vì sao...\", \"Phản ánh đầy đủ nhất...\", \"Quy luật nào...\") với CÂU HỎI TÌNH HUỐNG SƯ PHẠM thực tế; giữ văn phong súc tích, đúng thuật ngữ giáo trình HNUE.",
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
                    : []),
                ].filter(Boolean)
              : []),
            ...(resolvedFormat.trueFalseCount > 0
              ? [
                  ...trueFalseRules,
                  ...(isEducationPsych &&
                  resolvedFormat.format === "mixed_gdpt_2025" &&
                  resolvedFormat.mcqCount >= 60 &&
                  fixedTfSubCount === 4
                    ? [
                        `- GHI CHÚ THANG ĐIỂM TLGD: Phần II gồm ${resolvedFormat.trueFalseCount} câu Đúng/Sai chuẩn 4 ý (a, b, c, d), mỗi ý chấm tuyến tính đều nhau (với cấu trúc 64 câu ABCD + 4 câu Đ/S 4 ý thì mỗi ý Đúng/Sai và mỗi câu MCQ đều tương đương 0,125 điểm).`,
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

    const instruction =
      task === "study_note"
        ? [
            `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseName}.`,
            "Hãy biên soạn bản TÓM TẮT LÝ THUYẾT & CÔNG THỨC TRỌNG TÂM cô đọng, chuẩn sư phạm đại học, tối ưu để sinh viên ôn thi trắc nghiệm nhanh và chính xác.",
            ...buildTopicDirectiveSection(topic, "study_note"),
            hasSource
              ? "BÁM SÁT TÀI LIỆU (BẮT BUỘC): Tổng hợp trung thực và đầy đủ từ tệp đính kèm/nội dung được cung cấp; ưu tiên kiến thức cốt lõi, định nghĩa, định lý, công thức, phản ứng, bảng số liệu bài tập và lập luận trong tài liệu (tránh sa đà trích dẫn cỡ mẫu khảo sát minh họa vụn vặt)."
              : "",
            ...getStudyNoteProfileSection(profile, courseName, bs, isStatisticsCourse),
            ...buildStudyNoteLanguageSection(language, profile, bs),
            "MINH HỌA TRỰC QUAN BẰNG CODE (KHUYẾN KHÍCH KHI CẦN):",
            profile === "chemistry"
              ? "- Cấu trúc phân tử Hóa học hữu cơ 2D: có thể nhúng block ```smiles (chỉ chứa duy nhất 1 chuỗi SMILES chuẩn, VD: CC(=O)O hoặc c1ccccc1) để hệ thống tự vẽ công thức cấu tạo 2D."
              : "",
            "- Sơ đồ tư duy (mindmap), Lưu đồ quy trình (flowchart TD/LR), Dòng thời gian (timeline) cho Triết học, Tâm lí học, Giáo dục học, Pháp luật, Tin học: ưu tiên dùng block ```mermaid (BẮT BUỘC bọc nhãn tiếng Việt có dấu/ngoặc trong dấu ngoặc kép, VD: A[\"Nhãn tiếng Việt\"]).",
            "- Biểu đồ số liệu (Thống kê, Hóa lý) & Đồ thị hàm số (Toán học): dùng block ```chart chứa JSON chuẩn (type: \"bar\" | \"line\" | \"pie\" với labels/series; hoặc type: \"function\" với xDomain/yDomain/functions: [{ expr, label }]).",
            "- Hình học phẳng, mạch điện, sơ đồ thí nghiệm, giản đồ năng lượng: có thể nhúng block ```svg gọn nhẹ có viewBox=\"0 0 360 220\" (hoặc tỉ lệ cân đối), dùng stroke=\"currentColor\" và fill=\"currentColor\" (kèm màu nhấn rõ như #ef4444, #3b82f6, #10b981) để hiển thị sắc nét trên cả Light lẫn Dark/GUTS mode (tuyệt đối không dùng <script> hay link ngoài).",
            "YÊU CẦU CẤU TRÚC & ĐỊNH DẠNG (BẮT BUỘC):",
            "- \"title\": Tiêu đề ngắn gọn, rõ chủ đề/chương của học phần.",
            "- \"summary\": 1–2 câu tóm tắt phạm vi kiến thức cốt lõi (hỗ trợ $...$ nếu cần).",
            `- "content": Văn bản Markdown chuẩn gồm các tiêu đề ## (## 1. ..., ## 2. ...), gạch đầu dòng ngắn gọn, bảng Markdown so sánh khi phù hợp, công thức rõ ràng, và cuối bài BẮT BUỘC có mục ${language === "en" ? "## Key Exam Focus & Common Pitfalls" : "## Điểm trọng tâm dễ ra thi"} liệt kê các bẫy/lưu ý dễ nhầm khi làm bài.`,
            "- TUYỆT ĐỐI KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end] vào tiêu đề, mô tả hay nội dung.",
          ]
            .filter(Boolean)
            .join("\n")
        : [
            `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseName}.`,
            profile === "english"
              ? englishBreakdown
                ? `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng theo form Cambridge B1 Preliminary PET) gồm: ${englishBreakdown}.`
                : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng) theo form Cambridge B1 Preliminary (PET).`
              : resolvedFormat.format === "true_false_only"
                ? `Hãy biên soạn đúng ${resolvedFormat.trueFalseCount} câu hỏi TRẮC NGHIỆM ĐÚNG / SAI (${
                    isEducationPsych
                      ? `chuẩn TLGD HNUE, mỗi câu gồm 1 tình huống/ngữ cảnh và ${tfSubRangeText}`
                      : "chuẩn GDPT 2025, mỗi câu gồm 1 câu dẫn ngữ cảnh và 4 ý độc lập a, b, c, d"
                  }) bằng tiếng Việt học thuật chuẩn xác.`
                : resolvedFormat.format === "short_answer_only"
                  ? `Hãy biên soạn đúng ${resolvedFormat.shortAnswerCount} câu hỏi TRẮC NGHIỆM TRẢ LỜI NGẮN ("question_type": "short_answer" — chuẩn GDPT 2025–2026, đáp số là số nguyên hoặc số thập phân tối đa 4 ký tự, không phân số hay đơn vị) bằng tiếng Việt học thuật chuẩn xác.`
                  : resolvedFormat.format === "mixed_gdpt_2025"
                    ? `Hãy biên soạn đề thi kết hợp gồm ĐÚNG ${effectiveCount} CÂU theo đúng thứ tự bắt buộc: ${mixedPartDescriptions.join(", ")}.`
                    : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng, "question_type": "mcq") bằng tiếng Việt học thuật chuẩn xác.`,
            ...buildTopicDirectiveSection(topic, "quiz"),
            batchInstruction ? `PHẠM VI LƯỢT SINH ĐỀ NÀY: ${batchInstruction}` : "",
            buildDifficultyPromptLine(difficulty, effectiveCount, body.customDifficultyRatios),
            ...buildPurposePromptSection(purpose),
            ...buildLanguagePromptSection(language, profile, bs),
            hasSource
              ? "BÁM SÁT TÀI LIỆU: Tôn trọng phạm vi tài liệu/đề cương đính kèm, KHÔNG tự ý ra thêm các mục đã được tinh giản trong tài liệu; không hỏi cỡ mẫu khảo sát vụn vặt và CẤM cụm tự quy chiếu như \"theo tài liệu/bảng trên\"."
              : "NGUỒN KIẾN THỨC: Biên soạn chuẩn xác theo giáo trình đại học của học phần và chủ đề trên.",
            `- RÀO CHẮN TRÍCH DẪN, PASSAGE & XỬ LÝ HÌNH VẼ KHI ĐỌC PDF/ẢNH: Chỉ đặt trong ngoặc kép "..." khi chắc chắn nguyên văn từ tài liệu (nếu diễn giải lại ý thì dùng "Theo quan điểm của..."); nếu dùng chung "passage", mỗi câu vẫn phải độc lập hoàn toàn về đáp án (không phụ thuộc kết quả của câu khác khi trộn). CẤM hỏi dựa vào hình bên ngoài không có trong đề; khi tài liệu có hình vẽ/công thức/bảng cần giữ lại trong "content" hoặc "passage", xử lý theo 4 quy tắc bắt buộc sau:`,
            `  1) Bảng dữ kiện / Phổ / Output thống kê: Chuyển thẳng sang Bảng Markdown trong "passage" hoặc "content".`,
            `  2) Công thức cấu tạo Hóa học 2D: Chuyển sang block \`\`\`smiles (chỉ chứa duy nhất 1 chuỗi SMILES chuẩn, VD: CC(=O)O hoặc c1ccccc1); TUYỆT ĐỐI KHÔNG tự vẽ phân tử bằng SVG thủ công.`,
            `  3) Sơ đồ tư duy, Lưu đồ quy trình, Dòng thời gian (Triết học, Tâm lí học, Giáo dục học, Pháp luật, Tin học): Dùng block \`\`\`mermaid (flowchart TD/LR, mindmap, timeline); BẮT BUỘC bọc mọi nhãn tiếng Việt có dấu hoặc ngoặc trong dấu ngoặc kép (VD: A["Khái niệm nền"]), và escape \\" và \\n đúng chuẩn JSON.`,
            `  4) Biểu đồ số liệu (Thống kê MATH137, Hóa lý) & Đồ thị hàm số (Toán học): Dùng block \`\`\`chart chứa JSON chuẩn: {"type":"bar"|"line"|"pie","title":"...","xLabel":"...","yLabel":"...","labels":["..."],"series":[{"name":"...","values":[1,2]}]} hoặc {"type":"function","title":"...","xDomain":[-5,5],"yDomain":[-5,5],"functions":[{"expr":"x^2 - 2*x","label":"y = x² - 2x"}]} (escape \\" và \\n trong chuỗi JSON).`,
            `  5) Hình học phẳng, Mạch điện, Sơ đồ thí nghiệm Vật lý/Hóa học: Có thể vẽ lại bằng block \`\`\`svg với quy tắc bắt buộc: luôn có viewBox="0 0 360 220" (hoặc tỉ lệ cân đối tương đương, không đặt kích thước px quá lớn); dùng stroke="currentColor" và fill="currentColor" cho nét vẽ và nhãn chữ chính (có thể dùng màu nhấn rõ như #ef4444, #3b82f6, #10b981) để hiển thị rõ trên cả Light lẫn Dark/GUTS mode; escape đầy đủ \\" và \\n trong chuỗi JSON để không vỡ JSON.parse() (không dùng <script> hay link ngoài).`,
            `  4) Hình quá phức tạp (ảnh giải phẫu, bản đồ, máy móc, phổ phức tạp không thể vẽ SVG chuẩn): TUYỆT ĐỐI KHÔNG tự bịa SVG xấu — hãy đặt thêm "needs_image": true và "image_hint": "Mô tả ngắn hình cần dán (VD: Cần ảnh đồ thị câu 12 trong PDF)" trong object câu hỏi đó.`,
            "- KHÔNG chèn thẻ [cite...], [cite_start], [cite_end].",
            "- BẮT BUỘC VỚI MỌI CÂU TOÁN / TÍNH TOÁN (CẢ LÝ THUYẾT CÓ SỐ LIỆU): Phải tự thiết kế ngược từ đáp án đúng và tính nháp kiểm tra xong 100% TRƯỚC khi viết \"content\"; đảm bảo đề bài trong \"content\" khớp tuyệt đối từng con số, giả thiết với phép tính trong \"explanation\" và đáp án cuối cùng.",
            "- CẤM TUYỆT ĐỐI đưa lời độc thoại nội tâm, phân vân hay tự sửa đề vào \"explanation\" (cấm các cụm kiểu \"Ồ khoan\", \"khoan đã\", \"Wait\", \"Let me fix\", \"sửa đề\", \"đổi dữ kiện\", \"thay đổi dữ kiện\", \"tốt nhất thay...\", \"kiểm tra lại...\", \"correct_index\"). \"explanation\" CHỈ ĐƯỢC chứa lời giải cuối cùng sạch sẽ, mạch lạc và khớp 100% với đáp án.",
            ...getProfilePromptSection(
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
            ...coreRules,
            "KIỂM TRA CUỐI TRƯỚC KHI XUẤT JSON: rà lại mọi phương án sai của câu MCQ — nếu có từ tuyệt đối lộ liễu (chỉ, hoàn toàn, duy nhất, luôn luôn, không bao giờ, mọi, tất cả) không thuộc nguyên văn định nghĩa, BẮT BUỘC viết lại phương án sai đó ngay bằng lỗi sai cơ chế/khái niệm tự nhiên.",
          ]
            .filter(Boolean)
            .join("\n");

    const activeResponseSchema = task === "study_note" ? STUDY_NOTE_RESPONSE_SCHEMA : RESPONSE_SCHEMA;

    const fileNote =
      binaryFiles.length > 0
        ? `\nCác tệp đính kèm (${binaryFiles.length} tệp): ${binaryFiles.map((f, i) => f.name || `Tệp ${i + 1}`).join(", ")}`
        : "";

    const parts: Array<Record<string, unknown>> = [
      {
        text: `${instruction}${fileNote}\n\nTài liệu:\n${textContent.trim() || "Hãy đọc kỹ toàn bộ nội dung trong các tệp đính kèm."}`,
      },
    ];

    for (const f of binaryFiles) {
      parts.push({ inline_data: { mime_type: f.mimeType, data: f.base64 } });
    }

    let lastStatus = 502;
    let lastError = "Không thể kết nối tới Gemini API.";

    for (let keyIdx = 0; keyIdx < keysToTry.length; keyIdx++) {
      const apiKey = keysToTry[keyIdx];
      const hasMoreKeys = keyIdx < keysToTry.length - 1;

      for (const model of GEMINI_MODELS) {
        const elapsed = Date.now() - requestStartedAt;
        const remaining = TOTAL_WALL_BUDGET_MS - elapsed;
        if (remaining < 8_000) {
          return new Response(
            JSON.stringify({ error: TIMEOUT_FRIENDLY_ERROR }),
            { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        const timeoutMs = Math.min(PER_MODEL_TIMEOUT_MS, remaining);
        const controller = new AbortController();
        const timerId = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const urls = getGenerateContentUrls(apiKey, model);
          let res: Response | null = null;
          let errText = "";

          for (let uIdx = 0; uIdx < urls.length; uIdx++) {
            const candidateRes = await fetch(urls[uIdx], {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({
                contents: [{ role: "user", parts }],
                generationConfig: {
                  temperature: 0.35,
                  maxOutputTokens: task !== "study_note" && effectiveCount >= 50 ? 65536 : 16384,
                  responseMimeType: "application/json",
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
                (errText.includes("API_KEY_INVALID") || errText.includes("API key not valid")));

            if (isEndpointAuthError && uIdx < urls.length - 1) {
              continue; // thử endpoint dự phòng (AI Studio <-> Vertex Express)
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
                (errText.includes("API_KEY_INVALID") || errText.includes("API key not valid")));

            if (isInvalidKey) {
              if (!usingServerPool) {
                return new Response(
                  JSON.stringify({
                    error:
                      "Gemini API Key cá nhân trong Cài đặt không hợp lệ hoặc không có quyền truy cập. Hãy kiểm tra lại hoặc xóa trống để dùng AI chung.",
                  }),
                  { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
                );
              }
              lastStatus = status;
              lastError = `Key #${keyIdx + 1} không hợp lệ/bị từ chối (${status}).`;
              break; // chuyển ngay sang key kế tiếp trong bể
            }

            if (status === 429) {
              lastStatus = 429;
              lastError = `Key #${keyIdx + 1} / ${model} chạm giới hạn tốc độ hoặc quota (429).`;
              if (hasMoreKeys) {
                break; // chuyển ngay sang key kế tiếp trong bể
              }
              continue; // key cuối cùng: thử model dự phòng tiếp theo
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
            return new Response(JSON.stringify({ ...parsed, model }), {
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          } catch {
            return new Response(outText, {
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        } catch (fetchErr) {
          const isAbort =
            fetchErr instanceof DOMException
              ? fetchErr.name === "AbortError"
              : String(fetchErr).includes("AbortError");
          if (isAbort) {
            lastStatus = 504;
            lastError = `Model ${model} quá thời gian phản hồi (${Math.round(timeoutMs / 1000)}s).`;
            if (Date.now() - requestStartedAt >= TOTAL_WALL_BUDGET_MS - 8_000) {
              return new Response(
                JSON.stringify({ error: TIMEOUT_FRIENDLY_ERROR }),
                { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } },
              );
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
        ? TIMEOUT_FRIENDLY_ERROR
        : lastStatus === 429
          ? "Các Gemini API Key dùng chung hiện đang chạm giới hạn lượt gọi (429). Vui lòng thử lại sau ít phút, nhập API Key cá nhân trong Cài đặt hoặc dùng tab Copy Prompt."
          : `Đã thử ${keysToTry.length} key và fallback (${GEMINI_MODELS.join(" -> ")}) nhưng Gemini đều báo lỗi: ${lastError}`;

    return new Response(
      JSON.stringify({ error: friendlyPoolError }),
      {
        status: lastStatus === 504 ? 504 : lastStatus === 429 ? 429 : 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Lỗi xử lý Edge Function" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
