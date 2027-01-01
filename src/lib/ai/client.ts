import { PUBLIC_CACHE_URL, supabase } from '../supabase';
import { cfAi, cfAiSettings, isCfPrimaryActive } from '../cfDataApi';
import { stripCitationTags } from '../text';
import {
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  shouldLockOptionShuffle,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from '../scoring';
import type {
  Difficulty,
  DraftQuestion,
  DropdownMatchItem,
  QuestionType,
  TrueFalseBooleanTuple,
} from '../../types/database';
import {
  detectPromptProfile,
  getEnglishPartsTotal,
  sanitizeEnglishParts,
  type AttachedBinaryFile,
  type GeneratedStudyNote,
  type GenerateQuizParams,
  type GenerateStudyNoteParams,
} from './courseProfiles';
import {
  applyBatchToQuizParams,
  AZURE_BATCH_TARGET_SIZE,
  buildConvertRawQuizPrompt,
  buildQuizSystemInstruction,
  planQuizBatches,
  resolveQuizFormatCounts,
  type ConvertRawQuizPromptParams,
} from './prompts';
import { buildStudyNoteInstruction } from './summaryPrompts';

const GEMINI_KEY_STORAGE = 'hnue-gemini-api-key';

export type AiProviderMode = 'azure' | 'gemini';

export const AZURE_DEFAULT_MODEL = 'gpt-5.4-nano';

export interface AzureTextModelOption {
  id: string;
  label: string;
  description: string;
  tier: 'free' | 'vip';
}

export const AZURE_TEXT_MODEL_OPTIONS: readonly AzureTextModelOption[] = [
  {
    id: 'gpt-5.4-nano',
    label: 'GPT-5.4 Nano',
    description: 'Miễn phí • Nhanh & Tiết kiệm',
    tier: 'free',
  },
  {
    id: 'gpt-5.4-mini',
    label: 'GPT-5.4 Mini',
    description: 'Suy luận tốt cho đề dài/khó',
    tier: 'vip',
  },
  {
    id: 'gpt-5-mini',
    label: 'GPT-5 Mini',
    description: 'Cân bằng & ổn định',
    tier: 'vip',
  },
  {
    id: 'gpt-5.4',
    label: 'GPT-5.4',
    description: 'Chuyên sâu cao cấp',
    tier: 'vip',
  },
] as const;

export const GEMINI_TEXT_MODEL_OPTIONS = [
  { id: 'auto', label: 'Tự động (Ưu tiên Flash mới nhất)' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
] as const;

export const AZURE_ADMIN_MODELS = [
  { id: 'auto', label: 'Tự động (Mini cho tác vụ khó, fallback Nano)' },
  { id: 'gpt-5.4-nano', label: 'GPT-5.4 Nano (Siêu nhanh & Siêu tiết kiệm)' },
  { id: 'gpt-5.4-mini', label: 'GPT-5.4 Mini (Cân bằng — Admin)' },
  { id: 'gpt-5-mini', label: 'GPT-5 Mini (Dự phòng — Admin)' },
  { id: 'gpt-5.4', label: 'GPT-5.4 (Chuyên sâu — Admin)' },
] as const;

export const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-2.5-flash'] as const;

export function sanitizeApiKey(raw: string): string {
  return raw.trim().replace(/^["'`]+|["'`]+$/g, '').trim();
}

export function isLikelyValidGeminiKey(key: string): boolean {
  const clean = sanitizeApiKey(key);
  return !clean || (clean.length >= 20 && !/\s/.test(clean));
}

function getGeminiGenerateContentUrls(apiKey: string, model: string): string[] {
  const encodedKey = encodeURIComponent(apiKey);
  const aiStudioUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodedKey}`;
  const vertexExpressUrl = `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${model}:generateContent?key=${encodedKey}`;
  return apiKey.startsWith('AQ.')
    ? [vertexExpressUrl, aiStudioUrl]
    : [aiStudioUrl, vertexExpressUrl];
}

export async function verifyGeminiApiKey(
  rawKey: string,
): Promise<{ valid: boolean; error?: string }> {
  const clean = sanitizeApiKey(rawKey);
  if (!clean) {
    return { valid: true };
  }
  if (!isLikelyValidGeminiKey(clean)) {
    return {
      valid: false,
      error: 'API Key phải có ít nhất 20 ký tự và không chứa khoảng trắng.',
    };
  }

  const encodedKey = encodeURIComponent(clean);
  const endpoints: Array<{ url: string; init: RequestInit }> = [
    {
      url: `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodedKey}`,
      init: { method: 'GET' },
    },
    {
      url: `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/gemini-2.5-flash:countTokens?key=${encodedKey}`,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
        }),
      },
    },
  ];

  const orderedEndpoints = clean.startsWith('AQ.') ? [endpoints[1], endpoints[0]] : endpoints;
  let lastError = 'API Key không hợp lệ, đã hết hạn hoặc chưa được cấp quyền.';

  for (const ep of orderedEndpoints) {
    const controller = new AbortController();
    const timerId = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(ep.url, { ...ep.init, signal: controller.signal });
      if (res.ok) {
        return { valid: true };
      }
      const errBody = await res.text();
      if (res.status === 429) {
        // Quota exceeded still proves the key itself is recognized by Google
        return { valid: true };
      }
      if (isInvalidApiKeyError(res.status, errBody) || res.status === 403) {
        lastError =
          'API Key không hợp lệ, đã hết hạn hoặc chưa bật quyền Gemini/Vertex AI API.';
        continue;
      }
      lastError = `Không xác thực được API Key (mã lỗi ${res.status}). Vui lòng kiểm tra lại.`;
    } catch (err) {
      const isAbort =
        err instanceof DOMException
          ? err.name === 'AbortError'
          : String(err).includes('AbortError');
      lastError = isAbort
        ? 'Quá thời gian kiểm tra (10 giây). Vui lòng kiểm tra kết nối mạng và thử lại.'
        : 'Không thể kết nối tới máy chủ Google để kiểm tra API Key. Vui lòng thử lại.';
    } finally {
      window.clearTimeout(timerId);
    }
  }

  return { valid: false, error: lastError };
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

const GEMINI_KEY_SYNC_CACHE_PREFIX = 'hnue_gemini_key_sync_v1:';
const GEMINI_KEY_SYNC_TTL_MS = 15 * 60 * 1000; // 15 phút
const geminiKeySyncInFlight = new Map<string, Promise<string>>();

function readGeminiKeySyncTimestamp(userId: string): number {
  try {
    const raw = localStorage.getItem(`${GEMINI_KEY_SYNC_CACHE_PREFIX}${userId}`);
    const ts = raw ? Number(raw) : 0;
    return Number.isFinite(ts) ? ts : 0;
  } catch {
    return 0;
  }
}

function writeGeminiKeySyncTimestamp(userId: string, ts = Date.now()): void {
  try {
    localStorage.setItem(`${GEMINI_KEY_SYNC_CACHE_PREFIX}${userId}`, String(ts));
  } catch {
    // ignore storage errors
  }
}

export async function syncPersonalGeminiKeyFromCloud(
  userId: string,
  options?: { force?: boolean },
): Promise<string> {
  if (!userId) return getPersonalGeminiKey();

  if (!options?.force) {
    const lastSyncAt = readGeminiKeySyncTimestamp(userId);
    if (lastSyncAt > 0 && Date.now() - lastSyncAt < GEMINI_KEY_SYNC_TTL_MS) {
      return getPersonalGeminiKey();
    }
  }

  const existing = geminiKeySyncInFlight.get(userId);
  if (existing) return existing;

  const task = (async () => {
    try {
      if (isCfPrimaryActive()) {
        const cfRes = await cfAiSettings.get();
        writeGeminiKeySyncTimestamp(userId);
        if (cfRes.gemini_api_key !== null && cfRes.gemini_api_key !== undefined) {
          const cloudKey = sanitizeApiKey(cfRes.gemini_api_key || '');
          setPersonalGeminiKey(cloudKey);
          return cloudKey;
        }
        return getPersonalGeminiKey();
      }

      const { data, error } = await supabase
        .from('user_ai_settings')
        .select('gemini_api_key')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) return getPersonalGeminiKey();

      writeGeminiKeySyncTimestamp(userId);

      if (data) {
        const cloudKey = sanitizeApiKey(data.gemini_api_key || '');
        if (cloudKey) {
          setPersonalGeminiKey(cloudKey);
          return cloudKey;
        }
        // Cloud row exists with empty string (user explicitly cleared key on another device)
        setPersonalGeminiKey('');
        return '';
      }
    } catch {
      // ignore network errors and keep local fallback
    }
    return getPersonalGeminiKey();
  })().finally(() => {
    geminiKeySyncInFlight.delete(userId);
  });

  geminiKeySyncInFlight.set(userId, task);
  return task;
}

export async function savePersonalGeminiKeyToCloud(userId: string, rawKey: string): Promise<void> {
  if (!userId) return;
  const clean = sanitizeApiKey(rawKey);
  if (isCfPrimaryActive()) {
    await cfAiSettings.save(clean);
    setPersonalGeminiKey(clean);
    writeGeminiKeySyncTimestamp(userId);
    return;
  }
  const { error } = await supabase.from('user_ai_settings').upsert(
    {
      user_id: userId,
      gemini_api_key: clean,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) throw error;
  setPersonalGeminiKey(clean);
  writeGeminiKeySyncTimestamp(userId);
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

  if (!cleaned.startsWith('[') && !cleaned.startsWith('{')) {
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    } else {
      const fenceStart = cleaned.search(/```(?:json)?\s*[\[{]/i);
      if (fenceStart !== -1) {
        cleaned = cleaned
          .slice(fenceStart)
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/```\s*$/, '')
          .trim();
      }
    }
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

function stripOptionPrefix(text: string): string {
  return text.replace(/^[A-Ja-j][.):]\s+/, '').trim();
}

export function rebalanceMcqCorrectIndices(questions: DraftQuestion[]): DraftQuestion[] {
  const seenByOptionCount = new Map<number, number>();
  return questions.map((q) => {
    const optCount = Array.isArray(q.options) ? q.options.length : 0;
    if ((q.question_type ?? 'mcq') !== 'mcq' || optCount < 2 || optCount > 6 || shouldLockOptionShuffle(q)) {
      return q;
    }
    const seen = seenByOptionCount.get(optCount) ?? 0;
    const targetIdx = seen % optCount;
    seenByOptionCount.set(optCount, seen + 1);
    const currentIdx =
      Number.isInteger(q.correct_index) && q.correct_index >= 0 && q.correct_index < optCount
        ? q.correct_index
        : 0;
    if (currentIdx === targetIdx) {
      return q;
    }
    const nextOptions = [...q.options];
    const temp = nextOptions[targetIdx];
    nextOptions[targetIdx] = nextOptions[currentIdx];
    nextOptions[currentIdx] = temp;

    let nextOptionImages = q.option_images;
    if (Array.isArray(q.option_images)) {
      const paddedImages = Array.from({ length: optCount }, (_, i) => q.option_images?.[i] ?? null);
      const tmpImg = paddedImages[targetIdx];
      paddedImages[targetIdx] = paddedImages[currentIdx];
      paddedImages[currentIdx] = tmpImg;
      nextOptionImages = paddedImages;
    }

    let nextOptionImagePrompts = q.option_image_prompts;
    if (Array.isArray(q.option_image_prompts)) {
      const paddedPrompts = Array.from(
        { length: optCount },
        (_, i) => q.option_image_prompts?.[i] ?? '',
      );
      const tmpPrompt = paddedPrompts[targetIdx];
      paddedPrompts[targetIdx] = paddedPrompts[currentIdx];
      paddedPrompts[currentIdx] = tmpPrompt;
      nextOptionImagePrompts = paddedPrompts;
    }

    return {
      ...q,
      options: nextOptions,
      ...(nextOptionImages ? { option_images: nextOptionImages } : {}),
      ...(nextOptionImagePrompts ? { option_image_prompts: nextOptionImagePrompts } : {}),
      correct_index: targetIdx,
    };
  });
}

const AI_MONOLOGUE_SPLIT_REGEX =
  /(?:^|\n\s*|\s+)(?:Wait(?:\s*[—–\-:,]|\s+(?:let|a\s+sec|actually|no|I|the|option|correct|hmm))|Let\s+me\s+(?:fix|check|verify|re-?check|double[- ]?check|recalculate|adjust|think)|Let['’]s\s+(?:check|verify|re-?check|fix|double[- ]?check)|Hold\s+on(?:\s*[—–\-:,]|\s+let)|Actually,\s*(?:let['’]s|the\s+correct|option|index)|Note\s+to\s+self\s*:|Self[- ]?check\s*:)/i;

const AI_META_LINE_REGEX =
  /\b(?:correct_index|option\s+index|tf_answers|short_answers|let\s+me\s+fix|let['’]s\s+check|double[- ]?check)\b/i;

export function sanitizeAiExplanation(raw: string): string {
  const cleaned = stripCitationTags(raw).trim();
  if (!cleaned) return '';

  const match = AI_MONOLOGUE_SPLIT_REGEX.exec(cleaned);
  let text = cleaned;
  if (match && match.index !== undefined) {
    const prefix = cleaned.slice(0, match.index).trim();
    if (prefix.length >= 12) {
      text = prefix;
    } else {
      const kept = cleaned
        .split(/\n+/)
        .filter((line) => !AI_MONOLOGUE_SPLIT_REGEX.test(line) && !AI_META_LINE_REGEX.test(line));
      text = kept.join('\n').trim();
    }
  }

  return text
    .split('\n')
    .filter((line) => !AI_META_LINE_REGEX.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseQuestionsFromRawJson(raw: string): DraftQuestion[] {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  let parsed: unknown;
  let lastParseErr: unknown = null;

  const stripTrailingCommas = (text: string) => text.replace(/,\s*([}\]])/g, '$1');

  try {
    parsed = JSON.parse(stripTrailingCommas(trimmed));
  } catch {
    const cleaned = stripTrailingCommas(extractJsonCandidate(raw));
    try {
      parsed = JSON.parse(cleaned);
    } catch (err1) {
      lastParseErr = err1;
      try {
        parsed = JSON.parse(stripTrailingCommas(repairMalformedJson(cleaned)));
      } catch (err2) {
        lastParseErr = err2;
        const recovered = extractCompleteQuestionObjects(cleaned);
        if (recovered.length > 0) {
          parsed = recovered;
        } else {
          const errMsg = lastParseErr instanceof Error ? lastParseErr.message : 'JSON không hợp lệ';
          const posMatch = errMsg.match(/position\s+(\d+)/i);
          let qHint = '';
          if (posMatch) {
            const pos = Math.min(cleaned.length, Number(posMatch[1]) || 0);
            const before = cleaned.slice(0, pos);
            const approxCount = (before.match(/"(?:content|question)"\s*:/g) || []).length;
            if (approxCount > 0) {
              qHint = ` (lỗi gần Câu ${approxCount})`;
            }
          }
          throw new Error(
            `Không thể đọc dữ liệu JSON${qHint}: ${errMsg}. Hãy kiểm tra dấu ngoặc/dấu phẩy hoặc chọn "Sửa JSON tự động".`,
          );
        }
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

    const rawPassage = typeof obj.passage === 'string' ? stripCitationTags(obj.passage).trim() : '';
    const rawTf = Array.isArray(obj.tf_answers)
      ? obj.tf_answers
      : Array.isArray(obj.tfAnswers)
        ? obj.tfAnswers
        : null;
    const rawShortCandidate =
      obj.short_answers ??
      obj.shortAnswers ??
      obj.short_answer ??
      obj.shortAnswer ??
      null;
    const rawShortRaw = Array.isArray(rawShortCandidate)
      ? rawShortCandidate
      : typeof rawShortCandidate === 'string' || typeof rawShortCandidate === 'number'
        ? [String(rawShortCandidate)]
        : typeof obj.correct_answer === 'string' || typeof obj.correct_answer === 'number'
          ? [String(obj.correct_answer)]
          : null;
    const rawCorrectIndices = Array.isArray(obj.correct_indices)
      ? obj.correct_indices
      : Array.isArray(obj.correctIndices)
        ? obj.correctIndices
        : null;
    const rawMatchItems = Array.isArray(obj.match_items)
      ? obj.match_items
      : Array.isArray(obj.matchItems)
        ? obj.matchItems
        : null;

    const hasPetWritingCue =
      /<!--\s*PET_WRITING\s*:/i.test(rawPassage) ||
      /<!--\s*PET_WRITING\s*:/i.test(content) ||
      (rawOptions.length === 0 &&
        /\b(?:write\s+(?:an?\s+)?email\b.*notes|choose\s+one\s+of\s+these\s+questions|write\s+your\s+(?:answer|article|story)\s+in\s+about\s+\d+\s+words)\b/i.test(
          `${rawPassage}\n${content}`,
        ));

    const rawType = String(obj.question_type ?? obj.questionType ?? '').toLowerCase();
    const questionType: QuestionType =
      hasPetWritingCue ||
      rawType === 'writing' ||
      rawType === 'pet_writing' ||
      rawType === 'essay'
        ? 'writing'
        : rawType === 'dropdown_match' ||
            rawType === 'dropdown' ||
            rawType === 'match' ||
            (rawMatchItems !== null && rawTf === null && rawShortRaw === null)
          ? 'dropdown_match'
          : rawType === 'multi_select' ||
              rawType === 'multiselect' ||
              rawType === 'multi' ||
              (rawCorrectIndices !== null && rawTf === null && rawShortRaw === null)
            ? 'multi_select'
            : rawType === 'short_answer' ||
                rawType === 'short' ||
                rawType === 'sa' ||
                (rawShortRaw !== null && rawTf === null && rawOptions.length === 0)
              ? 'short_answer'
              : rawType === 'true_false' || rawType === 'tf' || rawTf !== null
                ? 'true_false'
                : 'mcq';

    let options: string[];
    let tfAnswers: TrueFalseBooleanTuple | undefined;
    let shortAnswers: string[] | undefined;
    let correctIndices: number[] | undefined;
    let matchItems: DropdownMatchItem[] | undefined;

    if (questionType === 'writing') {
      options = [];
    } else if (questionType === 'dropdown_match') {
      options = [];
      const cleanedItems: DropdownMatchItem[] = (rawMatchItems ?? []).map((entry, mIdx) => {
        const mObj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        const label = stripCitationTags(String(mObj.label ?? `Mục ${mIdx + 1}`)).trim();
        const choices = Array.isArray(mObj.choices)
          ? mObj.choices.map((c) => stripCitationTags(String(c)).trim()).filter(Boolean)
          : [];
        const rawAnswer = stripCitationTags(String(mObj.answer ?? '')).trim();
        const answer = rawAnswer || choices[0] || '';
        return { label, choices, answer };
      });
      while (cleanedItems.length < 2) {
        cleanedItems.push({
          label: `Mục ${cleanedItems.length + 1}`,
          choices: ['Lựa chọn 1', 'Lựa chọn 2'],
          answer: 'Lựa chọn 1',
        });
      }
      matchItems = cleanedItems;
    } else if (questionType === 'multi_select') {
      const cleanedMulti = rawOptions.slice(0, 6).map(stripOptionPrefix);
      while (cleanedMulti.length < 2) {
        cleanedMulti.push(`Phương án ${cleanedMulti.length + 1}`);
      }
      options = cleanedMulti;
      const idxSet = new Set<number>();
      for (const rawIdx of rawCorrectIndices ?? []) {
        let n = Number(rawIdx);
        if (!Number.isInteger(n) && typeof rawIdx === 'string') {
          const ltr = rawIdx.trim().toUpperCase();
          if (/^[A-H]$/.test(ltr)) n = ltr.charCodeAt(0) - 65;
        }
        if (Number.isInteger(n) && n >= 0 && n < options.length) {
          idxSet.add(n);
        }
      }
      correctIndices = idxSet.size > 0 ? Array.from(idxSet).sort((a, b) => a - b) : [0];
    } else if (questionType === 'short_answer') {
      options = [];
      const fallbackText =
        typeof obj.answer === 'string' || typeof obj.answer === 'number'
          ? [String(obj.answer)]
          : [];
      const sourceShort = rawShortRaw ?? fallbackText;
      const cleanedShort = sourceShort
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
      const cleanedMcq = rawOptions.slice(0, 8).map(stripOptionPrefix);
      while (cleanedMcq.length < 2) {
        cleanedMcq.push(`Phương án ${cleanedMcq.length + 1}`);
      }
      options = cleanedMcq;
    }

    const resolveMcqCorrectIdx = (): number => {
      if (questionType !== 'mcq' || options.length === 0) return 0;
      const rawCandidate = obj.correct_index ?? obj.correctIndex ?? obj.answer ?? obj.correct_answer;
      if (typeof rawCandidate === 'number' && Number.isInteger(rawCandidate)) {
        if (rawCandidate >= 0 && rawCandidate < options.length) return rawCandidate;
        if (rawCandidate === options.length) return options.length - 1;
        return 0;
      }
      if (typeof rawCandidate === 'string') {
        const clean = rawCandidate.trim();
        if (/^[0-7]$/.test(clean)) {
          const n = Number(clean);
          return n < options.length ? n : 0;
        }
        const letterMatch = clean.match(/^([A-Ha-h])(?:[.)\s]|$)/);
        if (letterMatch) {
          const n = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
          if (n >= 0 && n < options.length) return n;
        }
        const normClean = clean.toLowerCase();
        const textMatchIdx = options.findIndex((opt) => opt.trim().toLowerCase() === normClean);
        if (textMatchIdx >= 0) return textMatchIdx;
      }
      return 0;
    };

    const correctIdx = resolveMcqCorrectIdx();

    const diffRaw = String(obj.difficulty ?? 'medium').toLowerCase();
    const difficulty: Difficulty =
      diffRaw === 'easy' || diffRaw === 'hard' || diffRaw === 'medium' ? diffRaw : 'medium';

    const needsImage = Boolean(obj.needs_image ?? obj.needsImage);
    const rawImageHint = obj.image_hint ?? obj.imageHint;
    const imageHint =
      typeof rawImageHint === 'string' && rawImageHint.trim() ? rawImageHint.trim() : undefined;
    const rawOptionImagePrompts = Array.isArray(obj.option_image_prompts)
      ? obj.option_image_prompts
      : Array.isArray(obj.optionImagePrompts)
        ? obj.optionImagePrompts
        : null;
    const optionImagePrompts = rawOptionImagePrompts
      ? rawOptionImagePrompts.map((p) => stripCitationTags(String(p ?? '')).trim()).slice(0, options.length)
      : undefined;
    const hasNonEmptyOptionImagePrompts =
      Array.isArray(optionImagePrompts) && optionImagePrompts.some((p) => p.length > 0);
    const rawOptionImages = Array.isArray(obj.option_images)
      ? obj.option_images
      : Array.isArray(obj.optionImages)
        ? obj.optionImages
        : null;
    const optionImages = rawOptionImages
      ? rawOptionImages
          .map((u) => (typeof u === 'string' && u.trim() ? u.trim() : null))
          .slice(0, options.length)
      : undefined;
    const hasNonEmptyOptionImages =
      Array.isArray(optionImages) && optionImages.some((u) => Boolean(u));

    return {
      tempId: `q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      question_type: questionType,
      passage: typeof obj.passage === 'string' ? stripCitationTags(obj.passage).trim() : '',
      content: content || `Câu hỏi ${idx + 1}`,
      options,
      ...(hasNonEmptyOptionImages ? { option_images: optionImages } : {}),
      ...(hasNonEmptyOptionImagePrompts ? { option_image_prompts: optionImagePrompts } : {}),
      correct_index: questionType === 'multi_select' ? (correctIndices?.[0] ?? 0) : correctIdx,
      ...(correctIndices ? { correct_indices: correctIndices } : {}),
      ...(tfAnswers ? { tf_answers: tfAnswers } : {}),
      ...(shortAnswers ? { short_answers: shortAnswers } : {}),
      ...(matchItems ? { match_items: matchItems } : {}),
      explanation: sanitizeAiExplanation(String(obj.explanation ?? '')),
      difficulty,
      ...(needsImage ? { needs_image: true } : {}),
      ...(imageHint ? { image_hint: imageHint } : {}),
    };
  });
}

const GEMINI_RESPONSE_SCHEMA = {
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
          options: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          option_image_prompts: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          explanation: { type: 'STRING' },
          correct_index: { type: 'INTEGER' },
          correct_indices: {
            type: 'ARRAY',
            items: { type: 'INTEGER' },
          },
          tf_answers: {
            type: 'ARRAY',
            items: { type: 'BOOLEAN' },
          },
          short_answers: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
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
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim());
  } catch {
    const cleaned = extractJsonCandidate(raw);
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
  if (!apiKey || !isLikelyValidGeminiKey(apiKey)) {
    throw new Error('Cần nhập Gemini API Key cá nhân trong Cài đặt để dùng tính năng nhờ AI sửa JSON.');
  }

  for (const model of GEMINI_MODELS.slice(0, 2)) {
    const urls = getGeminiGenerateContentUrls(apiKey, model);
    for (const url of urls) {
      const controller = new AbortController();
      const timerId = window.setTimeout(() => controller.abort(), 20_000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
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
        });

        if (!res.ok) continue;
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          return parseQuestionsFromRawJson(text);
        }
      } catch {
        // Timeout or network error — try next endpoint/model
      } finally {
        window.clearTimeout(timerId);
      }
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
  responseSchema?: Record<string, unknown>;
  emptyResultError: string;
  maxOutputTokens?: number;
  preferredModel?: string;
}): Promise<{ text: string; model: string }> {
  const apiKey = sanitizeApiKey(opts.rawApiKey);
  if (!apiKey || !isLikelyValidGeminiKey(apiKey)) {
    throw new Error(
      'Gemini API Key cá nhân không hợp lệ (cần ít nhất 20 ký tự và không chứa khoảng trắng). Hãy mở Cài đặt để kiểm tra lại hoặc xóa trống để dùng AI chung.',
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

  const modelQueue =
    opts.preferredModel && opts.preferredModel !== 'auto'
      ? [opts.preferredModel, ...GEMINI_MODELS.filter((m) => m !== opts.preferredModel)]
      : [...GEMINI_MODELS];

  for (const model of modelQueue) {
    const urls = getGeminiGenerateContentUrls(apiKey, model);
    let modelInvalidKeyErrors = 0;

    for (let uIdx = 0; uIdx < urls.length; uIdx++) {
      try {
        const res = await fetch(urls[uIdx], {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: opts.maxOutputTokens ?? 16384,
              responseMimeType: 'application/json',
              ...(opts.responseSchema ? { responseSchema: opts.responseSchema } : {}),
            },
          }),
        });

        if (!res.ok) {
          const errBody = await res.text();
          if (isInvalidApiKeyError(res.status, errBody) || res.status === 403) {
            modelInvalidKeyErrors++;
            if (uIdx < urls.length - 1) {
              // Try fallback endpoint (e.g., Vertex Express <-> AI Studio)
              continue;
            }
            throw new Error(
              'Gemini API Key cá nhân trong Cài đặt không hợp lệ hoặc đã hết hạn (hãy kiểm tra lại key hoặc xóa trống ô key để dùng AI chung của lớp).',
            );
          }
          lastError = `Model ${model} lỗi (${res.status}): ${errBody.slice(0, 200)}`;
          break;
        }

        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
          lastError = opts.emptyResultError.replace('{model}', model);
          break;
        }

        return { text, model };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (modelInvalidKeyErrors >= urls.length) {
          throw err;
        }
        lastError = msg;
      }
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
  if (isCfPrimaryActive() && PUBLIC_CACHE_URL) {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) {
      throw new Error('Vui lòng đăng nhập để sử dụng AI tạo đề.');
    }

    const res = await fetch(`${PUBLIC_CACHE_URL}/api/cf/ai/generate-quiz`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const realMessage = await extractInvokeErrorMessage({
        context: res,
        message: `Worker AI lỗi (HTTP ${res.status})`,
      });
      throw new Error(realMessage);
    }

    const data = await res.json().catch(() => null);
    if (!data) {
      throw new Error('Worker AI trả về dữ liệu trống hoặc không phải JSON.');
    }
    if (typeof data === 'object' && 'error' in data && data.error) {
      throw new Error(String((data as { error: unknown }).error));
    }

    const model =
      typeof data === 'object' && 'model' in data && typeof (data as { model?: unknown }).model === 'string'
        ? (data as { model: string }).model
        : undefined;

    const rawText = typeof data === 'string' ? data : JSON.stringify(data);
    return { rawText, model };
  }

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
  options?: {
    onBatchProgress?: (info: { current: number; total: number; label: string }) => void;
  },
): Promise<{
  questions: DraftQuestion[];
  source: 'personal-key' | 'shared-edge' | 'azure-server';
  model?: string;
}> {
  const personalKey = getPersonalGeminiKey();
  const provider: AiProviderMode = params.aiProvider || (personalKey ? 'gemini' : 'azure');
  const batches = planQuizBatches(
    params,
    provider === 'azure' ? { maxBatchSize: AZURE_BATCH_TARGET_SIZE } : undefined,
  );

  const runSingleBatch = async (
    batchParams: GenerateQuizParams,
  ): Promise<{
    questions: DraftQuestion[];
    source: 'personal-key' | 'shared-edge' | 'azure-server';
    model?: string;
  }> => {
    const profile = detectPromptProfile(
      batchParams.courseName || 'Học phần đại học',
      batchParams.topic,
      batchParams,
    );
    const resolvedCounts = resolveQuizFormatCounts({
      quizFormat: batchParams.quizFormat,
      questionCount: batchParams.questionCount,
      mcqCount: batchParams.mcqCount,
      trueFalseCount: batchParams.trueFalseCount,
      shortAnswerCount: batchParams.shortAnswerCount,
      isEnglish: profile === 'english',
    });
    const partsTotal = getEnglishPartsTotal(sanitizeEnglishParts(batchParams.englishParts));
    const effectiveCount =
      profile === 'english' && partsTotal > 0 ? partsTotal : resolvedCounts.totalCount;

    if (provider === 'azure') {
      const hasBinaryFiles =
        Boolean(batchParams.files?.length) ||
        Boolean(batchParams.fileBase64 && batchParams.fileMimeType);
      if (hasBinaryFiles) {
        throw new Error(
          'Azure AI Server hiện chỉ xử lý nội dung văn bản (DOCX, TXT/MD hoặc text dán trực tiếp). Để AI đọc trực tiếp tệp PDF/Ảnh, hãy chuyển sang nguồn Gemini API Key cá nhân hoặc dùng tab Copy Prompt.',
        );
      }

      const systemInstruction = buildQuizSystemInstruction(batchParams);
      const azureInstructions = [
        systemInstruction,
        'ĐỊNH DẠNG JSON ĐẦU RA (BẮT BUỘC — CHỈ TRẢ VỀ DUY NHẤT 1 OBJECT JSON HỢP LỆ, KHÔNG MARKDOWN FENCE):',
        '{"questions":[{"question_type":"mcq|true_false|short_answer|multi_select|dropdown_match|writing","passage":"(tùy chọn nếu đọc hiểu/writing)","content":"...","options":["A","B","C","D"],"option_image_prompts":["(nếu có)"],"correct_index":0,"correct_indices":[0,1],"tf_answers":[true,false,true,false],"short_answers":["..."],"match_items":[{"label":"...","choices":["..."],"answer":"..."}],"explanation":"...","difficulty":"easy|medium|hard"}]}',
      ].join('\n\n');
      const azurePrompt = [
        `Học phần: ${batchParams.courseName || 'Học phần đại học'}`,
        `Chủ đề / Phạm vi: ${batchParams.topic || batchParams.courseName}`,
        '',
        'Tài liệu / Nội dung tham khảo:',
        batchParams.textContent?.trim() ||
          'Hãy biên soạn bộ câu hỏi bám sát chương trình và các quy tắc ở phần hướng dẫn.',
      ].join('\n');

      const taskType: 'fast' | 'complex' =
        effectiveCount >= 18 ||
        profile === 'chemistry' ||
        profile === 'math_it' ||
        profile === 'english'
          ? 'complex'
          : 'fast';

      const res = await cfAi.generateText({
        instructions: azureInstructions,
        prompt: azurePrompt,
        mode: batchParams.azureModel || 'auto',
        taskType,
        maxOutputTokens: Math.min(16000, Math.max(4096, effectiveCount * 540)),
        jsonMode: true,
      });

      return {
        questions: parseQuestionsFromRawJson(res.text),
        source: 'azure-server',
        model: res.modelUsed,
      };
    }

    if (personalKey) {
      const { text, model } = await runPersonalGeminiJsonRequest({
        rawApiKey: personalKey,
        instruction: buildQuizSystemInstruction(batchParams),
        textContent: batchParams.textContent,
        files: batchParams.files,
        legacyBase64: batchParams.fileBase64,
        legacyMimeType: batchParams.fileMimeType,
        responseSchema: GEMINI_RESPONSE_SCHEMA,
        emptyResultError: 'Model {model} không trả về nội dung câu hỏi.',
        maxOutputTokens: effectiveCount >= 50 ? 65536 : 16384,
        preferredModel: batchParams.geminiModel,
      });
      return { questions: parseQuestionsFromRawJson(text), source: 'personal-key', model };
    }

    const { rawText, model } = await invokeGenerateQuizEdge(
      batchParams as unknown as Record<string, unknown>,
    );
    return { questions: parseQuestionsFromRawJson(rawText), source: 'shared-edge', model };
  };

  if (batches.length <= 1) {
    const res = await runSingleBatch(params);
    return {
      ...res,
      questions: rebalanceMcqCorrectIndices(res.questions),
    };
  }

  const allQuestions: DraftQuestion[] = [];
  let lastSource: 'personal-key' | 'shared-edge' | 'azure-server' =
    provider === 'azure' ? 'azure-server' : personalKey ? 'personal-key' : 'shared-edge';
  let lastModel: string | undefined;

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    options?.onBatchProgress?.({
      current: i + 1,
      total: batches.length,
      label: batch.label,
    });
    const batchParams = applyBatchToQuizParams(params, batch);
    const res = await runSingleBatch(batchParams);
    allQuestions.push(...res.questions);
    lastSource = res.source;
    if (res.model) lastModel = res.model;
  }

  return {
    questions: rebalanceMcqCorrectIndices(allQuestions),
    source: lastSource,
    model: lastModel,
  };
}

