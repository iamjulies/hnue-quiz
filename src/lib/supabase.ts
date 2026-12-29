import { createClient } from '@supabase/supabase-js';

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL || 'https://tmkhcachbvsrzfvisrub.supabase.co';
const supabaseKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_81MENZ627nEvwKbhHls68Q_sHbs1WZj';

export const PUBLIC_CACHE_URL = (
  import.meta.env.VITE_SUPABASE_PUBLIC_CACHE_URL ||
  'https://hnue-quiz-cache.duwchao.workers.dev/'
).replace(/\/+$/, '');

export const R2_CDN_URL = (
  import.meta.env.VITE_R2_CDN_URL ||
  'https://cdn.iamjulies.id.vn'
).replace(/\/+$/, '');

export const USE_D1_READ = import.meta.env.VITE_USE_D1_READ !== 'false';
export const USE_R2_CDN = import.meta.env.VITE_USE_R2_CDN !== 'false';

const R2_FRESH_UNTIL_KEY = 'hnue:r2-fresh-until';
const R2_FRESH_VERSION_KEY = 'hnue:r2-fresh-v';

/**
 * Marks R2 catalog reads for the current browser tab as recently mutated so
 * subsequent `fetchFromR2Cdn` calls attach a fresh query version and `no-store`
 * for `durationMs` (default 30s), bypassing browser/Edge HTTP cache immediately.
 */
export function markR2CatalogJustUpdated(durationMs = 30_000): number {
  const now = Date.now();
  const expiresAt = now + Math.max(1_000, durationMs);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(R2_FRESH_UNTIL_KEY, String(expiresAt));
      window.sessionStorage.setItem(R2_FRESH_VERSION_KEY, String(now));
    } catch {
      // ignore storage errors
    }
  }
  return now;
}

function getActiveR2FreshVersion(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawUntil = window.sessionStorage.getItem(R2_FRESH_UNTIL_KEY);
    if (!rawUntil) return null;
    const until = Number(rawUntil);
    if (!Number.isFinite(until) || Date.now() > until) {
      window.sessionStorage.removeItem(R2_FRESH_UNTIL_KEY);
      window.sessionStorage.removeItem(R2_FRESH_VERSION_KEY);
      return null;
    }
    return window.sessionStorage.getItem(R2_FRESH_VERSION_KEY) || String(until);
  } catch {
    return null;
  }
}

/**
 * Fetches static public JSON directly from Cloudflare R2 Custom Domain CDN (`cdn.iamjulies.id.vn`).
 * Returns `null` on miss/network error/disabled flag so callers seamlessly fall back to Worker/Supabase.
 */
