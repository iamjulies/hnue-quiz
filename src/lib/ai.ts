import { supabase } from './supabase';
import type { Difficulty, DraftQuestion } from '../types/database';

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

export interface GenerateQuizParams {
  courseName: string;
  courseCode?: string;
  courseCategory?: string;
  topic: string;
  textContent?: string;
  files?: AttachedBinaryFile[];
  attachedFileNames?: string[];
  /** Legacy single-file fields kept for compatibility */
  fileBase64?: string;
  fileMimeType?: string;
  questionCount: number;
  difficulty: 'mixed' | Difficulty;
}

const DIFFICULTY_LABELS: Record<'mixed' | Difficulty, string> = {
  mixed: 'Phân bố đa dạng (30% dễ, 50% trung bình, 20% vận dụng/khó)',
  easy: 'Cơ bản / Nhận biết - Thông hiểu',
  medium: 'Trung bình / Vận dụng',
  hard: 'Nâng cao / Vận dụng cao (bài toán tính toán, cơ chế phức tạp)',
};

const CHEM_COURSE_TOPIC_REGEX =
  /\bchem(?:istry)?\b|h[oó]a\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử]|ch[aấ]t|tr[iị])|ho[aá]\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử])|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|hidrocacbon|hydrocarbon|c[aâ]n\s*b[aằ]ng\s*ion|ph[aâ]n\s*t[ií]ch\s*th[eể]\s*t[ií]ch|ph[aâ]n\s*t[ií]ch\s*c[oô]ng\s*c[uụ]|th\s*ph[aâ]n\s*t[ií]ch|th\s*h[uữ]u\s*c[oơ]|pp\s*ph[oổ]|c[aấ]u\s*tr[uú]c\s*ho[aá]\s*h[oọ]c|c[aấ]u\s*tr[uú]c\s*h[oó]a\s*h[oọ]c|khtn|khoa\s*h[oọ]c\s*t[uự]\s*nhi[eê]n|đ[iị][eệ]n\s*ho[aá]|đ[iị][eệ]n\s*h[oó]a|nhi[eệ]t\s*đ[oộ]ng|đ[oộ]ng\s*h[oó]a|l[uư][oợ]ng\s*t[uử]|iupac/i;

