import {
  appendShareVersionQuery,
  fetchR2Json,
  fetchWorkerProfilePublic,
  getRequestBustTag,
  getSiteOriginFromRequest,
  isPreviewBot,
  isEnglishHost,
  isThptHost,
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
  const [lbData, livePublicProfile] = await Promise.all([
    fetchR2Json('catalog/leaderboard-attempts.json', bustTag),
    fetchWorkerProfilePublic(id, bustTag),
  ]);
  const lbProfile = lbData?.profiles?.[id] || null;
  const profile =
    lbProfile || livePublicProfile
      ? { ...(lbProfile || {}), ...(livePublicProfile || {}) }
      : null;

  if (!profile) {
    return context.next();
  }

  const siteOrigin = getSiteOriginFromRequest(context.request);
  const url = new URL(context.request.url);
  const brand = isThptHost(url.hostname) ? 'thpt' : isEnglishHost(url.hostname) ? 'english' : 'hnue';
  const brandName = brand === 'thpt' ? 'THPT Quiz' : brand === 'english' ? 'Eng Quiz' : 'HNUE Quiz';

  const fullName = profile.full_name?.trim() || `Thành viên ${brandName}`;
  const subParts = [profile.student_class, profile.faculty, profile.school]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  const subLabel = subParts.join(' • ') || `Thành viên cộng đồng ôn thi ${brandName}`;

  const versionToken = toOgVersionToken(profile.updated_at);
  const ogParams = new URLSearchParams({
    type: 'profile',
    brand,
    name: truncateText(fullName, 60),
    sub: truncateText(subLabel, 90),
  });

  if (profile.avatar_url && /^https?:\/\//i.test(profile.avatar_url)) {
    ogParams.set('avatar', profile.avatar_url);
  }
  if (versionToken) ogParams.set('u', versionToken);

  const canonicalUrl = `${siteOrigin}/user/${id}`;
  return rewriteHtmlMeta(context, {
    brand,
    title: `${fullName} — Hồ sơ học tập | ${brandName}`,
    description: `${subLabel} • Xem bộ đề đã chia sẻ và thành tích ôn thi trên ${brandName}.`,
    url: canonicalUrl,
    ogUrl: appendShareVersionQuery(canonicalUrl, context.request),
    imageUrl: `${siteOrigin}/og?${ogParams.toString()}`,
  });
}
