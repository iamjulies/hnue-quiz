import {
  fetchR2Json,
  getSiteOriginFromRequest,
  isPreviewBot,
  isThptHost,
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

  const siteOrigin = getSiteOriginFromRequest(context.request);
  const url = new URL(context.request.url);
  const brand = isThptHost(url.hostname) ? 'thpt' : 'hnue';
  const brandName = brand === 'thpt' ? 'THPT Quiz' : 'HNUE Quiz';

  const fullName = profile.full_name?.trim() || `Thành viên ${brandName}`;
  const subParts = [profile.student_class, profile.faculty, profile.school]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  const subLabel = subParts.join(' • ') || `Thành viên cộng đồng ôn thi ${brandName}`;

  const ogParams = new URLSearchParams({
    type: 'profile',
    brand,
    name: truncateText(fullName, 60),
    sub: truncateText(subLabel, 90),
  });

  if (profile.avatar_url && /^https?:\/\//i.test(profile.avatar_url)) {
    ogParams.set('avatar', profile.avatar_url);
  }

  return rewriteHtmlMeta(context, {
    title: `${fullName} — Hồ sơ học tập | ${brandName}`,
    description: `${subLabel} • Xem bộ đề đã chia sẻ và thành tích ôn thi trên ${brandName}.`,
    url: `${siteOrigin}/u/${id}`,
    imageUrl: `${siteOrigin}/og?${ogParams.toString()}`,
  });
}
