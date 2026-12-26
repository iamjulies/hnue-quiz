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

  let quiz = null;
  let qCount = 0;

  const bundle = await fetchR2Json(`quizzes/${encodeURIComponent(id)}.json`);
  if (bundle?.quiz) {
    quiz = bundle.quiz;
    qCount = Array.isArray(bundle.questions)
      ? bundle.questions.length
      : Number(quiz.question_count) || 0;
  } else {
    const catalog = await fetchR2Json('catalog/quizzes.json');
    if (Array.isArray(catalog)) {
      quiz = catalog.find((item) => item.id === id) || null;
      qCount = Number(quiz?.question_count) || 0;
    }
  }

  if (!quiz) {
    return context.next();
  }

  const courseName = quiz.course?.name || '';
  const courseCode = quiz.course?.code || '';
  const courseLabel =
    courseCode && courseName ? `${courseCode} — ${courseName}` : courseName || courseCode;
  const shareCode = quiz.share_code || '';
  const timeLimit = Number(quiz.time_limit_minutes) || 0;
  const authorName = quiz.author?.full_name || '';

  const descParts = [];
  if (courseLabel) descParts.push(courseLabel);
  if (qCount > 0) descParts.push(`${qCount} câu`);
  if (timeLimit > 0) descParts.push(`${timeLimit} phút`);
  if (shareCode) descParts.push(`Mã đề: ${shareCode}`);
  if (authorName) descParts.push(`Tác giả: ${authorName}`);

  const ogParams = new URLSearchParams({
    type: 'quiz',
    title: truncateText(quiz.title, 100),
    course: truncateText(courseLabel, 60),
    code: truncateText(shareCode, 16),
    q: String(qCount),
    t: String(timeLimit),
    author: truncateText(authorName, 40),
  });

  return rewriteHtmlMeta(context, {
    title: `${quiz.title} — HNUE Quiz`,
    description: descParts.join(' • ') || 'Luyện tập và thi thử trực tuyến trên HNUE Quiz.',
    url: `${SITE_ORIGIN}/quiz/${id}`,
    imageUrl: `${SITE_ORIGIN}/og?${ogParams.toString()}`,
  });
}