export async function fetchFromR2Cdn<T>(
  path: string,
  versionTag?: string | null,
): Promise<T | null> {
  if (!USE_R2_CDN || !R2_CDN_URL) return null;
  const cleanPath = path.replace(/^\/+/, '');
  const freshTag = !versionTag ? getActiveR2FreshVersion() : null;
  const effectiveTag = versionTag || freshTag;
  const query = effectiveTag ? `?v=${encodeURIComponent(effectiveTag)}` : '';
  try {
    const res = await fetch(`${R2_CDN_URL}/${cleanPath}${query}`, {
      method: 'GET',
      mode: 'cors',
      ...(freshTag ? { cache: 'no-store' as RequestCache } : {}),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Cross-subdomain Supabase auth storage adapter for `.iamjulies.id.vn`
 * Chunks large JWT payloads into <= 3000-char cookies so auth stays intact
 * seamlessly across `hnue-quiz.iamjulies.id.vn` <-> `thpt-quiz.iamjulies.id.vn`.
 */
const COOKIE_CHUNK_MAX_LEN = 3000;
const COOKIE_MAX_CHUNKS = 20;

function isSharedIamJuliesHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'iamjulies.id.vn' || host.endsWith('.iamjulies.id.vn');
}

function getCookieMap(): Map<string, string> {
  const map = new Map<string, string>();
  if (typeof document === 'undefined' || !document.cookie) return map;
  const pairs = document.cookie.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    map.set(k, v);
  }
  return map;
}

function readSharedCookie(key: string): string | null {
  try {
    const cookies = getCookieMap();
    const single = cookies.get(key);
    if (single !== undefined) {
      return decodeURIComponent(single);
    }
    const chunks: string[] = [];
    for (let i = 0; i < COOKIE_MAX_CHUNKS; i++) {
      const part = cookies.get(`${key}.${i}`);
      if (part === undefined) break;
      chunks.push(part);
    }
    if (chunks.length === 0) return null;
    return decodeURIComponent(chunks.join(''));
  } catch {
    return null;
  }
}

function expireSharedCookie(name: string): void {
  if (typeof document === 'undefined') return;
  const secureAttr = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=; domain=.iamjulies.id.vn; path=/; max-age=0; SameSite=Lax${secureAttr}`;
}

function writeSharedCookie(key: string, value: string): void {
  if (typeof document === 'undefined') return;
  const secureAttr = window.location.protocol === 'https:' ? '; Secure' : '';
  const encoded = encodeURIComponent(value);
  const attrs = `domain=.iamjulies.id.vn; path=/; max-age=31536000; SameSite=Lax${secureAttr}`;

  if (encoded.length <= COOKIE_CHUNK_MAX_LEN) {
    document.cookie = `${key}=${encoded}; ${attrs}`;
    for (let i = 0; i < COOKIE_MAX_CHUNKS; i++) {
      expireSharedCookie(`${key}.${i}`);
    }
    return;
  }

  expireSharedCookie(key);
  let chunkIndex = 0;
  for (let offset = 0; offset < encoded.length && chunkIndex < COOKIE_MAX_CHUNKS; offset += COOKIE_CHUNK_MAX_LEN) {
    const slice = encoded.slice(offset, offset + COOKIE_CHUNK_MAX_LEN);
    document.cookie = `${key}.${chunkIndex}=${slice}; ${attrs}`;
    chunkIndex += 1;
  }
  for (let i = chunkIndex; i < COOKIE_MAX_CHUNKS; i++) {
    expireSharedCookie(`${key}.${i}`);
  }
}

function clearSharedCookie(key: string): void {
  expireSharedCookie(key);
  for (let i = 0; i < COOKIE_MAX_CHUNKS; i++) {
    expireSharedCookie(`${key}.${i}`);
  }
}

const crossSubdomainAuthStorage = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    if (isSharedIamJuliesHost()) {
      const fromCookie = readSharedCookie(key);
      if (fromCookie !== null) {
        try {
          if (localStorage.getItem(key) !== fromCookie) {
            localStorage.setItem(key, fromCookie);
          }
        } catch {
          // ignore
        }
        return fromCookie;
      }
      try {
        const fromLocal = localStorage.getItem(key);
        if (fromLocal !== null) {
          // Migrate existing localStorage session seamlessly to shared domain cookie
          writeSharedCookie(key, fromLocal);
        }
        return fromLocal;
      } catch {
        return null;
      }
    }
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(key, value);
    } catch {
      // ignore storage quota errors
    }
    if (isSharedIamJuliesHost()) {
      writeSharedCookie(key, value);
    }
  },
  removeItem(key: string): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
    if (isSharedIamJuliesHost()) {
      clearSharedCookie(key);
    }
  },
};

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: crossSubdomainAuthStorage,
  },
});

/**
 * Anonymous read-only client routed through the Cloudflare Public Read Cache Worker.
 * Never persists or attaches user JWTs so shared edge cache stays strictly public-only.
 */
export const supabasePublic = createClient(PUBLIC_CACHE_URL, supabaseKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    storageKey: 'hnue-quiz-public-readonly',
  },
  global: {
    headers: USE_D1_READ ? {} : { 'x-d1-bypass': '1' },
  },
});

export const SUPABASE_URL = supabaseUrl;

export type D1SyncTable =
  | 'courses'
  | 'quizzes'
  | 'study_notes'
  | 'quiz_collections'
  | 'donations'
  | 'quiz_ratings'
  | 'app_reviews'
  | 'profiles_public';

/**
 * Syncs a record to the Cloudflare D1 Read-Replica + R2 CDN worker
 * right after an author/Admin writes to Supabase, keeping D1/R2 fresh.
 */
export async function syncRecordToD1(table: D1SyncTable, id?: string | null): Promise<void> {
  if (!id || !PUBLIC_CACHE_URL || PUBLIC_CACHE_URL === supabaseUrl) return;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch(`${PUBLIC_CACHE_URL}/d1/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ table, id }),
    });
    markR2CatalogJustUpdated();
  } catch {
    // Ignore background D1 sync failures; Edge cache TTL / cron will reconcile
  }
}

/**
 * Executes a public read-only query via `supabasePublic` (Cloudflare edge cache)
 * and automatically falls back to direct `supabase` if the cache worker fails.
 */
export async function queryPublicWithFallback<TResult extends { error: unknown }>(
  run: (client: typeof supabase) => PromiseLike<TResult>,
): Promise<TResult> {
  if (PUBLIC_CACHE_URL && PUBLIC_CACHE_URL !== supabaseUrl) {
    try {
      const res = await run(supabasePublic);
      if (!res.error) return res;
    } catch {
      // Fallback to direct Supabase origin on network/worker failure
    }
  }
  return await run(supabase);
}

/**
 * Fetches `questions` for a quiz directly from Cloudflare Worker D1 with a query cache-buster (`_cb`)
 * so newly created/edited quizzes bypass Edge Cache without falling back to empty Supabase origin.
 */
export async function fetchPublicQuestionsFromWorkerFresh<T = unknown>(
  quizId: string,
  selectCols: string,
  cacheBuster?: string | null,
): Promise<T[]> {
  if (!PUBLIC_CACHE_URL || PUBLIC_CACHE_URL === supabaseUrl) return [];
  const params = new URLSearchParams({
    select: selectCols,
    quiz_id: `eq.${quizId}`,
    order: 'order_index.asc',
    _cb: cacheBuster || String(Date.now()),
  });
  const res = await fetch(`${PUBLIC_CACHE_URL}/rest/v1/questions?${params.toString()}`, {
    method: 'GET',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error(`Worker fresh questions read failed (${res.status})`);
  const rows = await res.json();
  return Array.isArray(rows) ? (rows as T[]) : [];
}
