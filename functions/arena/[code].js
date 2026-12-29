import {
  WORKER_CACHE_ORIGIN,
  appendShareVersionQuery,
  fetchWithTimeout,
  getSiteOriginFromRequest,
  isPreviewBot,
  resolveOgBrand,
  rewriteHtmlMeta,
  truncateText,
} from '../_og-helper.js';

export async function onRequest(context) {
  if (!isPreviewBot(context.request)) {
    return context.next();
  }

  const code = String(context.params?.code || '')
    .trim()
    .toUpperCase();
  if (!code) {
    return context.next();
  }

  let room = null;
  try {
    const res = await fetchWithTimeout(
      `${WORKER_CACHE_ORIGIN}/api/cf/arena/${encodeURIComponent(code)}`,
      {
        headers: { Accept: 'application/json' },
        cf: { cacheTtl: 0, cacheEverything: false },
      },
      1200,
    );
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object' && data.roomCode) {
        room = data;
      }
    }
  } catch {
    // Fallback cleanly to generic Arena room OG card with #code
  }

  const siteOrigin = getSiteOriginFromRequest(context.request);
  const brand = resolveOgBrand(
    context.request,
    room?.courseCode ? { code: room.courseCode, school: '' } : null,
  );
  const brandName = brand === 'thpt' ? 'THPT Quiz' : brand === 'english' ? 'Eng Quiz' : 'HNUE Quiz';

  const quizTitle = String(room?.quizTitle || '').trim();
  const courseCode = String(room?.courseCode || '').trim();
  const courseName = String(room?.courseName || '').trim();
  const courseLabel =
    courseCode && courseName ? `${courseCode} — ${courseName}` : courseName || courseCode;
  const mode = String(room?.mode || '')
    .trim()
    .toLowerCase();
  const modeLabel =
    mode === 'race' ? 'Đua cả đề' : mode === 'kahoot' ? 'Kahoot từng câu' : 'Thi đấu trực tiếp';
  const questionCount = Math.max(0, Math.trunc(Number(room?.questionCount) || 0));
  const hostName = String(room?.hostName || '').trim();
  const playerCount = Array.isArray(room?.players) ? room.players.length : 0;
  const roomStatus = String(room?.status || '').trim().toLowerCase();

  const descParts = [];
  if (courseLabel) descParts.push(courseLabel);
  descParts.push(modeLabel);
  if (questionCount > 0) descParts.push(`${questionCount} câu`);
  if (hostName) descParts.push(`Chủ phòng: ${hostName}`);
  if (playerCount > 0) descParts.push(`${playerCount} người trong phòng`);
  if (roomStatus === 'lobby') descParts.push('Đang chờ bắt đầu');
  descParts.push(`Vào Đấu Trường Live thi đấu trực tiếp ngay trên ${brandName}!`);

  const ogParams = new URLSearchParams({
    type: 'arena',
    brand,
    code,
  });
  if (quizTitle) ogParams.set('title', truncateText(quizTitle, 100));
  if (courseLabel) ogParams.set('course', truncateText(courseLabel, 60));
  if (mode) ogParams.set('mode', mode);
  if (questionCount > 0) ogParams.set('q', String(questionCount));
  if (hostName) ogParams.set('host', truncateText(hostName, 40));

  const canonicalUrl = `${siteOrigin}/arena/${encodeURIComponent(code)}`;
  return rewriteHtmlMeta(context, {
    brand,
    title: `⚔️ Tham gia phòng #${code}${quizTitle ? ` — ${quizTitle}` : ''} | ${brandName}`,
    description: descParts.join(' • '),
    url: canonicalUrl,
    ogUrl: appendShareVersionQuery(canonicalUrl, context.request),
    imageUrl: `${siteOrigin}/og?${ogParams.toString()}`,
    cacheControl: 'public, max-age=0, s-maxage=15',
  });
}