const CHEM_TEXT_REGEX =
  /\\ce\{|h[oó]a\s*h[oọ]c|ho[aá]\s*h[oọ]c|nguy[eê]n\s*t[oố]\s*h[oó]a|ph[aả]n\s*[uứ]ng\s*h[oó]a|li[eê]n\s*k[eế]t\s*h[oó]a|c[aâ]n\s*b[aằ]ng\s*h[oó]a|h[oó]a\s*tr[iị]|h[oó]a\s*ch[aấ]t|chu[aẩ]n\s*đ[oộ]|hiđrocacbon|hidrocacbon|axit\s+cacboxylic|acid\s+carboxylic|iupac|\bpka\b|\bpkb\b|\bmol\/l\b/i;

const ENGLISH_COURSE_TOPIC_REGEX =
  /ti[eế]ng\s*anh|\benglish\b|\bcambridge\b|\bpet\b|\bb1\b/i;

export function isEnglishContext(params: {
  courseName?: string;
  courseCode?: string;
  courseCategory?: string;
  topic?: string;
}): boolean {
  if (params.courseCode && /^ENGL/i.test(params.courseCode.trim())) return true;
  const headerText = `${params.courseName || ''} ${params.topic || ''}`;
  return ENGLISH_COURSE_TOPIC_REGEX.test(headerText);
}

export function isChemistryContext(params: {
  courseName?: string;
  courseCode?: string;
  courseCategory?: string;
  topic?: string;
  textContent?: string;
}): boolean {
  if (isEnglishContext(params)) return false;
  if (params.courseCategory === 'Chuyên ngành Hóa học') return true;
  if (params.courseCode && /^CHEM/i.test(params.courseCode.trim())) return true;
  const headerText = `${params.courseName || ''} ${params.topic || ''}`;
  if (CHEM_COURSE_TOPIC_REGEX.test(headerText)) return true;
  if (params.textContent && CHEM_TEXT_REGEX.test(params.textContent.slice(0, 6000))) return true;
  return false;
}

export function buildQuizSystemInstruction(params: GenerateQuizParams): string {
  const hasSourceMaterial =
    Boolean(params.textContent?.trim()) ||
    Boolean(params.files?.length) ||
    Boolean(params.attachedFileNames?.length) ||
    Boolean(params.fileBase64);

  const courseLabel = params.courseName?.trim() || 'Học phần đại học';
  const isEnglish = isEnglishContext(params);
  const isChem = !isEnglish && isChemistryContext(params);

  const lines = [
    `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseLabel}.`,
    isEnglish
      ? `Hãy biên soạn đúng ${params.questionCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng) theo form chuẩn Cambridge B1 Preliminary (PET) / Destination B1:`
      : `Hãy biên soạn đúng ${params.questionCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng) bằng tiếng Việt học thuật chuẩn xác (riêng học phần ngoại ngữ có thể viết câu hỏi/đáp án bằng ngoại ngữ tương ứng kèm giải thích rõ ràng).`,
    isEnglish
      ? '- Toàn bộ đoạn văn đọc hiểu ("passage", nếu có), câu hỏi ("content") và 4 phương án lựa chọn ("options") BẮT BUỘC viết bằng TIẾNG ANH chuẩn học thuật, tự nhiên (trình độ A2–B1).'
      : '',
    isEnglish
      ? '- Riêng trường giải thích ("explanation") BẮT BUỘC viết bằng TIẾNG VIỆT rõ ràng, chi tiết: chỉ rõ cấu trúc ngữ pháp, collocation/từ vựng hoặc trích dẫn câu chứa thông tin trong đoạn văn.'
      : '',
    params.topic ? `Chủ đề trọng tâm: ${params.topic}.` : '',
    `Mức độ: ${DIFFICULTY_LABELS[params.difficulty]}.`,
    hasSourceMaterial
      ? 'NGUYÊN TẮC BÁM SÁT TÀI LIỆU (BẮT BUỘC): Phải bám sát tuyệt đối nội dung trong các tài liệu đính kèm và văn bản được cung cấp; ưu tiên số liệu, định nghĩa, định lý, phản ứng và lập luận có trong tài liệu. Không tự bịa kiến thức ngoài luồng hoặc mâu thuẫn với nội dung tài liệu đã nêu.'
      : '',
  ];

  if (isChem) {
    lines.push(
      'QUY TẮC DANH PHÁP HÓA HỌC (BẮT BUỘC):',
      '- Sử dụng danh pháp IUPAC chuẩn quốc tế theo Chương trình GDPT 2018 và giáo trình Hóa học hiện hành (VD: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, nitrogen, benzene, ethanal...). TUYỆT ĐỐI KHÔNG dùng tên phiên âm cũ như "axit axetic", "axeton", "kali pemanganat", "sắt(II) sunfat", "đồng", "oxi", "hiđro", "benzen".',
    );
  } else if (isEnglish) {
    lines.push(
      'ĐỊNH DẠNG BÀI TẬP CHUẨN CAMBRIDGE PET / DESTINATION B1 (BẮT BUỘC):',
      '- Kết hợp đa dạng các dạng chuẩn A2–B1: Reading Comprehension (đọc hiểu đoạn văn ngắn, email, bài báo ~120–250 từ), Cloze Gap-fill (đoạn văn có chỗ trống đánh số (1), (2), (3)... để chọn từ điền vào chỗ trống), Vocabulary/Collocations và Grammar in Context.',
      '- QUY TẮC ĐOẠN VĂN DÙNG CHUNG ("passage"): Khi nhiều câu hỏi liên tiếp (thường 3–5 câu) cùng khai thác MỘT bài đọc hiểu hoặc MỘT bài Cloze Gap-fill, BẮT BUỘC gán nguyên văn đoạn văn đó (giống hệt nhau từng ký tự giữa các câu trong nhóm) vào trường "passage" của từng câu trong nhóm, và đặt câu hỏi hoặc vị trí chỗ trống vào "content" (VD: "Question (1): Choose the word that best fits blank (1)." hoặc "What is the main purpose of the text?"). Với câu hỏi ngữ pháp/từ vựng đơn lẻ không cần ngữ cảnh đoạn văn thì để "passage": "".',
    );
  } else {
    lines.push(
      'NGỮ CẢNH CHUYÊN NGÀNH (BẮT BUỘC):',
      `- Giữ đúng văn phong, hệ khái niệm và kiến thức học thuật chuẩn của học phần "${courseLabel}". TUYỆT ĐỐI KHÔNG tự ý chèn ví dụ, thuật ngữ hay phương án nhiễu của môn Hóa học vào câu hỏi.`,
      '- Nếu có nhóm câu hỏi đọc hiểu/tình huống dùng chung 1 đoạn văn bản ngữ cảnh, đặt nguyên văn đoạn văn dùng chung vào trường "passage" (giống nhau giữa các câu thuộc nhóm); câu hỏi đơn lẻ thì để "passage": "".',
    );
  }

  lines.push(
    'QUY TẮC THIẾT KẾ 4 PHƯƠNG ÁN TRẮC NGHIỆM CHỐNG ĐOÁN MÒ & CHUẨN SƯ PHẠM (BẮT BUỘC):',
    '- Độ dài, văn phong và cấu trúc ngữ pháp của cả 4 phương án A, B, C, D PHẢI tương đương nhau (chênh lệch độ dài giữa các phương án không quá 20–30%).',
    '- TUYỆT ĐỐI KHÔNG viết đáp án đúng dài hơn hoặc chi tiết hơn hẳn 3 phương án nhiễu; không nhồi lời giải thích hay mệnh đề phụ chứng minh vào trong nội dung phương án (mọi giải thích chỉ đặt ở trường "explanation").',
    '- CẤM TUYỆT ĐỐI dùng các phương án gộp hoặc phụ thuộc thứ tự như "Tất cả đều đúng", "Tất cả đều sai", "Cả A và B đều đúng", "Cả B và C...", "Không có phương án nào đúng" (để tương thích hoàn toàn khi hệ thống trộn thứ tự đáp án).',
    '- KHÔNG lạm dụng các từ tuyệt đối ("luôn luôn", "tất cả", "duy nhất", "mọi", "không bao giờ", "hoàn toàn") làm dấu hiệu nhận biết phương án nhiễu; nếu cần đánh giá tính khái quát, phải cài đặt cân đối về ngữ khí giữa các lựa chọn.',
    '- KHÔNG copy nguyên văn cụm từ khóa đặc trưng ở câu dẫn vào riêng đáp án đúng; hãy diễn đạt lại (paraphrase) theo bản chất khoa học hoặc dùng từ khóa tương đương xuất hiện đồng đều ở nhiều phương án để chống chọn theo mặt chữ.',
    '- Khi câu hỏi có 2 vế hoặc 2 yếu tố trở lên, ưu tiên thiết kế 4 phương án theo ma trận đối xứng 2x2 (VD: tăng–tăng, tăng–giảm, giảm–tăng, giảm–giảm; hoặc đúng–đúng, đúng–sai, sai–đúng, sai–sai) để tránh loại trừ 1 chiều.',
    '- Với câu hỏi lý thuyết tổng hợp, có thể xen kẽ dạng cho 4 nhận định đánh số (1), (2), (3), (4) trong câu dẫn rồi hỏi số lượng nhận định đúng hoặc tổ hợp các nhận định đúng (VD: "(1), (3)"), nhưng chỉ dùng tối đa khoảng 20% tổng số câu hỏi và giữ độ khó vừa sức, rõ ràng, chuẩn ra đề ĐH / Bộ GD&ĐT.',
    isChem
      ? '- Với câu tính toán và bài tập định lượng, tạo 3 phương án nhiễu từ các lỗi sai thực tế phổ biến (quên đổi đơn vị, nhầm hệ số cân bằng/tỉ lệ mol, ngược dấu nhiệt động học ΔH/ΔG/ΔS, tính theo chất dư thay vì chất hết) và BẮT BUỘC giữ đồng nhất định dạng biểu diễn, đơn vị và số chữ số thập phân ở cả 4 phương án.'
      : '- Với câu tính toán hoặc định lượng (nếu có), tạo 3 phương án nhiễu từ các lỗi sai phổ biến (quên đổi đơn vị, nhầm hệ số, ngược dấu, sai công thức biến đổi) và BẮT BUỘC giữ đồng nhất định dạng biểu diễn, đơn vị và số chữ số thập phân ở cả 4 phương án.',
    isChem
      ? '- Các phương án nhiễu lý thuyết phải hợp lý về mặt khoa học (nhầm cơ chế phản ứng, nhầm xu hướng biến thiên tính chất, nhầm danh pháp IUPAC) nhưng vừa sức, không đánh đố vụn vặt.'
      : '- Các phương án nhiễu lý thuyết phải hợp lý về mặt học thuật của đúng chuyên ngành (dựa trên lỗi tư duy hoặc khái niệm dễ nhầm lẫn của người học) nhưng vừa sức, không đánh đố vụn vặt.',
    '- Phân bố ngẫu nhiên "correct_index" đều giữa 0, 1, 2, 3 trong toàn bộ bộ câu hỏi (không dồn đáp án đúng vào một vị trí cố định).',
  );

  if (isChem) {
    lines.push(
      'QUY TẮC HIỂN THỊ CÔNG THỨC (BẮT BUỘC):',
      '- Mọi công thức hóa học, ion, phương trình phản ứng BẮT BUỘC dùng gói mhchem dạng $\\ce{...}$ (hoặc $$\\ce{...}$$ cho phương trình đứng riêng 1 dòng). Ví dụ: $\\ce{H2SO4}$, $\\ce{CH3COOH + H2O <=> CH3COO- + H3O+}$, $\\ce{2KMnO4 + 16HCl -> 2KCl + 2MnCl2 + 5Cl2 ^ + 8H2O}$.',
      '- Mọi công thức toán học, nhiệt động học, hằng số cân bằng dùng LaTeX chuẩn trong $...$ hoặc $$...$$. Ví dụ: $\\Delta G^\\circ = \\Delta H^\\circ - T\\Delta S^\\circ$, $K_a = 1.8 \\times 10^{-5}$.',
    );
  } else {
    lines.push(
      'QUY TẮC HIỂN THỊ CÔNG THỨC (NẾU CÓ):',
      '- Chỉ khi nội dung có công thức Toán học, Thống kê hoặc ký hiệu kỹ thuật thì dùng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\frac{a}{b}$, $\\int_a^b f(x)\\,dx$, $\\sigma^2$). Các câu hỏi lý thuyết thuần văn bản thì trình bày tiếng Việt mạch lạc, không lạm dụng LaTeX không cần thiết.',
    );
  }

  lines.push(
    '- KHÔNG đặt tiền tố "A. ", "B. ", "C. ", "D. " vào nội dung từng option.',
    '- Mỗi câu hỏi phải có phần "explanation" giải thích rõ bản chất kiến thức hoặc các bước giải.',
    'Trả về JSON hợp lệ theo schema được yêu cầu.',
  );

  return lines.filter(Boolean).join('\n');
}

export function buildCopyPastePrompt(params: GenerateQuizParams): string {
  const fileNames = params.attachedFileNames?.filter(Boolean) || [];
  const isChem = isChemistryContext(params);
  const fileSection =
    fileNames.length > 0
      ? `\nTỆP ĐÍNH KÈM KÈM THEO (Người dùng sẽ tải các tệp này cùng prompt):\n${fileNames
          .map((n, i) => `${i + 1}. ${n}`)
          .join('\n')}\n`
      : '';

  const latexRule = isChem
    ? '- Trong mọi chuỗi JSON, BẮT BUỘC dùng dấu gạch chéo kép \\\\ cho toàn bộ lệnh LaTeX và Hóa học (VD: "$\\\\ce{H2SO4}$", "$$\\\\Delta G^\\\\circ = \\\\Delta H^\\\\circ - T\\\\Delta S^\\\\circ$$", "\\\\frac{a}{b}", "\\\\text{kJ}") để JSON hợp lệ 100%, không bị lỗi escape.'
    : '- Nếu câu hỏi/đáp án có công thức Toán hoặc Thống kê dùng LaTeX, BẮT BUỘC dùng dấu gạch chéo kép \\\\ trong chuỗi JSON (VD: "\\\\frac{a}{b}", "\\\\sigma^2", "$$\\\\sum_{i=1}^n x_i$$") để JSON hợp lệ 100%, không bị lỗi escape.';

  const isEnglish = isEnglishContext(params);
  const contentSample = isChem
    ? 'Nội dung câu hỏi (dùng $\\\\ce{...}$ và LaTeX $...$ với dấu gạch chéo kép)'
    : isEnglish
      ? 'English question stem (e.g., What does the writer say about... or Question (1))'
      : 'Nội dung câu hỏi chuẩn học phần (nếu có công thức LaTeX thì dùng dấu gạch chéo kép \\\\)';

  return `${buildQuizSystemInstruction(params)}

YÊU CẦU ĐỊNH DẠNG ĐẦU RA JSON (BẮT BUỘC TUÂN THỦ):
- Xuất TOÀN BỘ kết quả vào DUY NHẤT 1 khối code block \`\`\`json ... \`\`\` (KHÔNG thêm bất kỳ lời chào, giải thích hay văn bản nào bên ngoài khối code block).
${latexRule}

Mẫu cấu trúc JSON:
\`\`\`json
[
  {
    "passage": "",
    "content": "${contentSample}",
    "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
    "correct_index": 0,
    "explanation": "Giải thích chi tiết đáp án đúng bằng tiếng Việt",
    "difficulty": "easy"
  }
]
\`\`\`
${fileSection}
NỘI DUNG TÀI LIỆU THAM KHẢO:
${
  params.textContent?.trim() ||
  (fileNames.length > 0
    ? '(Hãy đọc kỹ toàn bộ nội dung trong các tệp PDF/Ảnh được tải lên kèm theo prompt này để biên soạn câu hỏi.)'
    : '(Hãy tạo câu hỏi chuẩn giáo trình đại học về chủ đề trên)')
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
          if (parsed && (parsed.content || parsed.question) && Array.isArray(parsed.options)) {
            objects.push(parsed);
          }
        } catch {
          try {
            const repaired = JSON.parse(repairMalformedJson(snippet)) as Record<string, unknown>;
            if (repaired && (repaired.content || repaired.question) && Array.isArray(repaired.options)) {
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
    const content = String(obj.content ?? obj.question ?? '').trim();
    const rawOptions = Array.isArray(obj.options) ? obj.options.map((o) => String(o).trim()) : [];
    while (rawOptions.length < 4) rawOptions.push(`Phương án ${rawOptions.length + 1}`);
    const options: [string, string, string, string] = [
      stripOptionPrefix(rawOptions[0]),
      stripOptionPrefix(rawOptions[1]),
      stripOptionPrefix(rawOptions[2]),
      stripOptionPrefix(rawOptions[3]),
    ];

    let correctIdx = Number(obj.correct_index ?? obj.correctIndex ?? 0);
    if (!Number.isInteger(correctIdx) || correctIdx < 0 || correctIdx > 3) {
      correctIdx = 0;
    }

    const diffRaw = String(obj.difficulty ?? 'medium').toLowerCase();
    const difficulty: Difficulty =
      diffRaw === 'easy' || diffRaw === 'hard' || diffRaw === 'medium' ? diffRaw : 'medium';

    return {
      tempId: `q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      passage: typeof obj.passage === 'string' ? obj.passage.trim() : '',
      content: content || `Câu hỏi ${idx + 1}`,
      options,
      correct_index: correctIdx,
      explanation: String(obj.explanation ?? '').trim(),
      difficulty,
    };
  });
}

