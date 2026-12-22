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
});

export const SUPABASE_URL = supabaseUrl;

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
