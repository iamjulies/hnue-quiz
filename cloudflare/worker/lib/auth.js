import { APP_ADMIN_EMAILS, DEFAULT_SUPABASE_ORIGIN } from './constants.js';

// ============================================================================
// 5. AUTHENTICATED USER D1 API (/api/cf/*) — JWT-Verified Personal Data Layer
// ============================================================================

let jwksCache = { keys: null, origin: '', fetchedAt: 0 };

function base64UrlToUint8Array(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtJsonPart(segment) {
  const bytes = base64UrlToUint8Array(segment);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function getSupabaseJwksKeys(supabaseOrigin, forceRefresh = false) {
  const now = Date.now();
  if (
    !forceRefresh &&
    jwksCache.keys &&
    jwksCache.origin === supabaseOrigin &&
    now - jwksCache.fetchedAt < 15 * 60 * 1000
  ) {
    return jwksCache.keys;
  }
  const res = await fetch(`${supabaseOrigin}/auth/v1/.well-known/jwks.json`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const json = await res.json();
  const keys = Array.isArray(json?.keys) ? json.keys : [];
  jwksCache = { keys, origin: supabaseOrigin, fetchedAt: now };
  return keys;
}

export async function verifySupabaseJwtToken(token, env) {
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = decodeJwtJsonPart(parts[0]);
    payload = decodeJwtJsonPart(parts[1]);
  } catch {
    return null;
  }

  if (!payload || typeof payload.sub !== 'string' || !payload.sub) {
    return null;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && nowSec > payload.exp + 30) {
    return null;
  }
  if (typeof payload.nbf === 'number' && nowSec + 30 < payload.nbf) {
    return null;
  }

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  let sigBytes;
  try {
    sigBytes = base64UrlToUint8Array(parts[2]);
  } catch {
    return null;
  }

  const alg = String(header?.alg || '').toUpperCase();
  let verified = false;

  if (alg === 'HS256') {
    const secret = typeof env.SUPABASE_JWT_SECRET === 'string' ? env.SUPABASE_JWT_SECRET : '';
    if (!secret) return null;
    try {
      const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      verified = await crypto.subtle.verify('HMAC', key, sigBytes, signingInput);
    } catch {
      return null;
    }
  } else if (alg === 'ES256' || alg === 'RS256') {
    const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');
    let keys = await getSupabaseJwksKeys(supabaseOrigin, false);
    const pickKey = (list) => {
      if (!Array.isArray(list) || list.length === 0) return null;
      if (header?.kid) {
        const byKid = list.find((k) => k.kid === header.kid);
        if (byKid) return byKid;
      }
      const wantedKty = alg === 'ES256' ? 'EC' : 'RSA';
      return list.find((k) => k.kty === wantedKty) ?? null;
    };

    let jwk = pickKey(keys);
    if (!jwk) {
      keys = await getSupabaseJwksKeys(supabaseOrigin, true);
      jwk = pickKey(keys);
    }
    if (!jwk) return null;

    try {
      if (alg === 'ES256') {
        const key = await crypto.subtle.importKey(
          'jwk',
          jwk,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify'],
        );
        verified = await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          key,
          sigBytes,
          signingInput,
        );
      } else {
        const key = await crypto.subtle.importKey(
          'jwk',
          jwk,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify'],
        );
        verified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sigBytes, signingInput);
      }
    } catch {
      return null;
    }
  } else {
    return null;
  }

  if (!verified) return null;

  return {
    userId: String(payload.sub),
    email: typeof payload.email === 'string' ? payload.email : '',
    role: typeof payload.role === 'string' ? payload.role : '',
  };
}

export async function verifySupabaseJwt(request, env) {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return await verifySupabaseJwtToken(token, env);
}

export function isAdminUser(authUser) {
  return Boolean(authUser?.email && APP_ADMIN_EMAILS.has(authUser.email.trim().toLowerCase()));
}

export function hasPremiumAiAccess(authUser, _env) {
  // Currently granted to Admin; ready to plug in D1 VIP/subscription lookup later.
  if (isAdminUser(authUser)) return true;
  return false;
}
