import { isAdminUser, verifySupabaseJwt } from './auth.js';
import { APP_ADMIN_EMAILS, DEFAULT_SUPABASE_ANON_KEY } from './constants.js';
import { jsonResponse } from './http.js';

export const SITE_STATUS_R2_KEY = 'config/site-status.json';

export const SITE_STATUS_KV_KEY = 'config:site-status';

export async function checkKvRateLimit(env, { scope, key, limit, windowSeconds, message }) {
  if (!env?.HNUE_KV || !key) return { allowed: true, retryAfter: 0 };
  try {
    const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
    const kvKey = `rl:${scope}:${key}:${bucket}`;
    const raw = await env.HNUE_KV.get(kvKey);
    const count = raw ? Number(raw) || 0 : 0;
    if (count >= limit) {
      const windowEndMs = (bucket + 1) * windowSeconds * 1000;
      const retryAfter = Math.max(1, Math.ceil((windowEndMs - Date.now()) / 1000));
      return {
        allowed: false,
        retryAfter,
        message:
          message ||
          `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${retryAfter} giây.`,
      };
    }
    await env.HNUE_KV.put(kvKey, String(count + 1), {
      expirationTtl: Math.max(60, windowSeconds + 30),
    });
    return { allowed: true, retryAfter: 0 };
  } catch {
    return { allowed: true, retryAfter: 0 };
  }
}

export function rateLimitResponse(rl) {
  return jsonResponse(
    {
      error: rl.message || 'Quá nhiều yêu cầu, vui lòng thử lại sau.',
      retryAfter: rl.retryAfter || 60,
    },
    429,
    {
      'Retry-After': String(rl.retryAfter || 60),
    },
  );
}

export const ALLOWED_SITE_NOTICE_TONES = new Set(['emerald', 'amber', 'rose', 'indigo']);

export function normalizeSiteStatusPayload(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const message = typeof obj.message === 'string' ? obj.message : '';
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : Boolean(message.trim());
  const tone =
    typeof obj.tone === 'string' && ALLOWED_SITE_NOTICE_TONES.has(obj.tone) ? obj.tone : 'emerald';
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : undefined;
  const maintenance = Boolean(obj.maintenance);
  const maintenanceMessage =
    typeof obj.maintenanceMessage === 'string' ? obj.maintenanceMessage : '';
  const estRaw = obj.estimatedMinutes;
  const estimatedMinutes =
    estRaw === null || estRaw === undefined || estRaw === ''
      ? null
      : Number.isFinite(Number(estRaw))
        ? Math.max(1, Math.min(1440, Math.round(Number(estRaw))))
        : null;
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt.trim() : null;

  return {
    enabled,
    message,
    tone,
    ...(id ? { id } : {}),
    maintenance,
    maintenanceMessage,
    estimatedMinutes,
    updatedAt,
  };
}

export async function readSiteStatusFromR2(env) {
  if (env?.HNUE_KV) {
    try {
      const kvData = await env.HNUE_KV.get(SITE_STATUS_KV_KEY, 'json');
      if (kvData && typeof kvData === 'object') {
        return normalizeSiteStatusPayload(kvData);
      }
    } catch {
      // Fallback to R2 on KV read error
    }
  }
  if (!env.R2_CDN) return normalizeSiteStatusPayload(null);
  try {
    const obj = await env.R2_CDN.get(SITE_STATUS_R2_KEY);
    if (!obj) return normalizeSiteStatusPayload(null);
    const json = await obj.json();
    const normalized = normalizeSiteStatusPayload(json);
    if (env?.HNUE_KV) {
      await env.HNUE_KV.put(SITE_STATUS_KV_KEY, JSON.stringify(normalized)).catch(() => {});
    }
    return normalized;
  } catch {
    return normalizeSiteStatusPayload(null);
  }
}

export async function verifySiteStatusAdmin(request, env, supabaseOrigin) {
  const secretHeader = request.headers.get('x-sync-secret');
  if (
    secretHeader &&
    ((env.ADMIN_SYNC_SECRET && secretHeader === env.ADMIN_SYNC_SECRET) ||
      (env.SYNC_SECRET && secretHeader === env.SYNC_SECRET))
  ) {
    return { ok: true, method: 'secret' };
  }

  const jwtUser = await verifySupabaseJwt(request, env);
  if (jwtUser) {
    return isAdminUser(jwtUser) ? { ok: true, user: jwtUser } : { ok: false, status: 403 };
  }

  // Fallback to Supabase Auth user lookup when HS256 secret is not configured yet
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    try {
      const userRes = await fetch(`${supabaseOrigin}/auth/v1/user`, {
        headers: {
          apikey: env.SUPABASE_ANON_KEY || request.headers.get('apikey') || DEFAULT_SUPABASE_ANON_KEY,
          Authorization: authHeader,
        },
      });
      if (userRes.ok) {
        const supaUser = await userRes.json();
        if (supaUser?.email && APP_ADMIN_EMAILS.has(String(supaUser.email).trim().toLowerCase())) {
          return {
            ok: true,
            user: { userId: String(supaUser.id || ''), email: String(supaUser.email) },
          };
        }
        return { ok: false, status: 403 };
      }
    } catch {
      // Ignore upstream errors and fall through to 401
    }
  }

  return { ok: false, status: 401 };
}
