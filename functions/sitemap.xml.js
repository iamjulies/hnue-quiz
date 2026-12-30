import {
  R2_CDN_ORIGIN,
  getSiteOriginFromRequest,
  isEnglishCourseMeta,
  isEnglishHost,
  isThptCourseMeta,
  isThptHost,
} from './_og-helper.js';

function escapeXml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatLastMod(rawDate) {
  if (!rawDate) return '';
  const ms = Date.parse(String(rawDate));
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toISOString();
}

function classifyCourseTrack(course) {
  if (isThptCourseMeta(course)) return 'thpt';
  if (isEnglishCourseMeta(course)) return 'english';
  return 'university';
}

async function fetchCatalogArray(path) {
  try {
    const res = await fetch(`${R2_CDN_ORIGIN}/${path}`, {
      cf: { cacheTtl: 600, cacheEverything: true },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const siteOrigin = getSiteOriginFromRequest(context.request);
  const track = isThptHost(url.hostname)
    ? 'thpt'
    : isEnglishHost(url.hostname)
      ? 'english'
      : 'university';

  const entries = [];
  const pushEntry = (path, { changefreq = 'weekly', priority = '0.7', lastmod = '' } = {}) => {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    entries.push({
      loc: `${siteOrigin}${normalizedPath}`,
      changefreq,
      priority,
      lastmod: formatLastMod(lastmod),
    });
  };

  // 1. Static public pages
  pushEntry('/', { changefreq: 'daily', priority: '1.0' });
  pushEntry('/courses', { changefreq: 'daily', priority: '0.9' });
  pushEntry('/arena', { changefreq: 'daily', priority: '0.8' });
  pushEntry('/omr', { changefreq: 'monthly', priority: '0.7' });
  pushEntry('/leaderboard', { changefreq: 'daily', priority: '0.7' });
  if (track === 'university' || track === 'thpt') {
    pushEntry('/gpa', { changefreq: 'monthly', priority: '0.8' });
  }
  pushEntry('/about', { changefreq: 'monthly', priority: '0.6' });
  pushEntry('/privacy', { changefreq: 'monthly', priority: '0.5' });
  pushEntry('/contact', { changefreq: 'monthly', priority: '0.5' });
  pushEntry('/changelog', { changefreq: 'weekly', priority: '0.6' });
  pushEntry('/disclaimer', { changefreq: 'monthly', priority: '0.5' });

  // 2. Dynamic catalogs from R2 CDN filtered strictly by subdomain track (0 duplicate content)
  const [coursesRaw, quizzesRaw, notesRaw, collectionsRaw] = await Promise.all([
    fetchCatalogArray('catalog/courses.json'),
    fetchCatalogArray('catalog/quizzes.json'),
    fetchCatalogArray('catalog/study_notes.json'),
    fetchCatalogArray('catalog/collections.json'),
  ]);

  const courseById = new Map();
  for (const c of coursesRaw) {
    if (c?.id) courseById.set(c.id, c);
  }

  // Courses
  coursesRaw
    .filter((c) => c?.id && c.is_active !== false && classifyCourseTrack(c) === track)
    .slice(0, 200)
    .forEach((c) => {
      pushEntry(`/courses/${encodeURIComponent(c.id)}`, {
        changefreq: 'weekly',
        priority: '0.85',
        lastmod: c.updated_at || c.created_at,
      });
    });

  // Quizzes
  quizzesRaw
    .filter((q) => {
      if (!q?.id || q.visibility !== 'public' || q.is_archived) return false;
      if (Number(q.question_count ?? 0) <= 0) return false;
      const course = q.course || courseById.get(q.course_id) || null;
      return classifyCourseTrack(course) === track;
    })
    .sort((a, b) => {
      const offDiff = (b.is_official ? 1 : 0) - (a.is_official ? 1 : 0);
      if (offDiff !== 0) return offDiff;
      const attDiff = Number(b.attempt_count || 0) - Number(a.attempt_count || 0);
      if (attDiff !== 0) return attDiff;
      return Date.parse(b.updated_at || b.created_at || 0) - Date.parse(a.updated_at || a.created_at || 0);
    })
    .slice(0, 1500)
    .forEach((q) => {
      pushEntry(`/quiz/${encodeURIComponent(q.id)}`, {
        changefreq: 'weekly',
        priority: '0.8',
        lastmod: q.updated_at || q.created_at,
      });
    });

  // Study Notes & Videos
  notesRaw
    .filter((n) => {
      if (!n?.id) return false;
      const course = n.course || courseById.get(n.course_id) || null;
      return classifyCourseTrack(course) === track;
    })
    .sort(
      (a, b) =>
        Date.parse(b.updated_at || b.created_at || 0) -
        Date.parse(a.updated_at || a.created_at || 0),
    )
    .slice(0, 800)
    .forEach((n) => {
      pushEntry(`/notes/${encodeURIComponent(n.id)}`, {
        changefreq: 'weekly',
        priority: '0.75',
        lastmod: n.updated_at || n.created_at,
      });
    });

  // Collections
  collectionsRaw
    .filter((col) => {
      if (!col?.id) return false;
      const resolvedCourse =
        col.course ||
        courseById.get(col.course_id) ||
        col.items?.find((it) => it?.quiz?.course)?.quiz?.course ||
        null;
      return classifyCourseTrack(resolvedCourse) === track;
    })
    .sort((a, b) => {
      const offDiff = (b.is_official ? 1 : 0) - (a.is_official ? 1 : 0);
      if (offDiff !== 0) return offDiff;
      return Date.parse(b.updated_at || b.created_at || 0) - Date.parse(a.updated_at || a.created_at || 0);
    })
    .slice(0, 400)
    .forEach((col) => {
      pushEntry(`/collection/${encodeURIComponent(col.id)}`, {
        changefreq: 'weekly',
        priority: '0.75',
        lastmod: col.updated_at || col.created_at,
      });
    });

  const urlNodes = entries
    .map((entry) => {
      const lastmodTag = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';
      return (
        `  <url>\n` +
        `    <loc>${escapeXml(entry.loc)}</loc>${lastmodTag}\n` +
        `    <changefreq>${escapeXml(entry.changefreq)}</changefreq>\n` +
        `    <priority>${escapeXml(entry.priority)}</priority>\n` +
        `  </url>`
      );
    })
    .join('\n');

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urlNodes}\n` +
    `</urlset>\n`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=3600',
    },
  });
}
