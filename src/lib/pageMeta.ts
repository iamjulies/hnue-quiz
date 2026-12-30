import { useEffect } from 'react';
import { getBrandConfig, resolveEffectiveStudyTrack, type StudyTrack } from './studyTrack';

export const SITE_ORIGIN =
  typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'https://hnue-quiz.iamjulies.id.vn';

export const DEFAULT_PAGE_TITLE = 'HNUE Quiz — Ôn Thi Trắc Nghiệm Trực Tuyến (ĐHSP Hà Nội)';
export const DEFAULT_PAGE_DESCRIPTION =
  'Nền tảng ôn thi trắc nghiệm online miễn phí dành cho sinh viên ĐHSP Hà Nội. Tạo đề AI từ tài liệu, hiển thị công thức Toán/Hóa LaTeX, xuất đề PDF chuẩn A4 và chấm phiếu OMR.';

const NOINDEX_PREFIXES = ['/login', '/reset-password', '/dashboard', '/create', '/edit', '/user/profile'];

export function isPrivateNoIndexPath(pathname: string): boolean {
  return NOINDEX_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function getRuntimeSiteOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return SITE_ORIGIN;
}

export function buildCanonicalUrl(pathname?: string): string {
  const rawPath =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const trimmed = (rawPath || '/').replace(/\/+$/, '') || '/';
  const normalizedPath = trimmed === '/homepage' ? '/' : trimmed;
  return `${getRuntimeSiteOrigin()}${normalizedPath}`;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function upsertCanonical(url: string): void {
  if (typeof document === 'undefined') return;
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
  upsertMeta('property', 'og:url', url);
}

export function syncBrandDocumentAssets(
  track: StudyTrack = resolveEffectiveStudyTrack(),
  isDark?: boolean,
): void {
  if (typeof document === 'undefined') return;
  const brand = getBrandConfig(track);
  const iconLinks = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="icon"], link[rel="apple-touch-icon"]',
  );
  iconLinks.forEach((link) => {
    if (!link.dataset.hnueHref) {
      link.dataset.hnueHref = link.getAttribute('href') || '';
    }
    if (track === 'thpt') {
      link.setAttribute('href', brand.faviconPath);
    } else if (track === 'english') {
      const isAppleTouch = link.getAttribute('rel') === 'apple-touch-icon';
      link.setAttribute('href', isAppleTouch ? '/apple-touch-icon-eng.png' : brand.faviconPath);
    } else if (link.dataset.hnueHref) {
      link.setAttribute('href', link.dataset.hnueHref);
    }
  });

  const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifestLink) {
    if (!manifestLink.dataset.hnueHref) {
      manifestLink.dataset.hnueHref = manifestLink.getAttribute('href') || '/manifest.webmanifest';
    }
    manifestLink.setAttribute(
      'href',
      track === 'english' ? '/manifest-eng.webmanifest' : manifestLink.dataset.hnueHref,
    );
  }

  upsertMeta('name', 'apple-mobile-web-app-title', brand.name);
  upsertMeta('property', 'og:site_name', brand.name);

  const websiteJsonLdPayload = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: brand.name,
    alternateName: [brand.domainHost],
    url: `${brand.siteOrigin}/`,
  });
  let jsonLdScript = document.querySelector<HTMLScriptElement>('script#hnue-website-jsonld');
  if (!jsonLdScript) {
    jsonLdScript = document.createElement('script');
    jsonLdScript.type = 'application/ld+json';
    jsonLdScript.id = 'hnue-website-jsonld';
    document.head.appendChild(jsonLdScript);
  }
  if (jsonLdScript.textContent !== websiteJsonLdPayload) {
    jsonLdScript.textContent = websiteJsonLdPayload;
  }

  const darkActive =
    typeof isDark === 'boolean'
      ? isDark
      : document.documentElement.classList.contains('dark');
  const isTetActive = document.documentElement.classList.contains('theme-tet');
  const isChristmasActive = document.documentElement.classList.contains('theme-christmas');
  const themeColor = isTetActive
    ? '#1c070b'
    : isChristmasActive
      ? '#0b1d26'
      : track === 'thpt'
        ? darkActive
          ? '#110733'
          : '#5b21b6'
        : track === 'english'
          ? darkActive
            ? '#04281E'
            : '#065F46'
          : darkActive
            ? '#0f172a'
            : '#4f46e5';
  upsertMeta('name', 'theme-color', themeColor);
}

export function setPageMeta(
  title?: string,
  description?: string,
  options?: { pathname?: string; noIndex?: boolean },
): void {
  if (typeof document === 'undefined') return;
  const track = resolveEffectiveStudyTrack();
  const brand = getBrandConfig(track);
  const resolvedTitle = title?.trim() || brand.defaultTitle;
  const resolvedDesc = description?.trim() || brand.defaultDescription;
  const currentPathname = options?.pathname ?? window.location.pathname;
  const noIndex = options?.noIndex ?? isPrivateNoIndexPath(currentPathname);

  document.title = resolvedTitle;
  upsertMeta('name', 'description', resolvedDesc);
  upsertMeta('property', 'og:title', resolvedTitle);
  upsertMeta('property', 'og:description', resolvedDesc);
  upsertMeta('name', 'robots', noIndex ? 'noindex, nofollow' : 'index, follow');
  upsertCanonical(buildCanonicalUrl(currentPathname));
  syncBrandDocumentAssets(track);
}

export function usePageMeta(title?: string, description?: string): void {
  useEffect(() => {
    setPageMeta(title, description);
  }, [title, description]);
}
