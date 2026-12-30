export const R2_CDN_ORIGIN = 'https://cdn.iamjulies.id.vn';
export const UNIVERSITY_ORIGIN = 'https://hnue-quiz.iamjulies.id.vn';
export const THPT_ORIGIN = 'https://thpt-quiz.iamjulies.id.vn';
export const ENGLISH_ORIGIN = 'https://eng-quiz.iamjulies.id.vn';
export const SITE_ORIGIN = UNIVERSITY_ORIGIN;
export const WORKER_CACHE_ORIGIN = 'https://hnue-quiz-cache.duwchao.workers.dev';

const BOT_UA_REGEX =
  /facebookexternalhit|facebot|zalo|telegrambot|discordbot|twitterbot|slackbot|whatsapp|linkedinbot|pinterest|googlebot|bingbot|applebot|bot\b|crawler|spider|preview/i;

export function isPreviewBot(request) {
  const ua = request.headers.get('user-agent') || '';
  return BOT_UA_REGEX.test(ua);
}

export function isThptHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return host === 'thpt-quiz.iamjulies.id.vn' || host === 'thpt.iamjulies.id.vn';
}

export function isEnglishHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  return host === 'eng-quiz.iamjulies.id.vn' || host === 'eng.iamjulies.id.vn';
}

export function getSiteOriginFromRequest(request) {
  try {
    const url = new URL(request.url);
    if (isThptHost(url.hostname)) return THPT_ORIGIN;
    if (isEnglishHost(url.hostname)) return ENGLISH_ORIGIN;
    if (url.hostname.toLowerCase() === 'hnue-quiz.iamjulies.id.vn') return UNIVERSITY_ORIGIN;
    return url.origin;
  } catch {
    return UNIVERSITY_ORIGIN;
  }
}

export function isThptCourseMeta(course) {
  if (!course) return false;
  const code = String(course.code || '').trim().toUpperCase();
  const school = String(course.school || '').trim();
  return school === 'Ôn thi THPT Quốc gia' || code.startsWith('THPT-');
}

export function isEnglishCourseMeta(course) {
  if (!course) return false;
  const code = String(course.code || '').trim().toUpperCase();
  const school = String(course.school || '').trim();
  return school === 'Ôn thi Tiếng Anh Quốc tế' || code.startsWith('ENG-');
}

export function resolveOgBrand(request, course) {
  try {
    const url = new URL(request.url);
    if (isThptHost(url.hostname)) return 'thpt';
    if (isEnglishHost(url.hostname)) return 'english';
  } catch {
    // ignore
  }
  if (isThptCourseMeta(course)) return 'thpt';
  if (isEnglishCourseMeta(course)) return 'english';
  return 'hnue';
}

export function formatGradeLevelBadge(grade) {
  const clean = String(grade || '').trim().toLowerCase();
  if (clean === '10') return 'Lớp 10';
  if (clean === '11') return 'Lớp 11';
  if (clean === '12') return 'Lớp 12';
  if (clean === 'thptqg') return 'Ôn thi THPTQG';
  return '';
}

export function truncateText(str, maxLen = 140) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function toOgVersionToken(updatedAt, fallback = '') {
  if (updatedAt) {
    const ms = Date.parse(String(updatedAt));
    if (Number.isFinite(ms) && ms > 0) {
      return Math.floor(ms / 1000).toString(36);
    }
  }
  return String(fallback || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 24);
}

export function getRequestBustTag(request) {
  try {
    const v = new URL(request.url).searchParams.get('v');
    return v && /^[a-zA-Z0-9_-]{1,32}$/.test(v) ? v : '';
  } catch {
    return '';
  }
}

export function appendShareVersionQuery(baseUrl, request) {
  const bust = getRequestBustTag(request);
  if (!bust) return baseUrl;
  return `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}v=${encodeURIComponent(bust)}`;
}

export function parseVideoNoteMetaForOg(note) {
  if (note?.video_meta && typeof note.video_meta === 'object' && note.video_meta.youtubeId) {
    return {
      isVideo: true,
      youtubeId: String(note.video_meta.youtubeId || '').trim(),
      channelName: String(note.video_meta.channelName || '').trim(),
    };
  }
  const content = String(note?.content || '');
  const match = content.match(/^<!--\s*HNUE_VIDEO:(\{[\s\S]*?\})\s*-->/i);
  if (match?.[1]) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed && parsed.youtubeId) {
        return {
          isVideo: true,
          youtubeId: String(parsed.youtubeId || '').trim(),
          channelName: String(parsed.channel || parsed.channelName || '').trim(),
        };
      }
    } catch {
      // ignore malformed video marker
    }
  }
  return { isVideo: false, youtubeId: '', channelName: '' };
}

