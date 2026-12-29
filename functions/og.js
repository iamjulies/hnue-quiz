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
let cachedLogoPromiseUni = null;
let cachedLogoPromiseThpt = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function loadLogoDataUrl(isThpt, requestOrigin) {
  if (isThpt) {
    if (!cachedLogoPromiseThpt) {
      const origin = requestOrigin || THPT_ORIGIN;
      cachedLogoPromiseThpt = fetchSafeImageDataUrl(`${origin}/favicon-thpt.png`, {
        maxBytes: 400 * 1024,
        timeoutMs: 1200,
      }).then((val) => {
        if (!val) cachedLogoPromiseThpt = null;
        return val;
      });
    }
    return await cachedLogoPromiseThpt;
  }
  if (!cachedLogoPromiseUni) {
    cachedLogoPromiseUni = fetchSafeImageDataUrl(`${SITE_ORIGIN}/apple-touch-icon-v2.png`, {
      maxBytes: 400 * 1024,
      timeoutMs: 1200,
    }).then((val) => {
      if (!val) cachedLogoPromiseUni = null;
      return val;
    });
  }
  return await cachedLogoPromiseUni;
}

function renderBrandLogoHtml(logoDataUrl, isThpt) {
  if (logoDataUrl) {
    return `<img src="${logoDataUrl}" width="42" height="42" style="width:42px;height:42px;border-radius:11px;object-fit:cover;border:${isThpt ? '1.5px solid rgba(252,211,141,0.55)' : '1px solid rgba(255,255,255,0.2)'};" />`;
  }
  return `<div style="display:flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:11px;background-color:${isThpt ? '#4c1d95' : '#4f46e5'};border:${isThpt ? '1.5px solid rgba(252,211,141,0.55)' : 'none'};color:${isThpt ? '#fcd38d' : '#ffffff'};font-size:21px;font-weight:700;">${isThpt ? 'T' : 'H'}</div>`;
}

