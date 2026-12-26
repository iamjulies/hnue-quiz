import {
  SITE_ORIGIN,
  fetchR2Json,
  isPreviewBot,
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

  const courseName = note.course?.name || '';
  const courseCode = note.course?.code || '';
  const courseLabel =
    courseCode && courseName ? `${courseCode} — ${courseName}` : courseName || courseCode;
  const summary =
    truncateText(note.summary, 180) ||
    'Tóm tắt lý thuyết trọng tâm, công thức và kiến thức ôn thi trên HNUE Quiz.';
  const authorName = note.author?.full_name || '';

  const descParts = [];
  if (courseLabel) descParts.push(courseLabel);
  if (summary) descParts.push(summary);

  const ogParams = new URLSearchParams({
    type: 'note',
    title: truncateText(note.title, 100),
    course: truncateText(courseLabel, 60),
    summary: truncateText(summary, 140),
    author: truncateText(authorName, 40),
  });

  return rewriteHtmlMeta(context, {
    title: `${note.title} — Tóm tắt Lý thuyết | HNUE Quiz`,
    description: descParts.join(' • '),
    url: `${SITE_ORIGIN}/notes/${id}`,
    imageUrl: `${SITE_ORIGIN}/og?${ogParams.toString()}`,
  });
}
