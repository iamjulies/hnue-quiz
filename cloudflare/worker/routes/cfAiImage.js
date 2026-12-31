import { jsonResponse, readJsonBodySafe } from '../lib/http.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

// ============================================================================
// 5d. WORKERS AI IMAGE GENERATION (/api/cf/ai-image)
// ============================================================================

const AI_IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
const AI_IMAGE_NUM_STEPS = 4;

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
  }
  return null;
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

  let aiResult;
  try {
    aiResult = await env.AI.run(AI_IMAGE_MODEL, {
      prompt: cleanPrompt,
      num_steps: AI_IMAGE_NUM_STEPS,
    });
  } catch (err) {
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

  let bytes = null;
  try {
    bytes = await extractAiImageBytes(aiResult);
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
    url: `https://cdn.iamjulies.id.vn/${key}`,
  });
}
