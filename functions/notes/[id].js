import {
  appendShareVersionQuery,
  fetchR2Json,
  formatGradeLevelBadge,
  getRequestBustTag,
  getSiteOriginFromRequest,
  isPreviewBot,
  parseVideoNoteMetaForOg,
  resolveOgBrand,
  rewriteHtmlMeta,
  toOgVersionToken,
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

  const bustTag = getRequestBustTag(context.request);
  const catalog = await fetchR2Json('catalog/study_notes.json', bustTag);
  const note = Array.isArray(catalog) ? catalog.find((item) => item.id === id) || null : null;

  if (!note) {
    return context.next();
  }

  const siteOrigin = getSiteOriginFromRequest(context.request);
  const brand = resolveOgBrand(context.request, note.course);
  const brandName = brand === 'thpt' ? 'THPT Quiz' : brand === 'english' ? 'Eng Quiz' : 'HNUE Quiz';

  const videoMeta = parseVideoNoteMetaForOg(note);
  const courseName = note.course?.name || '';
  const courseCode = note.course?.code || '';
  const courseLabel =
    courseCode && courseName ? `${courseCode} — ${courseName}` : courseName || courseCode;
  const gradeLevel = note.grade_level || '';
  const gradeLabel = formatGradeLevelBadge(gradeLevel);
  const defaultSummary = videoMeta.isVideo
    ? videoMeta.channelName
      ? `Video bài giảng ôn tập từ kênh ${videoMeta.channelName} trên ${brandName}.`
      : `Video bài giảng ôn tập trực quan trên ${brandName}.`
    : `Tóm tắt lý thuyết trọng tâm, công thức và kiến thức ôn thi trên ${brandName}.`;
  const summary = truncateText(note.summary, 180) || defaultSummary;
  const authorName = note.author?.full_name || '';

  const descParts = [];
  if (videoMeta.isVideo) descParts.push('Video bài giảng');
  if (videoMeta.isVideo && videoMeta.channelName) {
    descParts.push(`Kênh: ${videoMeta.channelName}`);
  }
  if (courseLabel) descParts.push(courseLabel);
  if (gradeLabel) descParts.push(gradeLabel);
  if (summary) descParts.push(summary);

  const versionToken = toOgVersionToken(note.updated_at || note.created_at);
  const ogParams = new URLSearchParams({
    type: 'note',
    brand,
    title: truncateText(note.title, 100),
    course: truncateText(courseLabel, 60),
    summary: truncateText(summary, 140),
    author: truncateText(authorName, 40),
  });
  if (videoMeta.isVideo) {
    ogParams.set('kind', 'video');
    if (videoMeta.channelName) ogParams.set('channel', truncateText(videoMeta.channelName, 40));
  }
  if (gradeLevel) ogParams.set('grade', String(gradeLevel));
  if (versionToken) ogParams.set('u', versionToken);

  const metaTitle = videoMeta.isVideo
    ? `${note.title} — Video bài giảng${videoMeta.channelName ? ` (${videoMeta.channelName})` : ''} | ${brandName}`
    : `${note.title} — Tóm tắt Lý thuyết | ${brandName}`;

  const canonicalUrl = `${siteOrigin}/notes/${id}`;
  return rewriteHtmlMeta(context, {
    brand,
    title: metaTitle,
    description: descParts.join(' • '),
    url: canonicalUrl,
    ogUrl: appendShareVersionQuery(canonicalUrl, context.request),
    imageUrl: `${siteOrigin}/og?${ogParams.toString()}`,
  });
}
