import { isAdminUser } from '../lib/auth.js';
import { CORS_HEADERS } from '../lib/constants.js';
import { jsonResponse, randomHex32, readJsonBodySafe } from '../lib/http.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

// ============================================================================
// 5b. R2 MEDIA STORAGE (/api/cf/media/* + signed /media/view)
// ============================================================================

const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
const AUDIO_MEDIA_MAX_BYTES = 25 * 1024 * 1024;

const ALLOWED_MEDIA_BUCKETS = new Set(['question-images', 'omr-scans', 'listening-audio']);

const ALLOWED_MEDIA_MIME = new Map([
  ['image/webp', { contentType: 'image/webp', ext: 'webp', kind: 'image' }],
  ['image/png', { contentType: 'image/png', ext: 'png', kind: 'image' }],
  ['image/jpeg', { contentType: 'image/jpeg', ext: 'jpg', kind: 'image' }],
  ['image/jpg', { contentType: 'image/jpeg', ext: 'jpg', kind: 'image' }],
]);

const ALLOWED_MEDIA_EXT = new Map([
  ['webp', { contentType: 'image/webp', ext: 'webp', kind: 'image' }],
  ['png', { contentType: 'image/png', ext: 'png', kind: 'image' }],
  ['jpg', { contentType: 'image/jpeg', ext: 'jpg', kind: 'image' }],
  ['jpeg', { contentType: 'image/jpeg', ext: 'jpg', kind: 'image' }],
]);

const ALLOWED_AUDIO_MIME = new Map([
  ['audio/mpeg', { contentType: 'audio/mpeg', ext: 'mp3', kind: 'audio' }],
  ['audio/mp3', { contentType: 'audio/mpeg', ext: 'mp3', kind: 'audio' }],
  ['audio/wav', { contentType: 'audio/wav', ext: 'wav', kind: 'audio' }],
  ['audio/x-wav', { contentType: 'audio/wav', ext: 'wav', kind: 'audio' }],
  ['audio/ogg', { contentType: 'audio/ogg', ext: 'ogg', kind: 'audio' }],
  ['audio/mp4', { contentType: 'audio/mp4', ext: 'm4a', kind: 'audio' }],
  ['audio/x-m4a', { contentType: 'audio/mp4', ext: 'm4a', kind: 'audio' }],
  ['audio/webm', { contentType: 'audio/webm', ext: 'webm', kind: 'audio' }],
]);

const ALLOWED_AUDIO_EXT = new Map([
  ['mp3', { contentType: 'audio/mpeg', ext: 'mp3', kind: 'audio' }],
  ['wav', { contentType: 'audio/wav', ext: 'wav', kind: 'audio' }],
  ['ogg', { contentType: 'audio/ogg', ext: 'ogg', kind: 'audio' }],
  ['m4a', { contentType: 'audio/mp4', ext: 'm4a', kind: 'audio' }],
  ['webm', { contentType: 'audio/webm', ext: 'webm', kind: 'audio' }],
]);

function getMediaSigningSecret(env) {
  return String(
    env.MEDIA_SIGNING_SECRET ||
      env.SUPABASE_JWT_SECRET ||
      env.ADMIN_SYNC_SECRET ||
      env.SYNC_SECRET ||
      env.SUPABASE_SERVICE_ROLE_KEY ||
      '',
  ).trim();
}

async function importMediaHmacKey(secret, usage) {
  return await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  );
}

async function signMediaViewParams(env, key, expSec) {
  const secret = getMediaSigningSecret(env);
  if (!secret) throw new Error('Missing server signing secret for R2 media view');
  const cryptoKey = await importMediaHmacKey(secret, 'sign');
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(`${key}|${expSec}`),
  );
  return Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyMediaViewSignature(env, key, expStr, sigHex) {
  const secret = getMediaSigningSecret(env);
  if (!secret || !key || !expStr || !sigHex) return false;
  const expNum = Number(expStr);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  if (!/^[0-9a-f]{64}$/i.test(sigHex)) return false;
  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    sigBytes[i] = parseInt(sigHex.slice(i * 2, i * 2 + 2), 16);
  }
  const cryptoKey = await importMediaHmacKey(secret, 'verify');
  return await crypto.subtle.verify(
    'HMAC',
    cryptoKey,
    sigBytes,
    new TextEncoder().encode(`${key}|${Math.trunc(expNum)}`),
  );
}

function normalizeIncomingMediaKey(rawInput) {
  let s = String(rawInput || '').trim();
  if (!s) return '';
  if (s.startsWith('https://') || s.startsWith('http://')) {
    try {
      s = new URL(s).pathname;
    } catch {
      return '';
    }
  }
  s = s.replace(/^r2:/i, '').replace(/^\/+/, '');
  try {
    s = decodeURIComponent(s);
  } catch {
    // keep raw if malformed escape
  }
  return s;
}