export async function generateStudyNoteWithAI(
  params: GenerateStudyNoteParams,
): Promise<{
  note: GeneratedStudyNote;
  source: 'personal-key' | 'shared-edge' | 'azure-server';
  model?: string;
}> {
  const personalKey = getPersonalGeminiKey();
  const provider: AiProviderMode = params.aiProvider || (personalKey ? 'gemini' : 'azure');

  if (provider === 'azure') {
    if (params.files?.length) {
      throw new Error(
        'Azure AI Server hiện chỉ xử lý nội dung văn bản (DOCX, TXT/MD hoặc text dán trực tiếp). Để AI đọc trực tiếp tệp PDF/Ảnh, hãy chuyển sang nguồn Gemini API Key cá nhân hoặc dùng tab Copy Prompt.',
      );
    }

    const azureInstructions = [
      buildStudyNoteInstruction(params),
      'ĐỊNH DẠNG JSON ĐẦU RA (BẮT BUỘC — CHỈ TRẢ VỀ DUY NHẤT 1 OBJECT JSON HỢP LỆ):',
      '{"title":"Tiêu đề ngắn gọn","summary":"Tóm tắt 1-2 câu","content":"Nội dung Markdown đầy đủ..."}',
    ].join('\n\n');
    const azurePrompt = [
      `Học phần: ${params.courseName || 'Học phần đại học'}`,
      `Chủ đề: ${params.topic || params.courseName}`,
      '',
      'Tài liệu tham khảo:',
      params.textContent?.trim() ||
        'Hãy hệ thống hóa lý thuyết và công thức trọng tâm theo các quy tắc trên.',
    ].join('\n');

    const res = await cfAi.generateText({
      instructions: azureInstructions,
      prompt: azurePrompt,
      mode: params.azureModel || 'auto',
      taskType: 'complex',
      maxOutputTokens: 10000,
      jsonMode: true,
    });
    return {
      note: parseStudyNoteFromRawJson(res.text),
      source: 'azure-server',
      model: res.modelUsed,
    };
  }

  if (personalKey) {
    const { text, model } = await runPersonalGeminiJsonRequest({
      rawApiKey: personalKey,
      instruction: buildStudyNoteInstruction(params),
      textContent: params.textContent,
      files: params.files,
      responseSchema: STUDY_NOTE_RESPONSE_SCHEMA,
      emptyResultError: 'Model {model} không trả về nội dung tóm tắt.',
      preferredModel: params.geminiModel,
    });
    return { note: parseStudyNoteFromRawJson(text), source: 'personal-key', model };
  }

  const { rawText, model } = await invokeGenerateQuizEdge({
    task: 'study_note',
    ...params,
  });
  return { note: parseStudyNoteFromRawJson(rawText), source: 'shared-edge', model };
}

