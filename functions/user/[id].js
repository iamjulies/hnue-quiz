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

  const lbData = await fetchR2Json('catalog/leaderboard-attempts.json');
  const profile = lbData?.profiles?.[id] || null;

  if (!profile) {
    return context.next();
  }

  const fullName = profile.full_name?.trim() || 'Thành viên HNUE Quiz';
  const subParts = [profile.student_class, profile.faculty, profile.school]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  const subLabel = subParts.join(' • ') || 'Thành viên cộng đồng ôn thi HNUE Quiz';

  const ogParams = new URLSearchParams({
    type: 'profile',
    name: truncateText(fullName, 60),
    sub: truncateText(subLabel, 90),
  });

  if (profile.avatar_url && /^https?:\/\//i.test(profile.avatar_url)) {
    ogParams.set('avatar', profile.avatar_url);
  }

  return rewriteHtmlMeta(context, {
    title: `${fullName} — Hồ sơ học tập | HNUE Quiz`,
    description: `${subLabel} • Xem bộ đề đã chia sẻ và thành tích ôn thi trên HNUE Quiz.`,
    url: `${SITE_ORIGIN}/user/${id}`,
    imageUrl: `${SITE_ORIGIN}/og?${ogParams.toString()}`,
  });
}