function resolveMediaFormat(rawMime, rawExtOrFilename, bucket = '') {
  const cleanMime = String(rawMime || '').split(';')[0].trim().toLowerCase();
  const candidate = String(rawExtOrFilename || '').trim().toLowerCase();
  const dotIdx = candidate.lastIndexOf('.');
  const ext = (dotIdx !== -1 ? candidate.slice(dotIdx + 1) : candidate).replace(/[^a-z0-9]/g, '');

  if (bucket === 'listening-audio') {
    if (ALLOWED_AUDIO_MIME.has(cleanMime)) return ALLOWED_AUDIO_MIME.get(cleanMime);
    if (ALLOWED_AUDIO_EXT.has(ext)) return ALLOWED_AUDIO_EXT.get(ext);
    return null;
  }

  if (ALLOWED_MEDIA_MIME.has(cleanMime)) {
    return ALLOWED_MEDIA_MIME.get(cleanMime);
  }
  if (ALLOWED_MEDIA_EXT.has(ext)) {
    return ALLOWED_MEDIA_EXT.get(ext);
  }
  return null;
}

export async function handleCfMedia(request, env, url, subPath, userId, authUser, method) {
  if (!env.R2_CDN) {
    return jsonResponse({ error: 'R2_CDN binding missing' }, 500);
  }
  const isAdm = isAdminUser(authUser);

  if (subPath === '/media/upload' && (method === 'POST' || method === 'PUT')) {
    const rl = await checkKvRateLimit(env, {
      scope: 'media_upload',
      key: userId,
      limit: 25,
      windowSeconds: 300,
      message: 'Bạn tải ảnh lên quá nhiều lần trong thời gian ngắn. Vui lòng đợi vài phút.',
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const contentTypeHeader = (request.headers.get('content-type') || '').toLowerCase();
    let bucket = (url.searchParams.get('bucket') || '').trim();
    let attemptId = (url.searchParams.get('attempt_id') || url.searchParams.get('attemptId') || '').trim();
    let extHint = (url.searchParams.get('ext') || url.searchParams.get('filename') || '').trim();
    let nameHint = (url.searchParams.get('name') || url.searchParams.get('title') || '').trim();
    let mimeHint = '';
    let bytes = null;

    if (contentTypeHeader.includes('multipart/form-data')) {
      let formData;
      try {
        formData = await request.formData();
      } catch {
        return jsonResponse({ error: 'Invalid multipart/form-data payload' }, 400);
      }
      const file = formData.get('file');
      if (!file || typeof file.arrayBuffer !== 'function') {
        return jsonResponse({ error: 'Missing file field in FormData' }, 400);
      }
      if (!bucket) bucket = String(formData.get('bucket') || '').trim();
      if (!attemptId) {
        attemptId = String(formData.get('attempt_id') || formData.get('attemptId') || '').trim();
      }
      if (!extHint) {
        extHint = String(formData.get('ext') || formData.get('filename') || file.name || '').trim();
      }
      if (!nameHint) {
        nameHint = String(formData.get('name') || formData.get('title') || file.name || '').trim();
      }
      mimeHint = file.type || '';
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      mimeHint = contentTypeHeader;
      bytes = new Uint8Array(await request.arrayBuffer());
    }

    if (!ALLOWED_MEDIA_BUCKETS.has(bucket)) {
      return jsonResponse(
        { error: 'Invalid bucket (must be question-images, omr-scans, or listening-audio)' },
        400,
      );
    }

    const fmt = resolveMediaFormat(mimeHint, extHint, bucket);
    if (!fmt) {
      return jsonResponse(
        {
          error:
            bucket === 'listening-audio'
              ? 'Unsupported audio format (only mp3, wav, ogg, m4a, webm allowed)'
              : 'Unsupported image format (only webp, png, jpeg allowed)',
        },
        400,
      );
    }

    if (!bytes || bytes.byteLength === 0) {
      return jsonResponse({ error: 'Empty file payload' }, 400);
    }
    const maxAllowedBytes =
      bucket === 'listening-audio' ? AUDIO_MEDIA_MAX_BYTES : MEDIA_MAX_BYTES;
    if (bytes.byteLength > maxAllowedBytes) {
      return jsonResponse(
        {
          error:
            bucket === 'listening-audio'
              ? 'Audio file too large (max 25MB)'
              : 'Image too large (max 5MB after compression)',
        },
        413,
      );
    }

    const safeAttemptId = attemptId.replace(/[^a-zA-Z0-9_-]/g, '');
    const key =
      bucket === 'listening-audio'
        ? `media/listening-audio/${userId}/${Date.now()}-${randomHex32().slice(0, 8)}.${fmt.ext}`
        : bucket === 'question-images'
          ? `media/question-images/${userId}/${Date.now()}-${randomHex32().slice(0, 8)}.${fmt.ext}`
          : `media/omr-scans/${userId}/${safeAttemptId || Date.now()}.${fmt.ext}`;

    const isPublicBucket = bucket === 'question-images' || bucket === 'listening-audio';
    const cleanOriginalName = (nameHint || extHint || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/^.*[\\/]/, '')
      .trim()
      .slice(0, 160);
    await env.R2_CDN.put(key, bytes, {
      httpMetadata: {
        contentType: fmt.contentType,
        cacheControl: isPublicBucket
          ? 'public, max-age=31536000, immutable'
          : 'private, max-age=3600',
      },
      customMetadata: {
        ownerId: userId,
        ...(cleanOriginalName ? { originalName: cleanOriginalName } : {}),
      },
    });

    if (isPublicBucket) {
      return jsonResponse({
        ok: true,
        key,
        publicUrl: `https://cdn.iamjulies.id.vn/${key}`,
      });
    }

    return jsonResponse({
      ok: true,
      key,
      storagePath: `r2:${key}`,
    });
  }

  if (subPath === '/media' && method === 'GET') {
    const action = (url.searchParams.get('action') || 'list').trim().toLowerCase();
    if (action !== 'list') {
      return jsonResponse({ error: 'Unknown media GET action' }, 400);
    }

    const kind = url.searchParams.get('kind') === 'audio' ? 'audio' : 'image';
    const requestedScope = (url.searchParams.get('scope') || '').trim().toLowerCase();
    const includeAll = isAdm && requestedScope === 'all';
    const safeUserSeg = String(userId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
    const limitParam = Number(url.searchParams.get('limit'));
    const maxItems = Number.isFinite(limitParam)
      ? Math.min(200, Math.max(10, Math.round(limitParam)))
      : 100;

    const scanPrefixes =
      kind === 'audio'
        ? includeAll
          ? ['media/listening-audio/', 'listening-audio/', 'audio/listening/']
          : [`media/listening-audio/${userId}/`, `listening-audio/${userId}/`, 'audio/listening/']
        : includeAll
          ? ['media/question-images/', 'question-images/', 'quiz-images/']
          : [
              `media/question-images/${userId}/`,
              `question-images/${userId}/`,
              `quiz-images/${safeUserSeg}/`,
            ];

    const itemMap = new Map();
    for (const prefix of scanPrefixes) {
      let cursor;
      let page = 0;
      const isSharedTtsPrefix = prefix === 'audio/listening/' && !includeAll;

      do {
        const listed = await env.R2_CDN.list({
          prefix,
          limit: 400,
          ...(cursor ? { cursor } : {}),
          include: ['customMetadata', 'httpMetadata'],
        });
        for (const obj of listed.objects || []) {
          if (!obj || !obj.key || obj.key.endsWith('/')) continue;
          const meta = obj.customMetadata || {};
          if (isSharedTtsPrefix && meta.ownerId !== userId && meta.createdBy !== userId) {
            continue;
          }
          if (itemMap.has(obj.key)) continue;

          const fileTail = obj.key.split('/').pop() || obj.key;
          const isAiGenerated =
            obj.key.startsWith('quiz-images/') ||
            obj.key.startsWith('audio/listening/') ||
            Boolean(meta.prompt) ||
            Boolean(meta.provider);
          const displayName = (
            meta.originalName ||
            meta.title ||
            meta.prompt ||
            fileTail
          )
            .toString()
            .trim();

          itemMap.set(obj.key, {
            key: obj.key,
            url: `https://cdn.iamjulies.id.vn/${obj.key}`,
            name: displayName || fileTail,
            ...(meta.prompt ? { prompt: String(meta.prompt) } : {}),
            size: Number(obj.size ?? 0),
            uploadedAt:
              obj.uploaded instanceof Date
                ? obj.uploaded.toISOString()
                : String(obj.uploaded || ''),
            contentType: obj.httpMetadata?.contentType || '',
            source: isAiGenerated ? 'ai' : 'upload',
          });
        }
        cursor = listed.truncated ? listed.cursor : undefined;
        page += 1;
      } while (cursor && page < 3);
    }

    const sortedItems = Array.from(itemMap.values())
      .sort((a, b) => Date.parse(b.uploadedAt || '0') - Date.parse(a.uploadedAt || '0'))
      .slice(0, maxItems);

    return jsonResponse({
      ok: true,
      kind,
      scope: includeAll ? 'all' : 'mine',
      isAdmin: isAdm,
      items: sortedItems,
    });
  }

  if (subPath === '/media/view' && (method === 'GET' || method === 'HEAD')) {
    const key = normalizeIncomingMediaKey(url.searchParams.get('key'));
    if (!key) return jsonResponse({ error: 'Missing key' }, 400);

    const canAccess =
      isAdm ||
      key.startsWith(`media/omr-scans/${userId}/`) ||
      key.startsWith(`media/question-images/${userId}/`) ||
      key.startsWith(`media/listening-audio/${userId}/`);
    if (!canAccess) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    if (url.searchParams.get('sign') === '1') {
      const head = await env.R2_CDN.head(key);
      if (!head) return jsonResponse({ error: 'Object not found' }, 404);
      const expSec = Math.floor(Date.now() / 1000) + 300;
      const sig = await signMediaViewParams(env, key, expSec);
      const signedUrl =
        `${url.origin}/media/view?key=${encodeURIComponent(key)}` +
        `&exp=${expSec}&sig=${sig}`;
      return jsonResponse({ ok: true, key, signedUrl, expiresIn: 300 });
    }

    const obj = await env.R2_CDN.get(key);
    if (!obj) return jsonResponse({ error: 'Object not found' }, 404);
    return new Response(method === 'HEAD' ? null : obj.body, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'private, max-age=300',
      },
    });
  }

  if ((subPath === '/media' || subPath === '/media/delete') && method === 'DELETE') {
    const body = await readJsonBodySafe(request);
    const rawKeys = [];
    const qKey = url.searchParams.get('key');
    if (qKey) rawKeys.push(qKey);
    if (typeof body?.key === 'string') rawKeys.push(body.key);
    if (Array.isArray(body?.keys)) rawKeys.push(...body.keys);

    const normalizedKeys = Array.from(
      new Set(rawKeys.map((k) => normalizeIncomingMediaKey(k)).filter(Boolean)),
    );
    if (normalizedKeys.length === 0) {
      return jsonResponse({ ok: true, deleted: 0 });
    }

    const safeUserSeg = String(userId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
    const authorizedKeys = [];
    for (const k of normalizedKeys) {
      if (isAdm) {
        if (
          k.startsWith('media/') ||
          k.startsWith('quiz-images/') ||
          k.startsWith('question-images/') ||
          k.startsWith('listening-audio/') ||
          k.startsWith('audio/listening/')
        ) {
          authorizedKeys.push(k);
        }
        continue;
      }
      if (
        k.startsWith(`media/question-images/${userId}/`) ||
        k.startsWith(`question-images/${userId}/`) ||
        k.startsWith(`media/omr-scans/${userId}/`) ||
        k.startsWith(`media/listening-audio/${userId}/`) ||
        k.startsWith(`listening-audio/${userId}/`) ||
        k.startsWith(`quiz-images/${safeUserSeg}/`)
      ) {
        authorizedKeys.push(k);
        continue;
      }
      if (k.startsWith('audio/listening/')) {
        try {
          const head = await env.R2_CDN.head(k);
          if (
            head &&
            (head.customMetadata?.ownerId === userId || head.customMetadata?.createdBy === userId)
          ) {
            authorizedKeys.push(k);
          }
        } catch {
          // ignore head error
        }
      }
    }
    if (authorizedKeys.length === 0) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    await env.R2_CDN.delete(authorizedKeys);
    return jsonResponse({ ok: true, deleted: authorizedKeys.length });
  }

  return jsonResponse({ error: 'Method not allowed or unknown media route' }, 405);
}

export async function handlePublicMediaSignedView(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (!env.R2_CDN) {
    return jsonResponse({ error: 'R2_CDN binding missing' }, 500);
  }
  const key = normalizeIncomingMediaKey(url.searchParams.get('key'));
  const expStr = (url.searchParams.get('exp') || '').trim();
  const sigHex = (url.searchParams.get('sig') || '').trim();

  const valid = await verifyMediaViewSignature(env, key, expStr, sigHex);
  if (!valid) {
    return jsonResponse({ error: 'Invalid or expired media signature' }, 403);
  }

  const obj = await env.R2_CDN.get(key);
  if (!obj) {
    return jsonResponse({ error: 'Object not found' }, 404);
  }
  return new Response(request.method === 'HEAD' ? null : obj.body, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': obj.httpMetadata?.contentType || 'image/webp',
      'Cache-Control': 'private, max-age=60',
    },
  });
}