export async function generateWritingEvaluationJson(params: {
  instructions: string;
  prompt: string;
  isLoggedIn: boolean;
  responseSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
}): Promise<{ text: string; modelUsed: string; source: 'azure-server' | 'personal-key' }> {
  const personalKey = getPersonalGeminiKey();

  if (params.isLoggedIn) {
    try {
      const res = await cfAi.generateText({
        instructions: params.instructions,
        prompt: params.prompt,
        mode: 'gpt-5.4-nano',
        taskType: 'fast',
        maxOutputTokens: params.maxOutputTokens ?? 2600,
        jsonMode: true,
      });
      return {
        text: res.text,
        modelUsed: res.modelUsed || 'gpt-5.4-nano',
        source: 'azure-server',
      };
    } catch (azureErr) {
      if (!personalKey) {
        throw azureErr;
      }
      const fallback = await runPersonalGeminiJsonRequest({
        rawApiKey: personalKey,
        instruction: params.instructions,
        textContent: params.prompt,
        responseSchema: params.responseSchema,
        emptyResultError: 'Model {model} không trả về kết quả chấm bài.',
        maxOutputTokens: params.maxOutputTokens ?? 3200,
      });
      return {
        text: fallback.text,
        modelUsed: fallback.model,
        source: 'personal-key',
      };
    }
  }

  if (personalKey) {
    const res = await runPersonalGeminiJsonRequest({
      rawApiKey: personalKey,
      instruction: params.instructions,
      textContent: params.prompt,
      responseSchema: params.responseSchema,
      emptyResultError: 'Model {model} không trả về kết quả chấm bài.',
      maxOutputTokens: params.maxOutputTokens ?? 3200,
    });
    return {
      text: res.text,
      modelUsed: res.model,
      source: 'personal-key',
    };
  }

  throw new Error(
    'AUTH_OR_KEY_REQUIRED: Cần đăng nhập hoặc nhập Gemini API Key cá nhân trong Cài đặt để AI chấm bài Writing.',
  );
}