function normalizeOgCleanText(str, maxLen = 180) {
  return String(str || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export async function computeOgCanonicalAndHash(searchParams) {
  const rawType = String(searchParams.get('type') || 'quiz').trim().toLowerCase();
  const type =
    rawType === 'note'
      ? 'note'
      : rawType === 'collection'
        ? 'collection'
        : rawType === 'arena'
          ? 'arena'
          : rawType === 'profile'
            ? 'profile'
            : rawType === 'home'
              ? 'home'
              : 'quiz';
  const rawBrand = String(searchParams.get('brand') || 'hnue').trim().toLowerCase();
  const brand =
    rawBrand === 'thpt' ? 'thpt' : rawBrand === 'english' ? 'english' : 'hnue';
  const grade = normalizeOgCleanText(searchParams.get('grade'), 24);

  const canonicalParams = new URLSearchParams();
  canonicalParams.set('v', brand === 'thpt' ? '2' : brand === 'english' ? '3' : '1');
  canonicalParams.set('type', type);
  if (brand !== 'hnue') canonicalParams.set('brand', brand);

  if (type === 'home') {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('summary', normalizeOgCleanText(searchParams.get('summary'), 180));
  } else if (type === 'collection') {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('count', String(Math.max(0, Math.trunc(Number(searchParams.get('count')) || 0))));
    canonicalParams.set('price', String(Math.max(0, Math.trunc(Number(searchParams.get('price')) || 0))));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    canonicalParams.set('official', searchParams.get('official') === '1' ? '1' : '0');
  } else if (type === 'note') {
    const kind = normalizeOgCleanText(searchParams.get('kind'), 16);
    const channel = normalizeOgCleanText(searchParams.get('channel'), 60);
    if (kind) canonicalParams.set('kind', kind);
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('summary', normalizeOgCleanText(searchParams.get('summary'), 180));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    if (channel) canonicalParams.set('channel', channel);
    if (grade) canonicalParams.set('grade', grade);
  } else if (type === 'arena') {
    canonicalParams.set('code', normalizeOgCleanText(searchParams.get('code'), 16).toUpperCase());
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('mode', normalizeOgCleanText(searchParams.get('mode'), 16).toLowerCase());
    canonicalParams.set('q', String(Math.max(0, Math.trunc(Number(searchParams.get('q')) || 0))));
    canonicalParams.set('host', normalizeOgCleanText(searchParams.get('host'), 60));
  } else if (type === 'profile') {
    canonicalParams.set('name', normalizeOgCleanText(searchParams.get('name'), 80));
    canonicalParams.set('sub', normalizeOgCleanText(searchParams.get('sub'), 120));
    const rawAvatar = String(searchParams.get('avatar') || '').trim().slice(0, 320);
    canonicalParams.set('avatar', /^https?:\/\//i.test(rawAvatar) ? rawAvatar : '');
  } else {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('code', normalizeOgCleanText(searchParams.get('code'), 24));
    canonicalParams.set('q', String(Math.max(0, Math.trunc(Number(searchParams.get('q')) || 0))));
    canonicalParams.set('t', String(Math.max(0, Math.trunc(Number(searchParams.get('t')) || 0))));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    if (grade) canonicalParams.set('grade', grade);
  }

  const versionToken = normalizeOgCleanText(searchParams.get('u'), 24);
  if (versionToken) canonicalParams.set('u', versionToken);

  const canonicalQuery = canonicalParams.toString();
  const digestBuf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalQuery),
  );
  const hashHex = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');
  return { canonicalQuery, hashHex };
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 1200) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Safely fetches PNG/JPEG image into a data URL for Satori (`workers-og`).
 * Rejects WebP, SVG, oversized (> maxBytes), broken HTTP statuses, or timeouts cleanly.
 */
export async function fetchSafeImageDataUrl(imageUrl, opts = {}) {
  const maxBytes = Number(opts.maxBytes) > 0 ? Number(opts.maxBytes) : 400 * 1024;
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 1200;
  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return null;

  try {
    const res = await fetchWithTimeout(
      imageUrl,
      {
        headers: { Accept: 'image/png,image/jpeg,image/jpg;q=0.9,*/*;q=0.1' },
        cf: { cacheTtl: 3600, cacheEverything: true },
      },
      timeoutMs,
    );
    if (!res.ok) return null;

    const ct = (res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    if (ct !== 'image/png' && ct !== 'image/jpeg' && ct !== 'image/jpg') {
      return null;
    }

    const cl = Number(res.headers.get('content-length') || 0);
    if (Number.isFinite(cl) && cl > maxBytes) {
      return null;
    }

    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength === 0 || buf.byteLength > maxBytes) {
      return null;
    }

    const bytes = new Uint8Array(buf);
    const isPng =
      bytes.byteLength >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47;
    const isJpeg =
      bytes.byteLength >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;
    if (!isPng && !isJpeg) {
      return null;
    }

    const normalizedMime = isPng ? 'image/png' : 'image/jpeg';
    return `data:${normalizedMime};base64,${uint8ToBase64(bytes)}`;
  } catch {
    return null;
  }
}

export async function fetchR2Json(path, bustTag = '') {
  try {
    const cleanBust = String(bustTag || '').trim();
    const qs = cleanBust ? `?v=${encodeURIComponent(cleanBust)}` : '';
    const res = await fetch(`${R2_CDN_ORIGIN}/${path}${qs}`, {
      cf: cleanBust
        ? { cacheTtl: 0, cacheEverything: false }
        : { cacheTtl: 10, cacheEverything: true },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchWorkerProfilePublic(userId, bustTag = '') {
  if (!userId) return null;
  try {
    const qs = new URLSearchParams({
      id: `eq.${userId}`,
      select: 'id,full_name,student_class,school,avatar_url,updated_at',
      limit: '1',
    });
    const cleanBust = String(bustTag || '').trim();
    if (cleanBust) qs.set('_cb', cleanBust);
    const res = await fetchWithTimeout(
      `${WORKER_CACHE_ORIGIN}/rest/v1/profiles_public?${qs.toString()}`,
      {
        headers: { Accept: 'application/json' },
        cf: cleanBust
          ? { cacheTtl: 0, cacheEverything: false }
          : { cacheTtl: 10, cacheEverything: true },
      },
      900,
    );
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

export async function rewriteHtmlMeta(context, meta) {
  const response = await context.next();
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }

  const title = truncateText(meta.title, 120) || 'HNUE Quiz — Ôn Thi Trắc Nghiệm Trực Tuyến';
  const description =
    truncateText(meta.description, 200) ||
    'Nền tảng ôn thi trắc nghiệm online miễn phí dành cho sinh viên ĐHSP Hà Nội.';
  const url = meta.url || UNIVERSITY_ORIGIN;
  const ogUrl = meta.ogUrl || url;
  const imageUrl = meta.imageUrl || `${UNIVERSITY_ORIGIN}/og-cover.jpg`;
  const parsedHost = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();
  const resolvedMetaBrand =
    meta.brand || (isThptHost(parsedHost) ? 'thpt' : isEnglishHost(parsedHost) ? 'english' : 'hnue');
  const isThptMeta = resolvedMetaBrand === 'thpt';
  const isEnglishMeta = resolvedMetaBrand === 'english';
  const siteName = isThptMeta ? 'THPT Quiz' : isEnglishMeta ? 'Eng Quiz' : 'HNUE Quiz';
  const siteRootOrigin = isThptMeta ? THPT_ORIGIN : isEnglishMeta ? ENGLISH_ORIGIN : UNIVERSITY_ORIGIN;
  const siteDomainHost = (() => {
    try {
      return new URL(siteRootOrigin).hostname;
    } catch {
      return 'hnue-quiz.iamjulies.id.vn';
    }
  })();
  const websiteJsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: siteName,
    alternateName: [siteDomainHost],
    url: `${siteRootOrigin}/`,
  }).replace(/</g, '\\u003c');
  const faviconHref = isThptMeta ? '/favicon-thpt.png' : isEnglishMeta ? '/favicon-eng.png' : null;
  const themeColorOverride = isThptMeta ? '#1b0b4f' : isEnglishMeta ? '#043D2D' : null;
  let sawWebsiteJsonLd = false;

  let rewriter = new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(title);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute('content', description);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute('href', url);
      },
    })
    .on('meta[property="og:site_name"]', {
      element(el) {
        el.setAttribute('content', siteName);
      },
    })
    .on('meta[name="apple-mobile-web-app-title"]', {
      element(el) {
        el.setAttribute('content', siteName);
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute('content', ogUrl);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute('content', title);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute('content', description);
      },
    })
    .on('meta[property="og:image"]', {
      element(el) {
        el.setAttribute('content', imageUrl);
      },
    })
    .on('meta[property="og:image:type"]', {
      element(el) {
        el.setAttribute('content', 'image/png');
      },
    })
    .on('meta[property="og:image:width"]', {
      element(el) {
        el.setAttribute('content', '1200');
      },
    })
    .on('meta[property="og:image:height"]', {
      element(el) {
        el.setAttribute('content', '630');
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute('content', title);
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute('content', description);
      },
    })
    .on('meta[name="twitter:image"]', {
      element(el) {
        el.setAttribute('content', imageUrl);
      },
    })
    .on('script#hnue-website-jsonld', {
      element(el) {
        sawWebsiteJsonLd = true;
        el.setInnerContent(websiteJsonLd, { html: true });
      },
    })
    .on('head', {
      element(el) {
        el.onEndTag((endTag) => {
          if (!sawWebsiteJsonLd) {
            endTag.before(
              `<script type="application/ld+json" id="hnue-website-jsonld">${websiteJsonLd}</script>`,
              { html: true },
            );
          }
        });
      },
    });

  if (faviconHref) {
    rewriter = rewriter.on('link[rel="icon"], link[rel="apple-touch-icon"]', {
      element(el) {
        el.setAttribute('href', faviconHref);
      },
    });
  }
  if (themeColorOverride) {
    rewriter = rewriter.on('meta[name="theme-color"]', {
      element(el) {
        el.setAttribute('content', themeColorOverride);
      },
    });
  }

  const transformed = rewriter.transform(response);
  const headers = new Headers(transformed.headers);
  headers.set('Cache-Control', meta.cacheControl || 'public, max-age=0, s-maxage=20, must-revalidate');
  return new Response(transformed.body, {
    status: transformed.status,
    statusText: transformed.statusText,
    headers,
  });
}
