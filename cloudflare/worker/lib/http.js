import { CORS_HEADERS } from './constants.js';

// Tracks recent Edge cache URLs per table in this Worker isolate so /d1/sync can purge them immediately
const recentCacheUrlsByTable = new Map();

export function rememberCacheUrl(table, urlString) {
  let set = recentCacheUrlsByTable.get(table);
  if (!set) {
    set = new Set();
    recentCacheUrlsByTable.set(table, set);
  }
  set.add(urlString);
  if (set.size > 200) {
    const first = set.values().next().value;
    set.delete(first);
  }
}

export async function purgeEdgeCacheForTable(table) {
  const cache = caches.default;
  const targets = new Set([table]);
  if (table === 'quizzes') {
    targets.add('questions');
    targets.add('quiz_collections');
    targets.add('quiz_collection_items');
  } else if (table === 'quiz_collections') {
    targets.add('quiz_collection_items');
  } else if (table === 'quiz_ratings') {
    targets.add('quizzes');
  } else if (table === 'profiles_public') {
    targets.add('donations');
    targets.add('quiz_ratings');
    targets.add('app_reviews');
    targets.add('quizzes');
    targets.add('study_notes');
    targets.add('quiz_collections');
  }
  let deleted = 0;
  for (const t of targets) {
    const urls = recentCacheUrlsByTable.get(t);
    if (!urls) continue;
    for (const u of urls) {
      const ok = await cache.delete(new Request(u, { method: 'GET' }));
      if (ok) deleted++;
    }
    urls.clear();
  }
  return deleted;
}

export function withCors(response, extraHeaders = {}) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

export async function readJsonBodySafe(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function randomHex32() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
