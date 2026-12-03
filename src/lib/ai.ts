import { supabase } from './supabase';
import type { Difficulty, DraftQuestion } from '../types/database';

const GEMINI_KEY_STORAGE = 'hnue-gemini-api-key';

export function getPersonalGeminiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function setPersonalGeminiKey(key: string): void {
  try {
    const clean = key.trim();
    if (clean) {
      localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

export interface GenerateQuizParams {
  courseName: string;
  topic: string;
  textContent?: string;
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
  return [
    'Bạn là giảng viên Khoa Hóa học, Trường Đại học Sư phạm Hà Nội (HNUE).',
    `Hãy biên soạn đúng ${params.questionCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng) bằng tiếng Việt học thuật chuẩn xác.`,
    `Học phần: ${params.courseName || 'Hóa học'}.`,
    params.topic ? `Chủ đề trọng tâm: ${params.topic}.` : '',
    `Mức độ: ${DIFFICULTY_LABELS[params.difficulty]}.`,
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

NỘI DUNG TÀI LIỆU THAM KHẢO:
${params.textContent?.trim() || '(Hãy tạo câu hỏi chuẩn giáo trình đại học về chủ đề trên)'}`;
}

export function parseQuestionsFromRawJson(raw: string): DraftQuestion[] {
  let cleaned = raw.trim();

  // Strip markdown code fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  // Extract JSON array or object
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

async function callGeminiDirect(params: GenerateQuizParams, apiKey: string): Promise<DraftQuestion[]> {
  const parts: Array<Record<string, unknown>> = [
    {
      text: `${buildQuizSystemInstruction(params)}\n\nTài liệu / Nội dung:\n${params.textContent?.trim() || 'Dựa vào file đính kèm và kiến thức chuẩn đại học.'}`,
    },
  ];

  if (params.fileBase64 && params.fileMimeType) {
    parts.push({
      inline_data: {
        mime_type: params.fileMimeType,
        data: params.fileBase64,
      },
    });
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_RESPONSE_SCHEMA,
        },
      }),
    },
  );

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Gemini API lỗi (${res.status}): ${errBody.slice(0, 220)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini không trả về nội dung câu hỏi.');
  }

  return parseQuestionsFromRawJson(text);
}

export async function generateQuizWithAI(
  params: GenerateQuizParams,
): Promise<{ questions: DraftQuestion[]; source: 'personal-key' | 'shared-edge' }> {
  const personalKey = getPersonalGeminiKey();
  if (personalKey) {
    const questions = await callGeminiDirect(params, personalKey);
    return { questions, source: 'personal-key' };
  }

  const { data, error } = await supabase.functions.invoke('generate-quiz', {
    body: params,
  });

  if (error) {
    throw new Error(
      error.message ||
        'Không gọi được Edge Function AI chung. Bạn có thể nhập Gemini API Key cá nhân trong Cài đặt hoặc dùng tab Copy-Paste Prompt.',
    );
  }

  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String(data.error));
  }

  const rawText = typeof data === 'string' ? data : JSON.stringify(data);
  const questions = parseQuestionsFromRawJson(rawText);
  return { questions, source: 'shared-edge' };
}
