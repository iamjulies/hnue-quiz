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
  const query = versionTag ? `?v=${encodeURIComponent(versionTag)}` : '';
  try {
    const res = await fetch(`${R2_CDN_URL}/${cleanPath}${query}`, {
      method: 'GET',
      mode: 'cors',
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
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
