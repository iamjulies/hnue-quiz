import { hasPremiumAiAccess } from '../lib/auth.js';
import { jsonResponse, readJsonBodySafe } from '../lib/http.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

// ============================================================================
// 5d. AZURE MICROSOFT FOUNDRY AI TEXT ROUTER (/api/cf/ai-generate)
// ============================================================================

const DEFAULT_AZURE_FOUNDRY_ENDPOINT = 'https://duwchao-2176-resource.services.ai.azure.com';
const DEFAULT_CHEAP_MODEL = 'gpt-5.4-nano';
const MINI_FALLBACK_CANDIDATES = ['gpt-5.4-mini', 'gpt-5-mini'];
const DEFAULT_ADMIN_MODELS = ['gpt-5.4-nano', 'gpt-5.4-mini', 'gpt-5-mini', 'gpt-5.4'];

const MAX_PROMPT_CHARS = 110_000;
const MAX_INSTRUCTIONS_CHARS = 35_000;
const AZURE_REQUEST_TIMEOUT_MS = 120_000;

function parseAllowedModels(env) {
  const raw =
    typeof env.AZURE_FOUNDRY_ALLOWED_MODELS === 'string'
      ? env.AZURE_FOUNDRY_ALLOWED_MODELS.trim()
      : '';
  if (!raw) {
    return {
      configured: false,
      models: [DEFAULT_CHEAP_MODEL],
      adminModels: [...DEFAULT_ADMIN_MODELS],
    };
  }
  const parsed = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parsed.includes(DEFAULT_CHEAP_MODEL)) {
    parsed.unshift(DEFAULT_CHEAP_MODEL);
  }
  const unique = Array.from(new Set(parsed));
  return {
    configured: true,
    models: unique,
    adminModels: unique,
  };
}

function buildModelAttemptOrder({ mode, taskType, hasPremium, env }) {
  const { models, adminModels } = parseAllowedModels(env);
  const cleanMode = typeof mode === 'string' ? mode.trim() : 'auto';
  const cleanTaskType = taskType === 'complex' ? 'complex' : 'fast';

  // Regular (free-tier) users are strictly restricted to gpt-5.4-nano.
  if (!hasPremium) {
    if (cleanMode && cleanMode !== 'auto' && cleanMode !== DEFAULT_CHEAP_MODEL) {
      return {
        errorStatus: 403,
        errorCode: 'VIP_MODEL_REQUIRED',
        errorMessage:
          'Model cao cấp chỉ dành cho tài khoản VIP / Admin. Tài khoản miễn phí sử dụng GPT-5.4 Nano.',
      };
    }
    return { models: [DEFAULT_CHEAP_MODEL] };
  }

  if (!cleanMode || cleanMode === 'auto') {
    const miniCandidate = MINI_FALLBACK_CANDIDATES.find((m) => models.includes(m));
    if (cleanTaskType === 'complex' && miniCandidate) {
      return { models: [miniCandidate, DEFAULT_CHEAP_MODEL] };
    }
    return { models: [DEFAULT_CHEAP_MODEL] };
  }

  if (!adminModels.includes(cleanMode)) {
    return {
      errorStatus: 400,
      errorMessage: `Model "${cleanMode}" chưa nằm trong danh sách cho phép (AZURE_FOUNDRY_ALLOWED_MODELS).`,
    };
  }

  return {
    models: cleanMode === DEFAULT_CHEAP_MODEL ? [DEFAULT_CHEAP_MODEL] : [cleanMode, DEFAULT_CHEAP_MODEL],
  };
}

function extractResponseText(data) {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const chunks = [];
  if (Array.isArray(data.output)) {
    for (const item of data.output) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.text === 'string' && item.text.trim()) {
        chunks.push(item.text);
      }
      if (Array.isArray(item.content)) {
        for (const part of item.content) {
          if (!part || typeof part !== 'object') continue;
          if (typeof part.text === 'string' && part.text.trim()) {
            chunks.push(part.text);
          } else if (typeof part.output_text === 'string' && part.output_text.trim()) {
            chunks.push(part.output_text);
          }
        }
      }
    }
  }
  if (chunks.length > 0) {
    return chunks.join('\n').trim();
  }
  const chatContent = data?.choices?.[0]?.message?.content;
  if (typeof chatContent === 'string' && chatContent.trim()) {
    return chatContent.trim();
  }
  return '';
}

async function callAzureFoundryResponses({
  endpoint,
  apiKey,
  model,
  instructions,
  prompt,
  maxOutputTokens,
  jsonMode,
}) {
  const url = `${endpoint}/openai/v1/responses`;
  const wantsJsonFormat = Boolean(jsonMode && /json/i.test(`${instructions}\n${prompt}`));
  const isGpt5Family = /^gpt-5/i.test(model);

  const attemptCall = async (useJsonFormat, useReasoningEffort) => {
    const body = {
      model,
      input: prompt,
      max_output_tokens: maxOutputTokens,
    };
    if (instructions) {
      body.instructions = instructions;
    }
    if (useReasoningEffort) {
      body.reasoning = { effort: 'low' };
    }
    if (useJsonFormat) {
      body.text = { format: { type: 'json_object' } };
    }

    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), AZURE_REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        const errDetail =
          payload?.error?.message ||
          payload?.message ||
          payload?.error ||
          `HTTP ${res.status}`;
        const err = new Error(String(errDetail));
        err.status = res.status;
        err.code = payload?.error?.code ? String(payload.error.code) : undefined;
        throw err;
      }

      const text = extractResponseText(payload);
      if (!text) {
        const emptyErr = new Error(`Model ${model} không trả về nội dung văn bản.`);
        emptyErr.status = 502;
        throw emptyErr;
      }

      return {
        text,
        modelUsed: typeof payload?.model === 'string' && payload.model.trim() ? payload.model : model,
        usage: payload?.usage ?? null,
      };
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        (err.name === 'AbortError' ||
          (typeof err.message === 'string' && /aborted/i.test(err.message)))
      ) {
        const timeoutErr = new Error(
          'Timeout khi chờ Azure AI phản hồi (> 120s). Hãy giảm số câu mỗi lượt hoặc thử lại.',
        );
        timeoutErr.status = 504;
        timeoutErr.code = 'AZURE_TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timerId);
    }
  };

  try {
    return await attemptCall(wantsJsonFormat, isGpt5Family);
  } catch (err) {
    // Some Foundry models reject `text.format` or `reasoning` with HTTP 400; retry safely without optional flags.
    if (err && typeof err === 'object' && err.status === 400 && (wantsJsonFormat || isGpt5Family)) {
      return await attemptCall(false, false);
    }
    throw err;
  }
}