const GEMINI_INLINE_RAW_LIMIT_BYTES = Math.floor(14.5 * 1024 * 1024);

function inferAudioMimeType(blob: Blob, fileName?: string): string {
  if (blob.type && blob.type.startsWith('audio/')) {
    return blob.type.split(';')[0].trim().toLowerCase();
  }
  const ext = (fileName?.split('.').pop() || '').toLowerCase();
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'ogg') return 'audio/ogg';
  if (ext === 'm4a') return 'audio/mp4';
  if (ext === 'webm') return 'audio/webm';
  return 'audio/mpeg';
}

function blobToBase64Raw(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu file âm thanh.'));
    reader.readAsDataURL(blob);
  });
}

export async function transcribeAudioWithPersonalGemini(params: {
  blob: Blob;
  fileName?: string;
  preferredModel?: string;
}): Promise<{ transcript: string; model: string }> {
  const apiKey = sanitizeApiKey(getPersonalGeminiKey());
  if (!apiKey || !isLikelyValidGeminiKey(apiKey)) {
    throw new Error(
      'Cần nhập Gemini API Key cá nhân trong Hồ sơ / Cài đặt để dùng AI nghe và chép Transcript từ file audio.',
    );
  }
  if (!params.blob || params.blob.size === 0) {
    throw new Error('File âm thanh rỗng.');
  }
  if (params.blob.size > GEMINI_INLINE_RAW_LIMIT_BYTES) {
    const mb = (params.blob.size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `File audio (${mb}MB) vượt ngưỡng ~14.5MB xử lý inline trực tiếp của Gemini API (file vẫn upload R2 tới 25MB). Hãy nén nhẹ bitrate xuống ~64–96 kbps hoặc cắt theo từng Part rồi thử lại.`,
    );
  }

  const mimeType = inferAudioMimeType(params.blob, params.fileName);
  const base64 = await blobToBase64Raw(params.blob);

  const instruction = [
    'You are an expert Cambridge / English exam audio transcriber.',
    'Listen carefully to the ENTIRE audio recording from start to finish and transcribe it accurately.',
    'FORMATTING RULES:',
    '- Output ONLY the plain transcript text (NO JSON, NO markdown fences, NO extra commentary).',
    '- Put each speaker turn on its own line with clear speaker labels such as `Narrator:`, `Man:`, `Woman:`, `Speaker A:`, `Speaker B:`, or actual role/name if clearer.',
    '- Keep narrator introductions, question numbers (e.g. `Question 1. ...`), and context lines verbatim.',
    '- Insert natural pause markers like `[pause 3s]` or `[pause 10s]` only where the recording clearly pauses between parts/questions.',
    '- Preserve exact spelling of numbers, times, dates, prices, names, and addresses mentioned in the recording.',
  ].join('\n');

  const modelQueue =
    params.preferredModel && params.preferredModel !== 'auto'
      ? [params.preferredModel, ...GEMINI_MODELS.filter((m) => m !== params.preferredModel)]
      : [...GEMINI_MODELS];

  let lastError = 'Không thể kết nối tới Gemini API.';
  for (const model of modelQueue) {
    const urls = getGeminiGenerateContentUrls(apiKey, model);
    let modelInvalidKeyErrors = 0;

    for (let uIdx = 0; uIdx < urls.length; uIdx++) {
      try {
        const res = await fetch(urls[uIdx], {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: instruction },
                  { inline_data: { mime_type: mimeType, data: base64 } },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 16384,
            },
          }),
        });

        if (!res.ok) {
          const errBody = await res.text();
          if (isInvalidApiKeyError(res.status, errBody) || res.status === 403) {
            modelInvalidKeyErrors++;
            if (uIdx < urls.length - 1) continue;
            throw new Error(
              'Gemini API Key cá nhân không hợp lệ hoặc đã hết hạn. Hãy kiểm tra lại trong Cài đặt.',
            );
          }
          lastError = `Model ${model} lỗi (${res.status}): ${errBody.slice(0, 200)}`;
          break;
        }

        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!text) {
          lastError = `Model ${model} không trả về nội dung transcript.`;
          break;
        }

        return { transcript: text, model };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (modelInvalidKeyErrors >= urls.length) throw err;
        lastError = msg;
      }
    }
  }

  throw new Error(`Không thể chép Transcript tự động bằng Gemini. Chi tiết: ${lastError}`);
}