function renderChampagneStarSvg(size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="display:flex;flex-shrink:0;"><path d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4Z" fill="#fcd38d"/></svg>`;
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
    ? 'linear-gradient(135deg,#1b0b4f 0%,#3b1785 52%,#4c1d95 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e1b4b 55%,#312e81 100%)';

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:${isThpt ? '#1b0b4f' : '#0f172a'};background-image:${bg};color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <div style="display:flex;flex-direction:column;">
            <span style="font-size:26px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">${isThpt ? 'THPT Quiz' : 'HNUE Quiz'}</span>
            <span style="font-size:15px;font-weight:500;color:${isThpt ? '#ddd6fe' : '#94a3b8'};">${isThpt ? 'Ôn thi Tốt nghiệp THPT • GDPT 2018' : 'Ôn thi trắc nghiệm ĐHSP Hà Nội'}</span>
          </div>
        </div>
        <span style="display:flex;align-items:center;gap:8px;padding:9px 20px;border-radius:999px;background-color:${isThpt ? 'rgba(196,181,253,0.16)' : 'rgba(16,185,129,0.22)'};border:1px solid ${isThpt ? 'rgba(252,211,141,0.52)' : 'rgba(110,231,183,0.45)'};color:${isThpt ? '#fcd38d' : '#a7f3d0'};font-size:18px;font-weight:700;">${isThpt ? `${renderChampagneStarSvg(16)} Form 2025–2026 • Miễn phí` : 'Miễn phí 100%'}</span>
      </div>

      <div style="display:flex;flex-direction:column;gap:20px;">
        <div style="display:flex;font-size:50px;font-weight:700;line-height:1.2;color:#ffffff;letter-spacing:-0.02em;">
          ${title}
        </div>
        <div style="display:flex;font-size:22px;font-weight:500;line-height:1.45;color:${isThpt ? '#e9d5ff' : '#cbd5e1'};">
          ${summary}
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid ${isThpt ? 'rgba(196,181,253,0.28)' : 'rgba(255,255,255,0.2)'};">
        <span style="font-size:20px;font-weight:500;color:${isThpt ? '#ddd6fe' : '#cbd5e1'};">${isThpt ? 'thpt-quiz.iamjulies.id.vn' : 'hnue-quiz.iamjulies.id.vn'}</span>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:${isThpt ? '#fcd38d' : '#4f46e5'};color:${isThpt ? '#1b0b4f' : '#ffffff'};font-size:20px;font-weight:700;">Vào ôn thi ngay →</span>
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
    ? 'linear-gradient(135deg,#1b0b4f 0%,#3b1785 52%,#4c1d95 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e1b4b 55%,#312e81 100%)';

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:${isThpt ? '#1b0b4f' : '#0f172a'};background-image:${bg};color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <div style="display:flex;flex-direction:column;">
            <span style="font-size:24px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">${brandName}</span>
            <span style="font-size:14px;font-weight:500;color:${isThpt ? '#ddd6fe' : '#94a3b8'};">${brandSub}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="display:flex;align-items:center;padding:8px 18px;border-radius:999px;background-color:${isThpt ? 'rgba(196,181,253,0.18)' : 'rgba(99,102,241,0.22)'};border:1px solid ${isThpt ? 'rgba(221,214,254,0.42)' : 'rgba(165,180,252,0.4)'};color:${isThpt ? '#f3e8ff' : '#c7d2fe'};font-size:18px;font-weight:700;">${course}</span>
          ${code ? `<span style="display:flex;align-items:center;gap:6px;padding:8px 16px;border-radius:999px;background-color:${isThpt ? 'rgba(252,211,141,0.16)' : 'rgba(16,185,129,0.2)'};border:1px solid ${isThpt ? 'rgba(252,211,141,0.52)' : 'rgba(52,211,153,0.45)'};color:${isThpt ? '#fcd38d' : '#6ee7b7'};font-size:18px;font-weight:700;">${isThpt ? renderChampagneStarSvg(14) : ''}#${code}</span>` : ''}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:20px;margin-top:24px;margin-bottom:24px;">
        <div style="display:flex;font-size:50px;font-weight:700;line-height:1.22;color:#ffffff;letter-spacing:-0.02em;">
          ${title}
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid ${isThpt ? 'rgba(196,181,253,0.28)' : 'rgba(148,163,184,0.25)'};">
        <div style="display:flex;align-items:center;gap:14px;">
          ${chips
            .map(
              (c) =>
                `<span style="display:flex;align-items:center;padding:10px 18px;border-radius:12px;background-color:${isThpt ? 'rgba(196,181,253,0.14)' : 'rgba(255,255,255,0.08)'};border:1px solid ${isThpt ? 'rgba(221,214,254,0.24)' : 'rgba(255,255,255,0.14)'};color:${isThpt ? '#f3e8ff' : '#e2e8f0'};font-size:20px;font-weight:500;">${escapeHtml(c)}</span>`,
            )
            .join('')}
        </div>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:${isThpt ? '#fcd38d' : '#4f46e5'};color:${isThpt ? '#1b0b4f' : '#ffffff'};font-size:20px;font-weight:700;">Làm bài ngay →</span>
      </div>
    </div>
  `;
}

function buildNoteHtml(params, logoDataUrl, brand) {
  const isThpt = brand === 'thpt';
  const brandName = isThpt ? 'THPT Quiz' : 'HNUE Quiz';
  const isVideo = params.get('kind') === 'video';
  const channel = escapeHtml(truncateText(params.get('channel') || '', 40));
  const title = escapeHtml(
    truncateText(
      params.get('title') || (isVideo ? `Video bài giảng ${brandName}` : `Tóm tắt Lý thuyết ${brandName}`),
      92,
    ),
  );
  const course = escapeHtml(
    truncateText(params.get('course') || (isVideo ? 'Video ôn tập' : 'Lý thuyết trọng tâm'), 56),
  );
  const gradeBadge = escapeHtml(formatGradeLevelBadge(params.get('grade')));
  const summary = escapeHtml(
    truncateText(
      params.get('summary') ||
        (isVideo
          ? 'Video bài giảng ôn tập trực quan kèm ghi chú kiến thức và công thức trọng tâm.'
          : isThpt
            ? 'Hệ thống kiến thức, công thức và sơ đồ ôn tập nhanh GDPT 2018 (Lớp 10–12 & THPTQG).'
            : 'Hệ thống kiến thức, công thức và sơ đồ ôn tập nhanh dành cho sinh viên ĐHSP Hà Nội.'),
      150,
    ),
  );
  const author = escapeHtml(truncateText(params.get('author') || '', 40));

  const bg = isThpt
    ? 'linear-gradient(135deg,#1b0b4f 0%,#3b1785 52%,#4c1d95 100%)'
    : isVideo
      ? 'linear-gradient(135deg,#0f172a 0%,#4c0519 55%,#9f1239 100%)'
      : 'linear-gradient(135deg,#0f172a 0%,#064e3b 55%,#0f766e 100%)';
  const subLabel = isVideo
    ? isThpt
      ? 'THPT Quiz • Video bài giảng'
      : 'Video bài giảng'
    : isThpt
      ? 'THPT Quiz • Ôn thi GDPT 2018'
      : 'Tóm tắt Lý thuyết';
  const footerLeft = isVideo
    ? channel
      ? `Kênh: ${channel}`
      : author
        ? `Chia sẻ: ${author}`
        : 'Video bài giảng miễn phí'
    : author
      ? `Biên soạn: ${author}`
      : 'Tài liệu ôn tập miễn phí';

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:${isThpt ? '#1b0b4f' : '#0f172a'};background-image:${bg};color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <div style="display:flex;flex-direction:column;">
            <span style="font-size:24px;font-weight:700;color:#ffffff;">${brandName}</span>
            <span style="font-size:14px;font-weight:500;color:${isThpt ? '#ddd6fe' : isVideo ? '#fecdd3' : '#a7f3d0'};">${subLabel}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          ${isVideo ? `<span style="display:flex;align-items:center;gap:6px;padding:8px 16px;border-radius:999px;background-color:${isThpt ? 'rgba(244,63,94,0.28)' : 'rgba(244,63,94,0.3)'};border:1px solid rgba(253,164,175,0.55);color:#ffe4e6;font-size:18px;font-weight:700;">▶ Video</span>` : ''}
          ${gradeBadge ? `<span style="display:flex;align-items:center;gap:6px;padding:8px 16px;border-radius:999px;background-color:${isThpt ? 'rgba(252,211,141,0.18)' : 'rgba(245,158,11,0.22)'};border:1px solid ${isThpt ? 'rgba(252,211,141,0.52)' : 'rgba(251,191,36,0.45)'};color:${isThpt ? '#fcd38d' : '#fde68a'};font-size:18px;font-weight:700;">${isThpt ? renderChampagneStarSvg(14) : ''}${gradeBadge}</span>` : ''}
          <span style="display:flex;align-items:center;padding:8px 20px;border-radius:999px;background-color:${isThpt ? 'rgba(196,181,253,0.18)' : isVideo ? 'rgba(255,255,255,0.14)' : 'rgba(16,185,129,0.24)'};border:1px solid ${isThpt ? 'rgba(221,214,254,0.42)' : isVideo ? 'rgba(255,255,255,0.32)' : 'rgba(110,231,183,0.45)'};color:${isThpt ? '#f3e8ff' : isVideo ? '#ffffff' : '#a7f3d0'};font-size:18px;font-weight:700;">${course}</span>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:18px;">
        <div style="display:flex;font-size:48px;font-weight:700;line-height:1.22;color:#ffffff;">
          ${title}
        </div>
        <div style="display:flex;font-size:22px;font-weight:500;line-height:1.45;color:${isThpt ? '#e9d5ff' : '#cbd5e1'};">
          ${summary}
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid ${isThpt ? 'rgba(196,181,253,0.28)' : 'rgba(255,255,255,0.2)'};">
        <span style="font-size:20px;font-weight:500;color:${isThpt ? '#ddd6fe' : isVideo ? '#fecdd3' : '#d1fae5'};">${footerLeft}</span>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:${isThpt ? '#fcd38d' : isVideo ? '#f43f5e' : '#10b981'};color:${isThpt ? '#1b0b4f' : isVideo ? '#ffffff' : '#052e16'};font-size:20px;font-weight:700;">${isVideo ? 'Xem video ngay →' : 'Đọc ngay →'}</span>
      </div>
    </div>
  `;
}

