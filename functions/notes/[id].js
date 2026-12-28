import {
  fetchR2Json,
  formatGradeLevelBadge,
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

  const catalog = await fetchR2Json('catalog/study_notes.json');
  const note = Array.isArray(catalog) ? catalog.find((item) => item.id === id) || null : null;

  if (!note) {
    return context.next();
  }

  const siteOrigin = getSiteOriginFromRequest(context.request);
  const brand = resolveOgBrand(context.request, note.course);
  const brandName = brand === 'thpt' ? 'THPT Quiz' : 'HNUE Quiz';

  const courseName = note.course?.name || '';
  const courseCode = note.course?.code || '';
  const courseLabel =
    courseCode && courseName ? `${courseCode} — ${courseName}` : courseName || courseCode;
  const gradeLevel = note.grade_level || '';
  const gradeLabel = formatGradeLevelBadge(gradeLevel);
  const summary =
    truncateText(note.summary, 180) ||
    `Tóm tắt lý thuyết trọng tâm, công thức và kiến thức ôn thi trên ${brandName}.`;
  const authorName = note.author?.full_name || '';

  const descParts = [];
  if (courseLabel) descParts.push(courseLabel);
  if (gradeLabel) descParts.push(gradeLabel);
  if (summary) descParts.push(summary);

  const ogParams = new URLSearchParams({
    type: 'note',
    brand,
    title: truncateText(note.title, 100),
    course: truncateText(courseLabel, 60),
    summary: truncateText(summary, 140),
    author: truncateText(authorName, 40),
  });
  if (gradeLevel) ogParams.set('grade', String(gradeLevel));

  return rewriteHtmlMeta(context, {
    title: `${note.title} — Tóm tắt Lý thuyết | ${brandName}`,
    description: descParts.join(' • '),
    url: `${siteOrigin}/notes/${id}`,
    imageUrl: `${siteOrigin}/og?${ogParams.toString()}`,
  });
}