export interface ConvertImportAuditReport {
  importedCount: number;
  repairs: string[];
  missingImageIndices: number[];
  missingAudioIndices: number[];
  missingOptionImageIndices: number[];
  suspectAnswerIndices: number[];
}

const PASSAGE_BACKREF_RE =
  /^(?:\(|\[)?(?:same\s+(?:passage\s+)?as\s+above|same\s+text\s+as\s+above|see\s+(?:passage|text|audio)\s+above|như\s+trên|dùng\s+chung\s+(?:đoạn|bài|ngữ\s+liệu)\s+trên|giống\s+câu\s+trước)(?:\)|\])?\.?$/i;

const AUDIO_BLOCK_LOCAL_RE = /```audio\s*\r?\n([\s\S]*?)```/i;

function extractAudioUrlFromPassageLocal(passage: string): { hasAudio: boolean; hasUrl: boolean } {
  const m = passage.match(AUDIO_BLOCK_LOCAL_RE);
  if (!m) return { hasAudio: false, hasUrl: false };
  const urlMatch = m[1].match(/^\s*(?:url|src|audio)\s*:\s*(.*)$/im);
  const urlVal = urlMatch ? urlMatch[1].trim() : '';
  return { hasAudio: true, hasUrl: urlVal.length > 0 };
}