export async function handleCfAiGenerate(request, env, userId, authUser, method) {
  if (method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const apiKey =
    typeof env.AZURE_FOUNDRY_API_KEY === 'string' ? env.AZURE_FOUNDRY_API_KEY.trim() : '';
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'Azure AI Server chưa được cấu hình AZURE_FOUNDRY_API_KEY trên Cloudflare Worker.',
      },
      503,
    );
  }

  const hasPremium = hasPremiumAiAccess(authUser, env);

  const burstRl = await checkKvRateLimit(env, {
    scope: hasPremium ? 'ai_generate_admin_burst' : 'ai_generate_burst',
    key: userId,
    limit: hasPremium ? 60 : 8,
    windowSeconds: 600,
    message:
      'Bạn đã gửi quá 8 yêu cầu AI Server trong 10 phút. Vui lòng đợi ít phút hoặc chuyển sang tab Copy Prompt.',
  });
  if (!burstRl.allowed) {
    return rateLimitResponse(burstRl);
  }

  const dailyRl = await checkKvRateLimit(env, {
    scope: hasPremium ? 'ai_generate_admin_daily' : 'ai_generate_daily',
    key: userId,
    limit: hasPremium ? 400 : 15,
    windowSeconds: 86400,
    message:
      'Bạn đã dùng hết 15 lượt Azure AI Server miễn phí hôm nay. Hãy dùng tab Copy Prompt (Free vô hạn) hoặc nhập Gemini Key cá nhân.',
  });
  if (!dailyRl.allowed) {
    return rateLimitResponse(dailyRl);
  }

  const body = await readJsonBodySafe(request);
  const rawPrompt =
    typeof body?.prompt === 'string'
      ? body.prompt
      : typeof body?.input === 'string'
        ? body.input
        : '';
  const rawInstructions = typeof body?.instructions === 'string' ? body.instructions : '';

  const cleanPrompt = rawPrompt.trim();
  const cleanInstructions = rawInstructions.trim();

  if (!cleanPrompt) {
    return jsonResponse({ error: 'Thiếu nội dung prompt gửi lên Azure AI Server.' }, 400);
  }
  if (cleanPrompt.length > MAX_PROMPT_CHARS || cleanInstructions.length > MAX_INSTRUCTIONS_CHARS) {
    return jsonResponse(
      {
        error:
          'Nội dung tài liệu vượt quá giới hạn ký tự cho phép. Hãy chia nhỏ tài liệu trước khi tạo.',
      },
      413,
    );
  }

  const routing = buildModelAttemptOrder({
    mode: body?.mode,
    taskType: body?.taskType,
    hasPremium,
    env,
  });
  if (routing.errorStatus) {
    return jsonResponse(
      {
        error: routing.errorMessage,
        ...(routing.errorCode ? { code: routing.errorCode } : {}),
      },
      routing.errorStatus,
    );
  }

  const maxTokensCap = hasPremium ? 20_000 : 12_000;
  const requestedTokens = Number(body?.maxOutputTokens);
  const boundedMaxTokens = Number.isFinite(requestedTokens)
    ? Math.max(512, Math.min(maxTokensCap, Math.round(requestedTokens)))
    : 8192;

  const endpoint =
    typeof env.AZURE_FOUNDRY_ENDPOINT === 'string' && env.AZURE_FOUNDRY_ENDPOINT.trim()
      ? env.AZURE_FOUNDRY_ENDPOINT.trim().replace(/\/+$/, '')
      : DEFAULT_AZURE_FOUNDRY_ENDPOINT;

  let lastError = null;
  for (const model of routing.models) {
    try {
      const outcome = await callAzureFoundryResponses({
        endpoint,
        apiKey,
        model,
        instructions: cleanInstructions,
        prompt: cleanPrompt,
        maxOutputTokens: boundedMaxTokens,
        jsonMode: Boolean(body?.jsonMode),
      });
      return jsonResponse({
        ok: true,
        text: outcome.text,
        modelUsed: outcome.modelUsed,
        usage: outcome.usage,
      });
    } catch (err) {
      lastError = err;
    }
  }

  const status =
    lastError && typeof lastError === 'object' && typeof lastError.status === 'number'
      ? lastError.status === 429
        ? 429
        : lastError.status === 504
          ? 504
          : 502
      : 502;
  const errMsg =
    lastError instanceof Error && lastError.message
      ? lastError.message
      : 'Không thể kết nối tới Azure Microsoft Foundry.';

  return jsonResponse(
    {
      error: `Azure AI Server gặp lỗi: ${errMsg}`,
      ...(status === 429 ? { retryAfter: 5 } : {}),
    },
    status,
  );
}
