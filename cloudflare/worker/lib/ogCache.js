import { jsonResponse } from './http.js';
import { checkKvRateLimit, rateLimitResponse } from './siteStatus.js';

const OG_CACHE_MAX_PNG_BYTES = 512 * 1024;

function normalizeOgCleanText(value, maxLen = 180) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

async function computeOgCanonicalAndHash(searchParams) {
  const rawType = String(searchParams.get('type') || 'quiz').trim().toLowerCase();
  const type =
    rawType === 'note'
      ? 'note'
      : rawType === 'collection'
        ? 'collection'
        : rawType === 'arena'
          ? 'arena'
          : rawType === 'profile'
            ? 'profile'
            : rawType === 'home'
              ? 'home'
              : 'quiz';
  const rawBrand = String(searchParams.get('brand') || 'hnue').trim().toLowerCase();
  const brand =
    rawBrand === 'thpt' ? 'thpt' : rawBrand === 'english' ? 'english' : 'hnue';
  const grade = normalizeOgCleanText(searchParams.get('grade'), 24);

  const canonicalParams = new URLSearchParams();
  canonicalParams.set('v', brand === 'thpt' ? '2' : brand === 'english' ? '3' : '1');
  canonicalParams.set('type', type);
  if (brand !== 'hnue') canonicalParams.set('brand', brand);

  if (type === 'home') {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('summary', normalizeOgCleanText(searchParams.get('summary'), 180));
  } else if (type === 'collection') {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('count', String(Math.max(0, Math.trunc(Number(searchParams.get('count')) || 0))));
    canonicalParams.set('price', String(Math.max(0, Math.trunc(Number(searchParams.get('price')) || 0))));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    canonicalParams.set('official', searchParams.get('official') === '1' ? '1' : '0');
  } else if (type === 'note') {
    const kind = normalizeOgCleanText(searchParams.get('kind'), 16);
    const channel = normalizeOgCleanText(searchParams.get('channel'), 60);
    if (kind) canonicalParams.set('kind', kind);
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('summary', normalizeOgCleanText(searchParams.get('summary'), 180));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    if (channel) canonicalParams.set('channel', channel);
    if (grade) canonicalParams.set('grade', grade);
  } else if (type === 'arena') {
    canonicalParams.set('code', normalizeOgCleanText(searchParams.get('code'), 16).toUpperCase());
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('mode', normalizeOgCleanText(searchParams.get('mode'), 16).toLowerCase());
    canonicalParams.set('q', String(Math.max(0, Math.trunc(Number(searchParams.get('q')) || 0))));
    canonicalParams.set('host', normalizeOgCleanText(searchParams.get('host'), 60));
  } else if (type === 'profile') {
    canonicalParams.set('name', normalizeOgCleanText(searchParams.get('name'), 80));
    canonicalParams.set('sub', normalizeOgCleanText(searchParams.get('sub'), 120));
    const rawAvatar = String(searchParams.get('avatar') || '').trim().slice(0, 320);
    canonicalParams.set('avatar', /^https?:\/\//i.test(rawAvatar) ? rawAvatar : '');
  } else {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('code', normalizeOgCleanText(searchParams.get('code'), 24));
    canonicalParams.set('q', String(Math.max(0, Math.trunc(Number(searchParams.get('q')) || 0))));
    canonicalParams.set('t', String(Math.max(0, Math.trunc(Number(searchParams.get('t')) || 0))));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    if (grade) canonicalParams.set('grade', grade);
  }

  const versionToken = normalizeOgCleanText(searchParams.get('u'), 24);
  if (versionToken) canonicalParams.set('u', versionToken);

  const canonicalQuery = canonicalParams.toString();
  const digestBuf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalQuery),
  );
  const hashHex = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');
  return { canonicalQuery, hashHex };
}

function isValidPngMagicBytes(bytes) {
  return (
    bytes instanceof Uint8Array &&
    bytes.byteLength >= 64 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

export async function handleOgCachePut(request, env, url) {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (!env.R2_CDN) {
    return jsonResponse({ error: 'R2 binding missing' }, 500);
  }

  const clientIp = (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    'anon'
  )
    .split(',')[0]
    .trim()
    .slice(0, 64);
  const rl = await checkKvRateLimit(env, {
    scope: 'og_cache_put',
    key: clientIp || 'anon',
    limit: 60,
    windowSeconds: 60,
    message: 'Quá nhiều yêu cầu lưu cache ảnh OG. Vui lòng thử lại sau.',
  });
  if (!rl.allowed) {
    return rateLimitResponse(rl);
  }

  const clHeader = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(clHeader) && clHeader > OG_CACHE_MAX_PNG_BYTES) {
    return jsonResponse({ error: 'PNG exceeds 512 KB limit' }, 413);
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > OG_CACHE_MAX_PNG_BYTES) {
    return jsonResponse({ error: 'PNG exceeds 512 KB limit' }, 413);
  }
  if (!isValidPngMagicBytes(bytes)) {
    return jsonResponse({ error: 'Invalid PNG payload' }, 400);
  }

  const { hashHex } = await computeOgCanonicalAndHash(url.searchParams);
  const r2Key = `og-cache/v1/${hashHex}.png`;
  await env.R2_CDN.put(r2Key, bytes, {
    httpMetadata: {
      contentType: 'image/png',
      cacheControl: 'public, max-age=604800, immutable',
    },
  });

  return jsonResponse({
    ok: true,
    key: r2Key,
    url: `https://cdn.iamjulies.id.vn/${r2Key}`,
  });
}
