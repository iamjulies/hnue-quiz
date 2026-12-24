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

export const USE_D1_READ = import.meta.env.VITE_USE_D1_READ !== 'false';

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

export type D1SyncTable = 'courses' | 'quizzes' | 'study_notes' | 'quiz_collections';

/**
 * Fires a non-blocking background sync to the Cloudflare D1 Read-Replica worker
 * right after an author/Admin writes to Supabase, keeping D1 fresh within ~1-2s.
 */
export function syncRecordToD1(table: D1SyncTable, id?: string | null): void {
  if (!id || !PUBLIC_CACHE_URL || PUBLIC_CACHE_URL === supabaseUrl) return;
  void supabase.auth
    .getSession()
    .then(({ data }) => {
      const token = data.session?.access_token;
      if (!token) return;
      return fetch(`${PUBLIC_CACHE_URL}/d1/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ table, id }),
      });
    })
    .catch(() => {
      // Ignore background D1 sync failures; Edge cache TTL / cron will reconcile
    });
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
