import { useEffect } from 'react';

export const SITE_ORIGIN = 'https://hnue-quiz.iamjulies.id.vn';
export const DEFAULT_PAGE_TITLE = 'HNUE Quiz — Ôn Thi Trắc Nghiệm Trực Tuyến (ĐHSP Hà Nội)';
export const DEFAULT_PAGE_DESCRIPTION =
  'Nền tảng ôn thi trắc nghiệm online miễn phí dành cho sinh viên ĐHSP Hà Nội. Tạo đề AI từ tài liệu, hiển thị công thức Toán/Hóa LaTeX, xuất đề PDF chuẩn A4 và chấm phiếu OMR.';

const NOINDEX_PREFIXES = ['/login', '/reset-password', '/dashboard', '/create', '/edit', '/user/profile'];

export function isPrivateNoIndexPath(pathname: string): boolean {
  return NOINDEX_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function buildCanonicalUrl(pathname?: string): string {
  const rawPath =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const trimmed = (rawPath || '/').replace(/\/+$/, '') || '/';
  const normalizedPath = trimmed === '/homepage' ? '/' : trimmed;
  return `${SITE_ORIGIN}${normalizedPath}`;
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

export function setPageMeta(
  title?: string,
  description?: string,
  options?: { pathname?: string; noIndex?: boolean },
): void {
  if (typeof document === 'undefined') return;
  const resolvedTitle = title?.trim() || DEFAULT_PAGE_TITLE;
  const resolvedDesc = description?.trim() || DEFAULT_PAGE_DESCRIPTION;
  const currentPathname = options?.pathname ?? window.location.pathname;
  const noIndex = options?.noIndex ?? isPrivateNoIndexPath(currentPathname);

  document.title = resolvedTitle;
  upsertMeta('name', 'description', resolvedDesc);
  upsertMeta('property', 'og:title', resolvedTitle);
  upsertMeta('property', 'og:description', resolvedDesc);
  upsertMeta('name', 'robots', noIndex ? 'noindex, nofollow' : 'index, follow');
  upsertCanonical(buildCanonicalUrl(currentPathname));
}

export function usePageMeta(title?: string, description?: string): void {
  useEffect(() => {
    setPageMeta(title, description);
  }, [title, description]);
}
