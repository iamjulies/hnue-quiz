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

export function buildQuizSystemInstruction(params: GenerateQuizParams): string {
  const hasSourceMaterial =
    Boolean(params.textContent?.trim()) ||
    Boolean(params.files?.length) ||
    Boolean(params.attachedFileNames?.length) ||
    Boolean(params.fileBase64);

  return [
    'Bạn là giảng viên Khoa Hóa học, Trường Đại học Sư phạm Hà Nội (HNUE).',
    `Hãy biên soạn đúng ${params.questionCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng) bằng tiếng Việt học thuật chuẩn xác.`,
    `Học phần: ${params.courseName || 'Hóa học'}.`,
    params.topic ? `Chủ đề trọng tâm: ${params.topic}.` : '',
    `Mức độ: ${DIFFICULTY_LABELS[params.difficulty]}.`,
    hasSourceMaterial
      ? 'NGUYÊN TẮC BÁM SÁT TÀI LIỆU (BẮT BUỘC): Phải bám sát tuyệt đối nội dung trong các tài liệu đính kèm và văn bản được cung cấp; ưu tiên phản ứng, số liệu, hằng số, định nghĩa và lập luận có trong tài liệu. Không tự bịa kiến thức ngoài luồng hoặc mâu thuẫn với nội dung tài liệu đã nêu.'
      : '',
    'QUY TẮC DANH PHÁP HÓA HỌC (BẮT BUỘC):',
    '- Sử dụng danh pháp IUPAC chuẩn quốc tế theo Chương trình GDPT 2018 và giáo trình Hóa học hiện hành (VD: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, nitrogen, benzene, ethanal...). TUYỆT ĐỐI KHÔNG dùng tên phiên âm cũ như "axit axetic", "axeton", "kali pemanganat", "sắt(II) sunfat", "đồng", "oxi", "hiđro", "benzen".',
    'QUY TẮC HIỂN THỊ CÔNG THỨC (BẮT BUỘC):',
    '- Mọi công thức hóa học, ion, phương trình phản ứng BẮT BUỘC dùng gói mhchem dạng $\\ce{...}$ (hoặc $$\\ce{...}$$ cho phương trình đứng riêng 1 dòng). Ví dụ: $\\ce{H2SO4}$, $\\ce{CH3COOH + H2O <=> CH3COO- + H3O+}$, $\\ce{2KMnO4 + 16HCl -> 2KCl + 2MnCl2 + 5Cl2 ^ + 8H2O}$.',
    '- Mọi công thức toán học, nhiệt động học, hằng số cân bằng dùng LaTeX chuẩn trong $...$ hoặc $$...$$. Ví dụ: $\\Delta G^\\circ = \\Delta H^\\circ - T\\Delta S^\\circ$, $K_a = 1.8 \\times 10^{-5}$.',
    '- KHÔNG đặt tiền tố "A. ", "B. ", "C. ", "D. " vào nội dung từng option.',
    '- Mỗi câu hỏi phải có phần "explanation" giải thích rõ bản chất hóa học hoặc các bước tính toán.',
    'Trả về JSON hợp lệ theo schema được yêu cầu.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildCopyPastePrompt(params: GenerateQuizParams): string {
  const fileNames = params.attachedFileNames?.filter(Boolean) || [];
  const fileSection =
    fileNames.length > 0
      ? `\nTỆP ĐÍNH KÈM KÈM THEO (Người dùng sẽ tải các tệp này cùng prompt):\n${fileNames
          .map((n, i) => `${i + 1}. ${n}`)
          .join('\n')}\n`
      : '';

  return `${buildQuizSystemInstruction(params)}

YÊU CẦU ĐẦU RA JSON (Chỉ trả về 1 mảng JSON thuần, không thêm lời bình luận):
[
  {
    "content": "Nội dung câu hỏi (có thể dùng $\\\\ce{...}$ và LaTeX $...$)",
    "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
    "correct_index": 0,
    "explanation": "Giải thích chi tiết đáp án đúng",
    "difficulty": "easy"
  }
]
${fileSection}
NỘI DUNG TÀI LIỆU THAM KHẢO:
${
  params.textContent?.trim() ||
  (fileNames.length > 0
    ? '(Hãy đọc kỹ toàn bộ nội dung trong các tệp PDF/Ảnh được tải lên kèm theo prompt này để biên soạn câu hỏi.)'
    : '(Hãy tạo câu hỏi chuẩn giáo trình đại học về chủ đề trên)')
}`;
}

export function parseQuestionsFromRawJson(raw: string): DraftQuestion[] {
  let cleaned = raw.trim();

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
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

  const parsed: unknown = JSON.parse(cleaned);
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

async function extractEdgeFunctionErrorMessage(error: unknown): Promise<string> {
  const errObj = error as { message?: string; context?: unknown } | null;
  const ctx = errObj?.context;

  if (ctx && typeof (ctx as Response).clone === 'function') {
    try {
      const cloned = (ctx as Response).clone();
      const json = (await cloned.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
      if (json?.error) return String(json.error);
      if (json?.message) return String(json.message);

      const text = await (ctx as Response).text().catch(() => '');
      if (text) {
        try {
          const parsed = JSON.parse(text) as { error?: unknown; message?: unknown };
          if (parsed?.error) return String(parsed.error);
          if (parsed?.message) return String(parsed.message);
        } catch {
          return text.slice(0, 260);
        }
      }
    } catch {
      // ignore context read failure
    }
  } else if (ctx && typeof ctx === 'object') {
    const rec = ctx as { error?: unknown; message?: unknown };
    if (rec.error) return String(rec.error);
    if (rec.message) return String(rec.message);
  } else if (typeof ctx === 'string' && ctx.trim()) {
    return ctx.trim();
  }

  return (
    errObj?.message ||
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
    const realMessage = await extractEdgeFunctionErrorMessage(error);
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
