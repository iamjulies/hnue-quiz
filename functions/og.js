import { ImageResponse } from 'workers-og';
import {
  R2_CDN_ORIGIN,
  SITE_ORIGIN,
  THPT_ORIGIN,
  WORKER_CACHE_ORIGIN,
  computeOgCanonicalAndHash,
  fetchSafeImageDataUrl,
  fetchWithTimeout,
  formatGradeLevelBadge,
  isThptHost,
  truncateText,
} from './_og-helper.js';

let cachedFontsPromise = null;
let cachedLogoPromise = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function loadLogoDataUrl() {
  if (!cachedLogoPromise) {
    cachedLogoPromise = fetchSafeImageDataUrl(`${SITE_ORIGIN}/apple-touch-icon-v2.png`, {
      maxBytes: 400 * 1024,
      timeoutMs: 1200,
    }).then((val) => {
      if (!val) cachedLogoPromise = null;
      return val;
    });
  }
  return await cachedLogoPromise;
}

function renderBrandLogoHtml(logoDataUrl, isThpt) {
  if (logoDataUrl) {
    return `<img src="${logoDataUrl}" width="38" height="38" style="width:38px;height:38px;border-radius:10px;object-fit:cover;" />`;
  }
  return `<div style="display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:10px;background-color:${isThpt ? '#059669' : '#4f46e5'};color:#ffffff;font-size:20px;font-weight:700;">${isThpt ? 'T' : 'H'}</div>`;
}

async function fetchGoogleFontTtf(family, weight) {
  const cssUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}&display=swap`;
  const cssRes = await fetchWithTimeout(
    cssUrl,
    {
      headers: { 'User-Agent': 'curl/7.64.1' },
      cf: { cacheTtl: 86400, cacheEverything: true },
    },
    1800,
  );
  if (!cssRes.ok) return null;
  const cssText = await cssRes.text();
  const match = cssText.match(/src:\s*url\((https:\/\/[^)]+\.ttf)\)/i);
  if (!match?.[1]) return null;
  const fontRes = await fetchWithTimeout(
    match[1],
    {
      cf: { cacheTtl: 86400, cacheEverything: true },
    },
    2200,
  );
  if (!fontRes.ok) return null;
  return await fontRes.arrayBuffer();
}

async function loadVietnameseFonts() {
  if (!cachedFontsPromise) {
    cachedFontsPromise = Promise.all([
      fetchGoogleFontTtf('Be Vietnam Pro', 500),
      fetchGoogleFontTtf('Be Vietnam Pro', 700),
    ])
      .then(([regular, bold]) => {
        const list = [];
        if (regular) {
          list.push({ name: 'Be Vietnam Pro', data: regular, weight: 500, style: 'normal' });
        }
        if (bold) {
          list.push({ name: 'Be Vietnam Pro', data: bold, weight: 700, style: 'normal' });
        }
        return list;
      })
      .catch(() => []);
  }
  const result = await cachedFontsPromise;
  if (!result || result.length === 0) {
    cachedFontsPromise = null;
  }
  return result || [];
}

function resolveBrand(params, requestUrl) {
  const raw = String(params.get('brand') || '').trim().toLowerCase();
  if (raw === 'thpt') return 'thpt';
  if (raw === 'hnue') return 'hnue';
  return isThptHost(requestUrl.hostname) ? 'thpt' : 'hnue';
}

function buildHomeHtml(params, logoDataUrl, brand) {
  const isThpt = brand === 'thpt';
  const title = escapeHtml(
    truncateText(
      params.get('title') ||
        (isThpt
          ? 'Ôn Thi Tốt Nghiệp THPT 2025+ — 11 Môn GDPT 2018 & Chuẩn Bộ GD&ĐT'
          : 'Ôn Thi Trắc Nghiệm ĐHSP Hà Nội Miễn Phí & Không Giới Hạn'),
      96,
    ),
  );
  const summary = escapeHtml(
    truncateText(
      params.get('summary') ||
        (isThpt
          ? 'Đề minh họa 3 phần, phân loại Lớp 10–11–12 & THPTQG, tính điểm Tốt nghiệp 50/50 + Tổ hợp ĐH và Đấu Trường Live.'
          : 'Tạo đề AI từ PDF/Word, công thức Toán – Hóa chuẩn LaTeX, quét phiếu OMR và Đấu Trường Live.'),
      150,
    ),
  );
  const bg = isThpt
    ? 'linear-gradient(135deg,#022c22 0%,#064e3b 52%,#0f766e 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e1b4b 55%,#312e81 100%)';

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:#0f172a;background-image:${bg};color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <div style="display:flex;flex-direction:column;">
            <span style="font-size:26px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">${isThpt ? 'THPT Quiz' : 'HNUE Quiz'}</span>
            <span style="font-size:15px;font-weight:500;color:${isThpt ? '#a7f3d0' : '#94a3b8'};">${isThpt ? 'Ôn thi Tốt nghiệp THPT • GDPT 2018' : 'Ôn thi trắc nghiệm ĐHSP Hà Nội'}</span>
          </div>
        </div>
        <span style="display:flex;align-items:center;padding:8px 20px;border-radius:999px;background-color:rgba(16,185,129,0.22);border:1px solid rgba(110,231,183,0.45);color:#a7f3d0;font-size:18px;font-weight:700;">${isThpt ? 'Form 2025–2026 • Miễn phí' : 'Miễn phí 100%'}</span>
      </div>

      <div style="display:flex;flex-direction:column;gap:20px;">
        <div style="display:flex;font-size:50px;font-weight:700;line-height:1.2;color:#ffffff;letter-spacing:-0.02em;">
          ${title}
        </div>
        <div style="display:flex;font-size:22px;font-weight:500;line-height:1.45;color:#cbd5e1;">
          ${summary}
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid rgba(255,255,255,0.2);">
        <span style="font-size:20px;font-weight:500;color:${isThpt ? '#d1fae5' : '#cbd5e1'};">${isThpt ? 'thpt-quiz.iamjulies.id.vn' : 'hnue-quiz.iamjulies.id.vn'}</span>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:${isThpt ? '#10b981' : '#4f46e5'};color:${isThpt ? '#052e16' : '#ffffff'};font-size:20px;font-weight:700;">Vào ôn thi ngay →</span>
      </div>
    </div>
  `;
}