export function normalizeAndAuditConvertedQuestions(
  rawQuestions: DraftQuestion[],
  options?: { questionOffset?: number },
): { questions: DraftQuestion[]; report: ConvertImportAuditReport } {
  const offset = options?.questionOffset ?? 0;
  let writingPromotedCount = 0;
  let sharedPassageFixedCount = 0;
  let shortArrayFixedCount = 0;

  let activeSharedPassage = '';
  let activeBankSignature = '';

  const normalized = rawQuestions.map((q, idx) => {
    let nextQ: DraftQuestion = { ...q };
    let passageClean = (nextQ.passage || '').trim();

    // 1) Auto-repair PET Writing misclassified as mcq/short_answer
    if (
      nextQ.question_type !== 'writing' &&
      /<!--\s*PET_WRITING\s*:/i.test(passageClean || nextQ.content || '')
    ) {
      nextQ = {
        ...nextQ,
        question_type: 'writing',
        options: [],
        short_answers: undefined,
        correct_index: 0,
      };
      writingPromotedCount += 1;
    }

    // 2) Ensure short_answers is cleanly normalized array
    if (nextQ.question_type === 'short_answer') {
      const rawArr = Array.isArray(nextQ.short_answers)
        ? nextQ.short_answers.map((s) => String(s ?? '').trim()).filter(Boolean)
        : [];
      if (rawArr.length === 0) {
        shortArrayFixedCount += 1;
      }
      nextQ = {
        ...nextQ,
        options: [],
        short_answers: rawArr.length > 0 ? rawArr : ['0'],
      };
    }

    // 3) Detect explicit back-reference placeholder or missing shared passage in cluster
    const hadExplicitBackRef = Boolean(passageClean && PASSAGE_BACKREF_RE.test(passageClean));
    if (hadExplicitBackRef) {
      passageClean = '';
    }

    const bankSig =
      nextQ.options.length >= 7 ? nextQ.options.join('|').toLowerCase() : '';
    const hasAudio = AUDIO_BLOCK_LOCAL_RE.test(passageClean);

    if (passageClean) {
      const looksSharable =
        hasAudio ||
        passageClean.length >= 160 ||
        /\(\s*\d+\s*\)\s*_+|A\b[\s\S]{10,}\bH\b/.test(passageClean);
      activeSharedPassage = looksSharable ? passageClean : '';
      activeBankSignature = looksSharable ? bankSig : '';
    } else if (activeSharedPassage) {
      const isContinuationGap =
        /\b(?:gap|blank|chỗ\s*trống)\s*\(?\d+\)?|\(\s*\d+\s*\)/i.test(nextQ.content) &&
        /\(\s*\d+\s*\)/.test(activeSharedPassage);
      const isSameEightBank = Boolean(bankSig && activeBankSignature && bankSig === activeBankSignature);
      const prevQ = idx > 0 ? rawQuestions[idx - 1] : null;
      const isShortContinuation =
        nextQ.question_type === 'short_answer' &&
        (prevQ?.question_type === 'short_answer' || AUDIO_BLOCK_LOCAL_RE.test(activeSharedPassage));
      const isAudioContinuation =
        AUDIO_BLOCK_LOCAL_RE.test(activeSharedPassage) &&
        nextQ.question_type === 'mcq' &&
        nextQ.options.length === 3 &&
        !/^(?:NOTICE|SIGN|EMAIL|From:|SMS|LABEL|NOTE)/i.test(nextQ.content);

      if (
        hadExplicitBackRef ||
        isContinuationGap ||
        isSameEightBank ||
        isShortContinuation ||
        isAudioContinuation
      ) {
        passageClean = activeSharedPassage;
        sharedPassageFixedCount += 1;
      }
    }

    nextQ.passage = passageClean;
    return nextQ;
  });

  const missingImageIndices: number[] = [];
  const missingAudioIndices: number[] = [];
  const missingOptionImageIndices: number[] = [];
  const suspectAnswerIndices: number[] = [];

  normalized.forEach((q, idx) => {
    const globalIdx = offset + idx;
    if (q.needs_image && !q.image_url?.trim() && !hasVisualInQuestionOptions(q)) {
      missingImageIndices.push(globalIdx);
    }
    const audioInfo = extractAudioUrlFromPassageLocal(q.passage || '');
    if (audioInfo.hasAudio && !audioInfo.hasUrl) {
      missingAudioIndices.push(globalIdx);
    }
    if (
      Array.isArray(q.option_image_prompts) &&
      q.option_image_prompts.some((p) => Boolean(p?.trim())) &&
      !q.option_images?.some((u) => Boolean(u?.trim()))
    ) {
      missingOptionImageIndices.push(globalIdx);
    }
    if (
      q.question_type === 'short_answer' &&
      (!q.short_answers ||
        q.short_answers.length === 0 ||
        (q.short_answers.length === 1 &&
          q.short_answers[0] === '0' &&
          !/\b0\b|zero|bằng\s*0/i.test(q.explanation || '')))
    ) {
      suspectAnswerIndices.push(globalIdx);
    }
  });

  const repairs: string[] = [];
  if (writingPromotedCount > 0) {
    repairs.push(`Đã tự chuyển ${writingPromotedCount} câu có marker PET_WRITING sang dạng Writing`);
  }
  if (sharedPassageFixedCount > 0) {
    repairs.push(`Đã tự gán lại "passage" dùng chung cho ${sharedPassageFixedCount} câu cùng cụm`);
  }
  if (shortArrayFixedCount > 0) {
    repairs.push(`Đã chuẩn hóa mảng short_answers cho ${shortArrayFixedCount} câu điền từ`);
  }

  return {
    questions: normalized,
    report: {
      importedCount: normalized.length,
      repairs,
      missingImageIndices,
      missingAudioIndices,
      missingOptionImageIndices,
      suspectAnswerIndices,
    },
  };
}

