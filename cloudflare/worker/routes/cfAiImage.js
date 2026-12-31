import { jsonResponse, readJsonBodySafe } from '../lib/http.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

// ============================================================================
// 5d. WORKERS AI IMAGE GENERATION (/api/cf/ai-image)
// ============================================================================

const AI_IMAGE_PRIMARY_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const AI_IMAGE_FALLBACK_MODEL = '@cf/black-forest-labs/flux-1-schnell';
const AI_IMAGE_FALLBACK_STEPS = 6;
const AI_IMAGE_WIDTH = 768;
const AI_IMAGE_HEIGHT = 576;
const SAFE_PREFIX = 'Family-friendly black-and-white textbook line-art illustration of everyday objects: ';

const NSFW_SOFTEN_RULES = [
  [/\bgirlfriends?\b/gi, 'student'],
  [/\bboyfriends?\b/gi, 'student'],
  [/\bgirls?\b/gi, 'student'],
  [/\bboys?\b/gi, 'student'],
  [/\bwomen\b/gi, 'adult people'],
  [/\bwoman\b/gi, 'adult person'],
  [/\bmen\b/gi, 'adult people'],
  [/\bman\b/gi, 'adult person'],
  [/\blad(?:y|ies)\b/gi, 'adult person'],
  [/\bgentlem[ae]n\b/gi, 'adult person'],
  [/\bbedrooms?\b/gi, 'study room'],
  [/\bbedding\b/gi, 'desk cloth'],
  [/\bbeds?\b/gi, 'study desk'],
  [/\bbathrooms?\b/gi, 'washroom sink area'],
  [/\bbathtubs?\b/gi, 'water basin'],
  [/\bbath(?:ing|s)?\b/gi, 'outdoor walk'],
  [/\bshowers?\b/gi, 'park fountain'],
  [/\bswimsuits?\b/gi, 'outdoor sports jacket'],
  [/\bbikinis?\b/gi, 'outdoor jacket'],
  [/\bswimwear\b/gi, 'outdoor coat'],
  [/\bunderwear\b/gi, 'winter coat'],
  [/\blingerie\b/gi, 'wool coat'],
  [/\bshorts\b/gi, 'casual trousers'],
  [/\bnaked\b/gi, 'plain'],
  [/\bnude\b/gi, 'beige'],
  [/\bbare\b/gi, 'simple'],
  [/\bskin\b/gi, 'paper'],
  [/\bhot\b/gi, 'warm'],
  [/\bwet\b/gi, 'rainy'],
  [/\bwine\b/gi, 'juice cup'],
  [/\bbeer\b/gi, 'juice cup'],
  [/\bcocktails?\b/gi, 'fruit juice cup'],
  [/\bchampagne\b/gi, 'sparkling water glass'],
  [/\bwhiskey\b/gi, 'tea cup'],
  [/\balcohol\b/gi, 'beverage'],
  [/\bknives\b/gi, 'spoons'],
  [/\bknife\b/gi, 'spoon'],
  [/\bguns?\b/gi, 'camera'],
  [/\bweapons?\b/gi, 'tool'],
  [/\bblood\b/gi, 'paint'],
];

function isNsfwFilterError(err) {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /\b8007\b|nsfw|safety\s*filter|inappropriate\s*content/i.test(msg);
}

function softenPromptForNsfwRetry(prompt) {
  let softened = String(prompt || '').trim();
  for (const [pattern, replacement] of NSFW_SOFTEN_RULES) {
    softened = softened.replace(pattern, replacement);
  }
  softened = softened.replace(/\s+/g, ' ').trim();
  if (!softened.toLowerCase().startsWith('family-friendly black-and-white textbook')) {
    softened = `${SAFE_PREFIX}${softened}`;
  }
  return softened.slice(0, 650);
}

function decodeBase64ToBytes(rawBase64) {
  const clean = String(rawBase64 || '')
    .trim()
    .replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!clean) return null;
  const binStr = atob(clean);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

async function extractAiImageBytes(aiResult) {
  if (!aiResult) return null;
  if (aiResult instanceof Uint8Array) return aiResult;
  if (aiResult instanceof ArrayBuffer) return new Uint8Array(aiResult);
  if (ArrayBuffer.isView(aiResult)) {
    return new Uint8Array(aiResult.buffer, aiResult.byteOffset, aiResult.byteLength);
  }
  if (typeof aiResult === 'string') {
    return decodeBase64ToBytes(aiResult);
  }
  if (typeof Response !== 'undefined' && aiResult instanceof Response) {
    return new Uint8Array(await aiResult.arrayBuffer());
  }
  if (typeof aiResult.getReader === 'function') {
    return new Uint8Array(await new Response(aiResult).arrayBuffer());
  }
  if (typeof aiResult === 'object') {
    if (typeof aiResult.image === 'string') {
      return decodeBase64ToBytes(aiResult.image);
    }
    if (aiResult.image instanceof Uint8Array) {
      return aiResult.image;
    }
    if (aiResult.result && typeof aiResult.result.image === 'string') {
      return decodeBase64ToBytes(aiResult.result.image);
    }
  }
  return null;
}