function buildQuizHtml(params, logoDataUrl, brand) {
  const isThpt = brand === 'thpt';
  const brandName = isThpt ? 'THPT Quiz' : 'HNUE Quiz';
  const brandSub = isThpt ? 'THPT Quiz • Ôn thi GDPT 2018' : 'Ôn thi trắc nghiệm ĐHSP Hà Nội';
  const title = escapeHtml(truncateText(params.get('title') || `Bộ đề ôn thi ${brandName}`, 96));
  const course = escapeHtml(truncateText(params.get('course') || (isThpt ? 'Môn thi THPTQG' : 'Ngân hàng đề HNUE'), 56));
  const code = escapeHtml(truncateText(params.get('code') || '', 16));
  const gradeBadge = escapeHtml(formatGradeLevelBadge(params.get('grade')));
  const qCount = Number(params.get('q')) || 0;
  const timeLimit = Number(params.get('t')) || 0;
  const author = escapeHtml(truncateText(params.get('author') || '', 40));

  const chips = [];
  if (gradeBadge) chips.push(gradeBadge);
  if (qCount > 0) chips.push(`${qCount} câu hỏi`);
  if (timeLimit > 0) chips.push(`${timeLimit} phút`);
  if (author) chips.push(`Tác giả: ${author}`);

  const bg = isThpt
    ? 'linear-gradient(135deg,#022c22 0%,#064e3b 52%,#0f766e 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e1b4b 55%,#312e81 100%)';

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:#0f172a;background-image:${bg};color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <div style="display:flex;flex-direction:column;">
            <span style="font-size:24px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">${brandName}</span>
            <span style="font-size:14px;font-weight:500;color:${isThpt ? '#a7f3d0' : '#94a3b8'};">${brandSub}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="display:flex;align-items:center;padding:8px 18px;border-radius:999px;background-color:${isThpt ? 'rgba(16,185,129,0.22)' : 'rgba(99,102,241,0.22)'};border:1px solid ${isThpt ? 'rgba(110,231,183,0.45)' : 'rgba(165,180,252,0.4)'};color:${isThpt ? '#a7f3d0' : '#c7d2fe'};font-size:18px;font-weight:700;">${course}</span>
          ${code ? `<span style="display:flex;align-items:center;padding:8px 16px;border-radius:999px;background-color:rgba(16,185,129,0.2);border:1px solid rgba(52,211,153,0.45);color:#6ee7b7;font-size:18px;font-weight:700;">#${code}</span>` : ''}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:20px;margin-top:24px;margin-bottom:24px;">
        <div style="display:flex;font-size:50px;font-weight:700;line-height:1.22;color:#ffffff;letter-spacing:-0.02em;">
          ${title}
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid rgba(148,163,184,0.25);">
        <div style="display:flex;align-items:center;gap:14px;">
          ${chips
            .map(
              (c) =>
                `<span style="display:flex;align-items:center;padding:10px 18px;border-radius:12px;background-color:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.14);color:#e2e8f0;font-size:20px;font-weight:500;">${escapeHtml(c)}</span>`,
            )
            .join('')}
        </div>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:${isThpt ? '#10b981' : '#4f46e5'};color:${isThpt ? '#052e16' : '#ffffff'};font-size:20px;font-weight:700;">Làm bài ngay →</span>
      </div>
    </div>
  `;
}

function buildNoteHtml(params, logoDataUrl, brand) {
  const isThpt = brand === 'thpt';
  const brandName = isThpt ? 'THPT Quiz' : 'HNUE Quiz';
  const title = escapeHtml(truncateText(params.get('title') || `Tóm tắt Lý thuyết ${brandName}`, 92));
  const course = escapeHtml(truncateText(params.get('course') || 'Lý thuyết trọng tâm', 56));
  const gradeBadge = escapeHtml(formatGradeLevelBadge(params.get('grade')));
  const summary = escapeHtml(
    truncateText(
      params.get('summary') ||
        (isThpt
          ? 'Hệ thống kiến thức, công thức và sơ đồ ôn tập nhanh GDPT 2018 (Lớp 10–12 & THPTQG).'
          : 'Hệ thống kiến thức, công thức và sơ đồ ôn tập nhanh dành cho sinh viên ĐHSP Hà Nội.'),
      150,
    ),
  );
  const author = escapeHtml(truncateText(params.get('author') || '', 40));

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:#0f172a;background-image:linear-gradient(135deg,#0f172a 0%,#064e3b 55%,#0f766e 100%);color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <div style="display:flex;flex-direction:column;">
            <span style="font-size:24px;font-weight:700;color:#ffffff;">${brandName}</span>
            <span style="font-size:14px;font-weight:500;color:#a7f3d0;">${isThpt ? 'THPT Quiz • Ôn thi GDPT 2018' : 'Tóm tắt Lý thuyết'}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          ${gradeBadge ? `<span style="display:flex;align-items:center;padding:8px 16px;border-radius:999px;background-color:rgba(245,158,11,0.22);border:1px solid rgba(251,191,36,0.45);color:#fde68a;font-size:18px;font-weight:700;">${gradeBadge}</span>` : ''}
          <span style="display:flex;align-items:center;padding:8px 20px;border-radius:999px;background-color:rgba(16,185,129,0.24);border:1px solid rgba(110,231,183,0.45);color:#a7f3d0;font-size:18px;font-weight:700;">${course}</span>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:18px;">
        <div style="display:flex;font-size:48px;font-weight:700;line-height:1.22;color:#ffffff;">
          ${title}
        </div>
        <div style="display:flex;font-size:22px;font-weight:500;line-height:1.45;color:#cbd5e1;">
          ${summary}
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid rgba(255,255,255,0.2);">
        <span style="font-size:20px;font-weight:500;color:#d1fae5;">${author ? `Biên soạn: ${author}` : 'Tài liệu ôn tập miễn phí'}</span>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:#10b981;color:#052e16;font-size:20px;font-weight:700;">Đọc ngay →</span>
      </div>
    </div>
  `;
}

