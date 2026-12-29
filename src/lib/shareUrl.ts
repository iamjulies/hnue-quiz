/**
 * Helpers for constructing shareable links with an automatic cache-busting `?v=<unix_sec>`
 * version parameter whenever `updated_at` is newer than `created_at` (> 2s clock margin).
 * Keeping unmodified items cleanly without `?v=` avoids noisy URLs while forcing Zalo,
 * Facebook, and Messenger preview scrapers to re-crawl renamed quizzes/collections/notes/videos.
 */
export function appendUpdatedVersionParam(
  baseUrl: string,
  timestamps?: { created_at?: string | null; updated_at?: string | null } | null,
): string {
  if (!timestamps?.updated_at) return baseUrl;
  const updatedMs = Date.parse(timestamps.updated_at);
  if (!Number.isFinite(updatedMs) || updatedMs <= 0) return baseUrl;

  if (timestamps.created_at) {
    const createdMs = Date.parse(timestamps.created_at);
    if (Number.isFinite(createdMs) && updatedMs - createdMs <= 2000) {
      return baseUrl;
    }
  }

  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}v=${Math.floor(updatedMs / 1000)}`;
}

export function buildOriginPathUrl(path: string): string {
  const cleanPath = path.replace(/^\/+/, '');
  const originBase =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${import.meta.env.BASE_URL}`
      : 'https://hnue-quiz.iamjulies.id.vn/';
  const normalizedBase = originBase.endsWith('/') ? originBase : `${originBase}/`;
  return `${normalizedBase}${cleanPath}`;
}