async function runImageGenerationWithFallback(env, promptText) {
  const form = new FormData();
  form.append('prompt', promptText);
  form.append('width', String(AI_IMAGE_WIDTH));
  form.append('height', String(AI_IMAGE_HEIGHT));
  const formResponse = new Response(form);
  const formContentType = formResponse.headers.get('content-type') || '';

  try {
    const primaryRes = await env.AI.run(AI_IMAGE_PRIMARY_MODEL, {
      multipart: {
        body: formResponse.body,
        ...(formContentType ? { contentType: formContentType } : {}),
      },
    });
    return { result: primaryRes, model: AI_IMAGE_PRIMARY_MODEL };
  } catch (primaryErr) {
    if (isNsfwFilterError(primaryErr)) {
      throw primaryErr;
    }
    // Fallback to flux-1-schnell (steps: 6) if flux-2-klein-4b errors (schema/unavailable/transient)
    const fallbackRes = await env.AI.run(AI_IMAGE_FALLBACK_MODEL, {
      prompt: promptText,
      steps: AI_IMAGE_FALLBACK_STEPS,
    });
    return { result: fallbackRes, model: AI_IMAGE_FALLBACK_MODEL };
  }
}

function detectImageFormatFromBytes(bytes) {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return { ext: 'png', contentType: 'image/png' };
}

export async function handleCfAiImage(request, env, userId, method) {
  if (method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (!env.AI) {
    return jsonResponse({ error: 'Workers AI binding (AI) is not configured' }, 500);
  }
  if (!env.R2_CDN) {
    return jsonResponse({ error: 'R2_CDN binding missing' }, 500);
  }

  const rl = await checkKvRateLimit(env, {
    scope: 'ai_image',
    key: userId,
    limit: 30,
    windowSeconds: 600,
    message: 'Bạn đã tạo quá nhiều tranh AI trong 10 phút. Vui lòng đợi ít phút rồi thử lại.',
  });
  if (!rl.allowed) {
    return rateLimitResponse(rl);
  }

  const body = await readJsonBodySafe(request);
  const rawPrompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!rawPrompt) {
    return jsonResponse({ error: 'Thiếu nội dung prompt mô tả tranh cần vẽ.' }, 400);
  }

  const cleanPrompt = rawPrompt.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 650);

  let aiOutcome;
  try {
    aiOutcome = await runImageGenerationWithFallback(env, cleanPrompt);
  } catch (err) {
    if (isNsfwFilterError(err)) {
      const softenedPrompt = softenPromptForNsfwRetry(cleanPrompt);
      try {
        aiOutcome = await runImageGenerationWithFallback(env, softenedPrompt);
      } catch (retryErr) {
        if (isNsfwFilterError(retryErr)) {
          return jsonResponse(
            {
              error:
                'Mô tả bị bộ lọc an toàn Workers AI (8007) chặn sau khi tự làm mềm. Giữ nguyên SVG fallback hoặc sửa mô tả trung tính hơn để vẽ lại.',
              code: 'NSFW_FILTERED',
            },
            422,
          );
        }
        return jsonResponse(
          {
            error:
              retryErr instanceof Error && retryErr.message
                ? `Lỗi Workers AI khi vẽ tranh: ${retryErr.message}`
                : 'Workers AI không phản hồi khi tạo ảnh.',
          },
          502,
        );
      }
    } else {
      return jsonResponse(
        {
          error:
            err instanceof Error && err.message
              ? `Lỗi Workers AI khi vẽ tranh: ${err.message}`
              : 'Workers AI không phản hồi khi tạo ảnh.',
        },
        502,
      );
    }
  }

  let bytes = null;
  try {
    bytes = await extractAiImageBytes(aiOutcome?.result);
  } catch {
    bytes = null;
  }

  if (!bytes || bytes.byteLength < 64) {
    return jsonResponse({ error: 'Workers AI trả về dữ liệu ảnh không hợp lệ.' }, 502);
  }

  const { ext, contentType } = detectImageFormatFromBytes(bytes);
  const safeUserSeg = String(userId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
  const key = `quiz-images/${safeUserSeg}/${crypto.randomUUID()}.${ext}`;

  await env.R2_CDN.put(key, bytes, {
    httpMetadata: {
      contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });

  return jsonResponse({
    ok: true,
    key,
    model: aiOutcome?.model || AI_IMAGE_PRIMARY_MODEL,
    url: `https://cdn.iamjulies.id.vn/${key}`,
  });
}