function buildProfileHtml(params, avatarDataUrl, logoDataUrl, brand) {
  const isThpt = brand === 'thpt';
  const brandName = isThpt ? 'THPT Quiz' : 'HNUE Quiz';
  const name = escapeHtml(truncateText(params.get('name') || `Thành viên ${brandName}`, 56));
  const sub = escapeHtml(
    truncateText(params.get('sub') || (isThpt ? 'Cộng đồng ôn thi THPT Quốc gia' : 'Cộng đồng ôn thi ĐHSP Hà Nội'), 90),
  );
  const initial = escapeHtml((params.get('name') || (isThpt ? 'T' : 'H')).trim().charAt(0).toUpperCase() || 'H');

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:#0f172a;background-image:linear-gradient(135deg,#0f172a 0%,#1e1b4b 50%,#4c1d95 100%);color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <span style="font-size:24px;font-weight:700;color:#ffffff;">${brandName} • Hồ sơ thành viên</span>
        </div>
        <span style="display:flex;align-items:center;padding:8px 18px;border-radius:999px;background-color:rgba(245,158,11,0.2);border:1px solid rgba(251,191,36,0.45);color:#fde68a;font-size:18px;font-weight:700;">Thành viên cộng đồng</span>
      </div>

      <div style="display:flex;align-items:center;gap:36px;">
        ${
          avatarDataUrl
            ? `<img src="${avatarDataUrl}" width="150" height="150" style="width:150px;height:150px;border-radius:999px;object-fit:cover;border:4px solid rgba(165,180,252,0.6);" />`
            : `<div style="display:flex;align-items:center;justify-content:center;width:150px;height:150px;border-radius:999px;background-color:#4f46e5;border:4px solid rgba(165,180,252,0.6);color:#ffffff;font-size:64px;font-weight:700;">${initial}</div>`
        }
        <div style="display:flex;flex-direction:column;gap:12px;flex:1;">
          <div style="display:flex;font-size:52px;font-weight:700;line-height:1.18;color:#ffffff;">
            ${name}
          </div>
          <div style="display:flex;font-size:24px;font-weight:500;line-height:1.4;color:#cbd5e1;">
            ${sub}
          </div>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid rgba(255,255,255,0.2);">
        <span style="font-size:20px;font-weight:500;color:#cbd5e1;">${isThpt ? 'thpt-quiz.iamjulies.id.vn' : 'hnue-quiz.iamjulies.id.vn'}</span>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:#6366f1;color:#ffffff;font-size:20px;font-weight:700;">Xem hồ sơ →</span>
      </div>
    </div>
  `;
}

export async function onRequest(context) {
  try {
    const url = new URL(context.request.url);
    const params = url.searchParams;
    const type = params.get('type') || 'quiz';
    const brand = resolveBrand(params, url);
    if (!params.get('brand') && brand === 'thpt') {
      params.set('brand', 'thpt');
    }
    const isHead = context.request.method === 'HEAD';

    const { canonicalQuery, hashHex } = await computeOgCanonicalAndHash(params);
    const r2OgUrl = `${R2_CDN_ORIGIN}/og-cache/v1/${hashHex}.png`;

    // 1. Fast R2 Cache lookup (< 30ms for preview bots)
    try {
      const r2Res = await fetchWithTimeout(
        r2OgUrl,
        {
          method: isHead ? 'HEAD' : 'GET',
          cf: { cacheTtl: 86400, cacheEverything: true },
        },
        1200,
      );
      const r2Ct = (r2Res.headers.get('content-type') || '').toLowerCase();
      if (r2Res.ok && r2Ct.includes('image/png')) {
        return new Response(isHead ? null : r2Res.body, {
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=86400, s-maxage=604800',
            'X-OG-Cache': 'R2-HIT',
          },
        });
      }
    } catch {
      // Cache miss or timeout -> render dynamically below
    }

    // 2. Render OG image on miss (pre-resolving logo & profile avatar into safe PNG/JPEG data URLs)
    const avatarUrl = type === 'profile' ? params.get('avatar') || '' : '';
    const [fonts, logoDataUrl, avatarDataUrl] = await Promise.all([
      loadVietnameseFonts(),
      loadLogoDataUrl(),
      avatarUrl
        ? fetchSafeImageDataUrl(avatarUrl, { maxBytes: 400 * 1024, timeoutMs: 1200 })
        : Promise.resolve(null),
    ]);

    const html =
      type === 'home'
        ? buildHomeHtml(params, logoDataUrl, brand)
        : type === 'note'
          ? buildNoteHtml(params, logoDataUrl, brand)
          : type === 'profile'
            ? buildProfileHtml(params, avatarDataUrl, logoDataUrl, brand)
            : buildQuizHtml(params, logoDataUrl, brand);

    const rendered = new ImageResponse(html, {
      width: 1200,
      height: 630,
      fonts: fonts.length > 0 ? fonts : undefined,
    });
    const pngBytes = new Uint8Array(await rendered.arrayBuffer());

    const isValidPng =
      pngBytes.byteLength > 64 &&
      pngBytes[0] === 0x89 &&
      pngBytes[1] === 0x50 &&
      pngBytes[2] === 0x4e &&
      pngBytes[3] === 0x47;

    if (
      isValidPng &&
      pngBytes.byteLength <= 512 * 1024 &&
      typeof context.waitUntil === 'function'
    ) {
      context.waitUntil(
        fetch(`${WORKER_CACHE_ORIGIN}/og-cache/put?${canonicalQuery}`, {
          method: 'POST',
          headers: { 'Content-Type': 'image/png' },
          body: pngBytes,
        }).catch(() => {}),
      );
    }

    return new Response(isHead ? null : pngBytes, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(pngBytes.byteLength),
        'Cache-Control': 'public, max-age=86400, s-maxage=604800',
        'X-OG-Cache': 'MISS',
      },
    });
  } catch {
    const fallbackOrigin = isThptHost(new URL(context.request.url).hostname)
      ? THPT_ORIGIN
      : SITE_ORIGIN;
    return Response.redirect(`${fallbackOrigin}/og-cover.jpg`, 302);
  }
}
