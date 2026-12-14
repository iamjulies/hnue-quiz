import { useEffect } from 'react';

export const DEFAULT_PAGE_TITLE = 'HNUE Quiz — Ôn Thi Trắc Nghiệm Trực Tuyến (ĐHSP Hà Nội)';
export const DEFAULT_PAGE_DESCRIPTION =
  'Nền tảng ôn thi trắc nghiệm online miễn phí dành cho sinh viên ĐHSP Hà Nội. Tạo đề AI từ tài liệu, hiển thị công thức Toán/Hóa LaTeX, xuất đề PDF chuẩn A4 và chấm phiếu OMR.';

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

export function setPageMeta(title?: string, description?: string): void {
  if (typeof document === 'undefined') return;
  const resolvedTitle = title?.trim() || DEFAULT_PAGE_TITLE;
  const resolvedDesc = description?.trim() || DEFAULT_PAGE_DESCRIPTION;
  document.title = resolvedTitle;
  upsertMeta('name', 'description', resolvedDesc);
  upsertMeta('property', 'og:title', resolvedTitle);
  upsertMeta('property', 'og:description', resolvedDesc);
}

export function usePageMeta(title?: string, description?: string): void {
  useEffect(() => {
    setPageMeta(title, description);
  }, [title, description]);
}
