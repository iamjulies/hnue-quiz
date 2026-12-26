export const R2_CDN_ORIGIN = 'https://cdn.iamjulies.id.vn';
export const SITE_ORIGIN = 'https://hnue-quiz.iamjulies.id.vn';

const BOT_UA_REGEX =
  /facebookexternalhit|facebot|zalo|telegrambot|discordbot|twitterbot|slackbot|whatsapp|linkedinbot|pinterest|googlebot|bingbot|applebot|bot\b|crawler|spider|preview/i;

export function isPreviewBot(request) {
  const ua = request.headers.get('user-agent') || '';
  return BOT_UA_REGEX.test(ua);
}

export async function fetchR2Json(path) {
  try {
    const res = await fetch(`${R2_CDN_ORIGIN}/${path}`, {
      cf: { cacheTtl: 120, cacheEverything: true },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export function truncateText(str, maxLen = 140) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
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
  const url = meta.url || SITE_ORIGIN;
  const imageUrl = meta.imageUrl || `${SITE_ORIGIN}/og-cover.jpg`;

  const rewriter = new HTMLRewriter()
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
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute('content', url);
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
    });

  const transformed = rewriter.transform(response);
  const headers = new Headers(transformed.headers);
  headers.set('Cache-Control', 'public, max-age=120, s-maxage=300');
  return new Response(transformed.body, {
    status: transformed.status,
    statusText: transformed.statusText,
    headers,
  });
}