function buildCollectionHtml(params, logoDataUrl, brand) {
  const isThpt = brand === 'thpt';
  const brandName = isThpt ? 'THPT Quiz' : 'HNUE Quiz';
  const title = escapeHtml(truncateText(params.get('title') || 'Tuyển tập bộ đề', 100));
  const course = escapeHtml(
    truncateText(params.get('course') || (isThpt ? 'Tổng hợp THPT' : 'Tổng hợp HNUE'), 48),
  );
  const count = Math.max(0, Math.trunc(Number(params.get('count')) || 0));
  const priceVnd = Math.max(0, Math.trunc(Number(params.get('price')) || 0));
  const isOfficial = params.get('official') === '1';
  const priceText = priceVnd > 0 ? `${priceVnd.toLocaleString('vi-VN')}đ` : 'Miễn phí';
  const author = escapeHtml(truncateText(params.get('author') || '', 40));

  const badgeLabel = isOfficial
    ? priceVnd > 0
      ? 'TUYỂN TẬP CHÍNH THỨC • VIP'
      : 'TUYỂN TẬP CHÍNH THỨC'
    : priceVnd > 0
      ? 'TUYỂN TẬP VIP'
      : 'TUYỂN TẬP BỘ ĐỀ';

  const bg = isThpt
    ? 'linear-gradient(135deg,#1b0b4f 0%,#3b1785 52%,#4c1d95 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e1b4b 50%,#4c1d95 100%)';

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:${isThpt ? '#1b0b4f' : '#0f172a'};background-image:${bg};color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <div style="display:flex;flex-direction:column;">
            <span style="font-size:24px;font-weight:700;color:#ffffff;">${brandName}</span>
            <span style="font-size:14px;font-weight:500;color:${isThpt ? '#ddd6fe' : '#c7d2fe'};">${badgeLabel}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="display:flex;align-items:center;padding:8px 20px;border-radius:999px;background-color:${isThpt ? 'rgba(196,181,253,0.18)' : 'rgba(99,102,241,0.22)'};border:1px solid ${isThpt ? 'rgba(221,214,254,0.42)' : 'rgba(165,180,252,0.45)'};color:${isThpt ? '#f3e8ff' : '#e0e7ff'};font-size:18px;font-weight:700;">${course}</span>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:22px;">
        <div style="display:flex;font-size:50px;font-weight:700;line-height:1.22;color:#ffffff;">
          ${title}
        </div>
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
          <span style="display:flex;align-items:center;padding:10px 20px;border-radius:14px;background-color:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.2);font-size:20px;font-weight:700;color:#f8fafc;">📚 ${count > 0 ? `${count} đề thi` : 'Series luyện tập'}</span>
          <span style="display:flex;align-items:center;gap:6px;padding:10px 22px;border-radius:14px;background-color:${priceVnd > 0 ? (isThpt ? 'rgba(252,211,141,0.22)' : 'rgba(245,158,11,0.22)') : 'rgba(16,185,129,0.22)'};border:1px solid ${priceVnd > 0 ? (isThpt ? 'rgba(252,211,141,0.55)' : 'rgba(251,191,36,0.5)') : 'rgba(110,231,183,0.48)'};font-size:20px;font-weight:700;color:${priceVnd > 0 ? (isThpt ? '#fcd38d' : '#fde68a') : '#a7f3d0'};">${priceVnd > 0 ? `${isThpt ? renderChampagneStarSvg(14) : ''}💎 ${priceText}` : '✓ Miễn phí'}</span>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid ${isThpt ? 'rgba(196,181,253,0.28)' : 'rgba(255,255,255,0.2)'};">
        <span style="font-size:20px;font-weight:500;color:${isThpt ? '#ddd6fe' : '#cbd5e1'};">${author ? `Biên soạn: ${author}` : `Tuyển tập trên ${brandName}`}</span>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:${isThpt ? '#fcd38d' : '#6366f1'};color:${isThpt ? '#1b0b4f' : '#ffffff'};font-size:20px;font-weight:700;">Mở tuyển tập →</span>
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
  const bg = isThpt
    ? 'linear-gradient(135deg,#1b0b4f 0%,#3b1785 52%,#4c1d95 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e1b4b 50%,#4c1d95 100%)';

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:56px 64px;background-color:${isThpt ? '#1b0b4f' : '#0f172a'};background-image:${bg};color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <span style="font-size:24px;font-weight:700;color:#ffffff;">${brandName} • Hồ sơ thành viên</span>
        </div>
        <span style="display:flex;align-items:center;gap:6px;padding:8px 18px;border-radius:999px;background-color:${isThpt ? 'rgba(252,211,141,0.16)' : 'rgba(245,158,11,0.2)'};border:1px solid ${isThpt ? 'rgba(252,211,141,0.5)' : 'rgba(251,191,36,0.45)'};color:${isThpt ? '#fcd38d' : '#fde68a'};font-size:18px;font-weight:700;">${isThpt ? renderChampagneStarSvg(14) : ''}Thành viên cộng đồng</span>
      </div>

      <div style="display:flex;align-items:center;gap:36px;">
        ${
          avatarDataUrl
            ? `<img src="${avatarDataUrl}" width="150" height="150" style="width:150px;height:150px;border-radius:999px;object-fit:cover;border:4px solid ${isThpt ? 'rgba(252,211,141,0.65)' : 'rgba(165,180,252,0.6)'};" />`
            : `<div style="display:flex;align-items:center;justify-content:center;width:150px;height:150px;border-radius:999px;background-color:${isThpt ? '#4c1d95' : '#4f46e5'};border:4px solid ${isThpt ? 'rgba(252,211,141,0.65)' : 'rgba(165,180,252,0.6)'};color:${isThpt ? '#fcd38d' : '#ffffff'};font-size:64px;font-weight:700;">${initial}</div>`
        }
        <div style="display:flex;flex-direction:column;gap:12px;flex:1;">
          <div style="display:flex;font-size:52px;font-weight:700;line-height:1.18;color:#ffffff;">
            ${name}
          </div>
          <div style="display:flex;font-size:24px;font-weight:500;line-height:1.4;color:${isThpt ? '#e9d5ff' : '#cbd5e1'};">
            ${sub}
          </div>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:24px;border-top:1px solid ${isThpt ? 'rgba(196,181,253,0.28)' : 'rgba(255,255,255,0.2)'};">
        <span style="font-size:20px;font-weight:500;color:${isThpt ? '#ddd6fe' : '#cbd5e1'};">${isThpt ? 'thpt-quiz.iamjulies.id.vn' : 'hnue-quiz.iamjulies.id.vn'}</span>
        <span style="display:flex;align-items:center;padding:12px 24px;border-radius:14px;background-color:${isThpt ? '#fcd38d' : '#6366f1'};color:${isThpt ? '#1b0b4f' : '#ffffff'};font-size:20px;font-weight:700;">Xem hồ sơ →</span>
      </div>
    </div>
  `;
}

function buildArenaHtml(params, logoDataUrl, brand) {
  const isThpt = brand === 'thpt';
  const brandName = isThpt ? 'THPT Quiz' : 'HNUE Quiz';
  const code = escapeHtml(truncateText(params.get('code') || 'ARENA', 16).toUpperCase());
  const title = escapeHtml(
    truncateText(params.get('title') || `Phòng Đấu Trường Live ${brandName}`, 92),
  );
  const course = escapeHtml(truncateText(params.get('course') || '', 48));
  const rawMode = String(params.get('mode') || '').trim().toLowerCase();
  const modeLabel =
    rawMode === 'race'
      ? '🏃 Đua cả đề'
      : rawMode === 'kahoot'
        ? '⚡ Kahoot từng câu'
        : '⚡ Thi đấu trực tiếp';
  const qCount = Math.max(0, Math.trunc(Number(params.get('q')) || 0));
  const host = escapeHtml(truncateText(params.get('host') || '', 40));

  const chips = [];
  if (course) chips.push(course);
  chips.push(modeLabel);
  if (qCount > 0) chips.push(`${qCount} câu hỏi`);
  if (host) chips.push(`Chủ phòng: ${host}`);

  const bg = isThpt
    ? 'linear-gradient(135deg,#1b0b4f 0%,#3b1785 52%,#5b21b6 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e1b4b 48%,#4c1d95 100%)';

  return `
    <div style="display:flex;flex-direction:column;justify-content:space-between;width:1200px;height:630px;padding:52px 64px;background-color:${isThpt ? '#1b0b4f' : '#0f172a'};background-image:${bg};color:#ffffff;font-family:'Be Vietnam Pro',sans-serif;">
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderBrandLogoHtml(logoDataUrl, isThpt)}
          <div style="display:flex;flex-direction:column;">
            <span style="font-size:26px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">${brandName}</span>
            <span style="font-size:14px;font-weight:500;color:${isThpt ? '#ddd6fe' : '#c7d2fe'};">${isThpt ? 'Đấu Trường Live • THPT Quốc gia' : 'Đấu Trường Live • Thi đấu thời gian thực'}</span>
          </div>
        </div>
        <span style="display:flex;align-items:center;gap:8px;padding:10px 22px;border-radius:999px;background-color:rgba(245,158,11,0.22);border:1.5px solid rgba(252,211,77,0.65);color:#fde68a;font-size:19px;font-weight:700;">⚔️ ĐẤU TRƯỜNG LIVE</span>
      </div>

      <div style="display:flex;flex-direction:column;gap:18px;margin-top:16px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;gap:14px;">
          <span style="display:flex;align-items:center;gap:8px;padding:10px 24px;border-radius:16px;background-color:${isThpt ? 'rgba(252,211,141,0.22)' : 'rgba(244,63,94,0.24)'};border:1.5px solid ${isThpt ? 'rgba(252,211,141,0.68)' : 'rgba(251,113,133,0.62)'};color:${isThpt ? '#fcd38d' : '#fecdd3'};font-size:32px;font-weight:700;letter-spacing:0.06em;">#${code}</span>
        </div>
        <div style="display:flex;font-size:48px;font-weight:700;line-height:1.2;color:#ffffff;letter-spacing:-0.02em;">
          ${title}
        </div>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          ${chips
            .map(
              (c) =>
                `<span style="display:flex;align-items:center;padding:9px 18px;border-radius:12px;background-color:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.18);color:${isThpt ? '#f3e8ff' : '#e2e8f0'};font-size:19px;font-weight:500;">${escapeHtml(c)}</span>`,
            )
            .join('')}
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding-top:22px;border-top:1px solid ${isThpt ? 'rgba(196,181,253,0.28)' : 'rgba(255,255,255,0.2)'};">
        <span style="font-size:20px;font-weight:500;color:${isThpt ? '#ddd6fe' : '#cbd5e1'};">${isThpt ? 'thpt-quiz.iamjulies.id.vn' : 'hnue-quiz.iamjulies.id.vn'}</span>
        <span style="display:flex;align-items:center;padding:12px 26px;border-radius:14px;background-color:${isThpt ? '#fcd38d' : '#f59e0b'};color:${isThpt ? '#1b0b4f' : '#0f172a'};font-size:21px;font-weight:700;">Tham gia ngay →</span>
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
      loadLogoDataUrl(brand === 'thpt', url.origin),
      avatarUrl
        ? fetchSafeImageDataUrl(avatarUrl, { maxBytes: 400 * 1024, timeoutMs: 1200 })
        : Promise.resolve(null),
    ]);

    const html =
      type === 'home'
        ? buildHomeHtml(params, logoDataUrl, brand)
        : type === 'collection'
          ? buildCollectionHtml(params, logoDataUrl, brand)
          : type === 'note'
            ? buildNoteHtml(params, logoDataUrl, brand)
            : type === 'arena'
              ? buildArenaHtml(params, logoDataUrl, brand)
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
