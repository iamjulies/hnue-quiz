import {
  fetchR2Json,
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

  const id = context.params?.id;
  if (!id) {
    return context.next();
  }

  const catalog = await fetchR2Json('catalog/collections.json');
  if (!Array.isArray(catalog)) {
    return context.next();
  }

  const col = catalog.find((item) => item.id === id) || null;
  if (!col) {
    return context.next();
  }

  const resolvedCourse =
    col.course || col.items?.find((it) => it?.quiz?.course)?.quiz?.course || null;
  const siteOrigin = getSiteOriginFromRequest(context.request);
  const brand = resolveOgBrand(context.request, resolvedCourse);
  const brandName = brand === 'thpt' ? 'THPT Quiz' : 'HNUE Quiz';

  const courseName = resolvedCourse?.name || '';
  const courseCode = resolvedCourse?.code || '';
  const courseLabel =
    courseCode && courseName ? `${courseCode} — ${courseName}` : courseName || courseCode;
  const quizCount = Array.isArray(col.items) ? col.items.length : 0;
  const priceVnd = Math.max(0, Math.trunc(Number(col.price_vnd) || 0));
  const priceText = priceVnd > 0 ? `${priceVnd.toLocaleString('vi-VN')}đ` : 'Miễn phí';
  const authorName = col.author?.full_name || '';

  const descParts = [];
  if (courseLabel) descParts.push(courseLabel);
  if (quizCount > 0) descParts.push(`${quizCount} bộ đề`);
  descParts.push(priceText);
  if (authorName) descParts.push(`Biên soạn: ${authorName}`);

  const cleanDesc = col.description ? `${truncateText(col.description, 110)} • ` : '';

  const ogParams = new URLSearchParams({
    type: 'collection',
    brand,
    title: truncateText(col.title, 100),
    course: truncateText(courseLabel, 60),
    count: String(quizCount),
    price: String(priceVnd),
    author: truncateText(authorName, 40),
    official: col.is_official ? '1' : '0',
  });

  return rewriteHtmlMeta(context, {
    title: `${col.title} — Tuyển tập ${brandName}`,
    description:
      `${cleanDesc}${descParts.join(' • ')}` ||
      `Tuyển tập bộ đề ôn thi trên ${brandName}.`,
    url: `${siteOrigin}/collection/${id}`,
    imageUrl: `${siteOrigin}/og?${ogParams.toString()}`,
  });
}