export async function convertRawQuizWithAI(
  params: ConvertRawQuizPromptParams & {
    textContent?: string;
    files?: AttachedBinaryFile[];
    aiProvider?: AiProviderMode;
    azureModel?: string;
    geminiModel?: string;
  },
): Promise<{
  questions: DraftQuestion[];
  report: ConvertImportAuditReport;
  source: 'personal-key' | 'azure-server';
  model?: string;
}> {
  const personalKey = getPersonalGeminiKey();
  const hasBinaryFiles = Boolean(params.files?.length);
  const provider: AiProviderMode =
    params.aiProvider || (hasBinaryFiles && personalKey ? 'gemini' : 'azure');
  const convertPrompt = buildConvertRawQuizPrompt({
    ...params,
    textContent: undefined,
  });

  if (provider === 'azure') {
    if (hasBinaryFiles) {
      throw new Error(
        'Azure AI Server chỉ xử lý văn bản (.docx/.txt/.md hoặc text dán). Để chuyển đổi từ file PDF, Ảnh hoặc Audio (.mp3/.wav/.m4a), hãy chọn "Gemini API (Key cá nhân)" hoặc tab Copy Prompt.',
      );
    }
    const cleanSource = params.textContent?.trim();
    if (!cleanSource) {
      throw new Error('Vui lòng dán nội dung đề gốc hoặc tải lên tệp .docx/.txt/.md để chuyển đổi.');
    }

    const res = await cfAi.generateText({
      instructions: `${convertPrompt}\n\nQUY TẮC JSON CHO API: Trả về duy nhất 1 object JSON có dạng {"questions":[...]}.`,
      prompt: cleanSource,
      mode: params.azureModel || 'auto',
      taskType: 'complex',
      maxOutputTokens: 16000,
      jsonMode: true,
    });

    const parsed = parseQuestionsFromRawJson(res.text);
    const { questions: repaired, report } = normalizeAndAuditConvertedQuestions(parsed);
    return {
      questions: params.hasAnswers ? repaired : rebalanceMcqCorrectIndices(repaired),
      report,
      source: 'azure-server',
      model: res.modelUsed,
    };
  }

  if (!personalKey) {
    throw new Error(
      'Cần nhập Gemini API Key cá nhân trong Cài đặt để AI đọc trực tiếp PDF / Ảnh / Audio, hoặc chuyển sang Azure AI cho văn bản.',
    );
  }

  const { text, model } = await runPersonalGeminiJsonRequest({
    rawApiKey: personalKey,
    instruction: convertPrompt,
    textContent: params.textContent,
    files: params.files,
    responseSchema: GEMINI_RESPONSE_SCHEMA,
    emptyResultError: 'Model {model} không trả về kết quả chuyển đổi đề.',
    maxOutputTokens: 65536,
    preferredModel: params.geminiModel,
  });

  const parsed = parseQuestionsFromRawJson(text);
  const { questions: repaired, report } = normalizeAndAuditConvertedQuestions(parsed);
  return {
    questions: params.hasAnswers ? repaired : rebalanceMcqCorrectIndices(repaired),
    report,
    source: 'personal-key',
    model,
  };
}
