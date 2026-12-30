import { getSiteOriginFromRequest } from './_og-helper.js';

export async function onRequest(context) {
  const siteOrigin = getSiteOriginFromRequest(context.request);
  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /login',
    'Disallow: /reset-password',
    'Disallow: /user/profile',
    'Disallow: /dashboard',
    'Disallow: /create',
    'Disallow: /edit/',
    'Disallow: /admin',
    '',
    `Sitemap: ${siteOrigin}/sitemap.xml`,
    '',
  ].join('\n');

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=3600',
    },
  });
}