function stripOptionPrefix(text: string): string {
  return text.replace(/^[A-Da-d][.)]\s+/, '').trim();
}

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          passage: { type: 'STRING' },
          content: { type: 'STRING' },
          options: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          correct_index: { type: 'INTEGER' },
          explanation: { type: 'STRING' },
          difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] },
        },
        required: ['content', 'options', 'correct_index', 'explanation', 'difficulty'],
      },
    },
  },
  required: ['questions'],
};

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

async function callGeminiDirect(
  params: GenerateQuizParams,
  rawApiKey: string,
): Promise<{ questions: DraftQuestion[]; model: string }> {
  const apiKey = sanitizeApiKey(rawApiKey);
  if (!apiKey.startsWith('AIza')) {
    throw new Error(
      'Gemini API Key cá nhân không đúng định dạng (key chuẩn của Google AI Studio luôn bắt đầu bằng "AIza..."). Hãy mở Cài đặt để kiểm tra lại hoặc xóa trống để dùng AI chung.',
    );
  }

  const binaryFiles: AttachedBinaryFile[] = [];
  if (params.files?.length) {
    binaryFiles.push(...params.files);
  } else if (params.fileBase64 && params.fileMimeType) {
    binaryFiles.push({ mimeType: params.fileMimeType, base64: params.fileBase64 });
  }

  const fileListNote =
    binaryFiles.length > 0
      ? `\nCác tệp đính kèm (${binaryFiles.length} tệp): ${binaryFiles
          .map((f, i) => f.name || `Tệp ${i + 1}`)
          .join(', ')}`
      : '';

  const parts: Array<Record<string, unknown>> = [
    {
      text: `${buildQuizSystemInstruction(params)}${fileListNote}\n\nTài liệu / Nội dung:\n${
        params.textContent?.trim() || 'Hãy bám sát toàn bộ nội dung trong các tệp đính kèm.'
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
              responseMimeType: 'application/json',
              responseSchema: GEMINI_RESPONSE_SCHEMA,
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
        lastError = `Model ${model} không trả về nội dung câu hỏi.`;
        continue;
      }

      const questions = parseQuestionsFromRawJson(text);
      return { questions, model };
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

export async function generateQuizWithAI(
  params: GenerateQuizParams,
): Promise<{ questions: DraftQuestion[]; source: 'personal-key' | 'shared-edge'; model?: string }> {
  const personalKey = getPersonalGeminiKey();
  if (personalKey) {
    const { questions, model } = await callGeminiDirect(params, personalKey);
    return { questions, source: 'personal-key', model };
  }

  const { data, error } = await supabase.functions.invoke('generate-quiz', {
    body: params,
  });

  if (error) {
    const realMessage = await extractInvokeErrorMessage(error);
    throw new Error(realMessage);
  }

  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String(data.error));
  }

  const modelUsed =
    data && typeof data === 'object' && 'model' in data && typeof (data as { model?: unknown }).model === 'string'
      ? (data as { model: string }).model
      : undefined;

  const rawText = typeof data === 'string' ? data : JSON.stringify(data);
  const questions = parseQuestionsFromRawJson(rawText);
  return { questions, source: 'shared-edge', model: modelUsed };
}
