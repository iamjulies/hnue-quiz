import { DEFAULT_SUPABASE_ANON_KEY, buildSupabaseHeaders } from '../lib/constants.js';
import { jsonResponse, readJsonBodySafe, withCors } from '../lib/http.js';
import { isD1LeaderboardSourceEnabled } from '../lib/r2Catalog.js';
import {
  ALLOWED_SITE_NOTICE_TONES,
  SITE_STATUS_KV_KEY,
  SITE_STATUS_R2_KEY,
  normalizeSiteStatusPayload,
  readSiteStatusFromR2,
  verifySiteStatusAdmin,
} from '../lib/siteStatus.js';

export async function handleSiteNoticeRoute(request, env, ctx, url, supabaseOrigin) {
  // 2. Site-wide Notice & Maintenance Status (GET/POST /site-notice | /site-status)
  if (url.pathname === '/site-notice' || url.pathname === '/site-status') {
    const cache = caches.default;
    const canonicalNoticeKey = new Request(`${url.origin}/site-notice`, { method: 'GET' });
    const canonicalStatusKey = new Request(`${url.origin}/site-status`, { method: 'GET' });

    if (request.method === 'POST') {
      const authCheck = await verifySiteStatusAdmin(request, env, supabaseOrigin);
      if (!authCheck.ok) {
        return jsonResponse(
          {
            error:
              authCheck.status === 403
                ? 'Forbidden: chỉ Admin mới có quyền cập nhật trạng thái bảo trì'
                : 'Unauthorized',
          },
          authCheck.status || 401,
        );
      }
      if (!env.R2_CDN && !env.HNUE_KV) {
        return jsonResponse({ error: 'Missing R2_CDN and HNUE_KV bindings' }, 500);
      }
      const body = await readJsonBodySafe(request);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }

      const current = await readSiteStatusFromR2(env);
      const nextStatus = normalizeSiteStatusPayload({
        ...current,
        ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
        ...(typeof body.message === 'string' ? { message: body.message } : {}),
        ...(typeof body.tone === 'string' && ALLOWED_SITE_NOTICE_TONES.has(body.tone)
          ? { tone: body.tone }
          : {}),
        ...(typeof body.id === 'string' ? { id: body.id } : {}),
        ...(typeof body.maintenance === 'boolean' ? { maintenance: body.maintenance } : {}),
        ...(typeof body.maintenanceMessage === 'string'
          ? { maintenanceMessage: body.maintenanceMessage.trim() }
          : {}),
        ...('estimatedMinutes' in body ? { estimatedMinutes: body.estimatedMinutes } : {}),
        updatedAt: new Date().toISOString(),
      });

      const nextStatusJson = JSON.stringify(nextStatus);
      await Promise.all([
        env.HNUE_KV
          ? env.HNUE_KV.put(SITE_STATUS_KV_KEY, nextStatusJson)
          : Promise.resolve(),
        env.R2_CDN
          ? env.R2_CDN.put(SITE_STATUS_R2_KEY, nextStatusJson, {
              httpMetadata: {
                contentType: 'application/json; charset=utf-8',
                cacheControl: 'no-store',
              },
            })
          : Promise.resolve(),
      ]);

      await Promise.all([
        cache.delete(canonicalNoticeKey),
        cache.delete(canonicalStatusKey),
      ]);

      return jsonResponse({ ok: true, status: nextStatus }, 200, {
        'Cache-Control': 'no-store',
      });
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      const bypassEdgeCache = url.searchParams.has('t') || url.searchParams.get('refresh') === '1';
      const cacheKey = url.pathname === '/site-status' ? canonicalStatusKey : canonicalNoticeKey;
      if (!bypassEdgeCache) {
        const cached = await cache.match(cacheKey);
        if (cached) return withCors(cached, { 'X-Cache': 'HIT' });
      }

      const statusPayload = await readSiteStatusFromR2(env);
      const res = jsonResponse(statusPayload, 200, {
        'Cache-Control': bypassEdgeCache ? 'no-store' : 'public, max-age=0, s-maxage=10',
        'X-Cache': 'MISS',
      });
      if (!bypassEdgeCache && request.method === 'GET') {
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
      }
      return res;
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  return null;
}

export async function handleLiveQuizCountsRoute(request, env, ctx, url) {
  // 2c. Live Active Quiz Counts (GET /live-quiz-counts) & Guest/Session Ping (POST /live-quiz-ping)
  if (url.pathname === '/live-quiz-counts' && (request.method === 'GET' || request.method === 'HEAD')) {
    const cache = caches.default;
    const cacheKey = new Request(`${url.origin}/live-quiz-counts`, { method: 'GET' });
    const cached = await cache.match(cacheKey);
    if (cached) return withCors(cached, { 'X-Cache': 'HIT' });

    let payload = null;
    if (env.HNUE_KV) {
      try {
        const kvData = await env.HNUE_KV.get('live:quiz-counts', 'json');
        if (kvData && typeof kvData === 'object' && kvData.counts) {
          payload = kvData;
        }
      } catch {
        // fallback to RealtimeHub DO
      }
    }
    if (!payload && env.REALTIME_HUB) {
      try {
        const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
        const doRes = await stub.fetch(
          new Request('https://do.internal/live-counts', {
            headers: { 'x-public-origin': url.origin },
          }),
        );
        if (doRes.ok) {
          payload = await doRes.json();
        }
      } catch {
        // fallback to empty counts
      }
    }

    const finalPayload = payload || { counts: {}, totalOnline: 0, inExamCount: 0 };
    const res = jsonResponse(finalPayload, 200, {
      'Cache-Control': 'public, max-age=3, s-maxage=5',
      'X-Cache': 'MISS',
    });
    if (request.method === 'GET') {
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
    }
    return res;
  }
  return null;
}

export async function handleLiveQuizPingRoute(request, env, ctx, url) {
  if (url.pathname === '/live-quiz-ping' && request.method === 'POST') {
    if (!env.REALTIME_HUB) {
      return jsonResponse({ ok: false }, 200);
    }
    const body = await readJsonBodySafe(request);
    const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim().slice(0, 64) : '';
    const quizId = typeof body?.quizId === 'string' && body.quizId.trim() ? body.quizId.trim().slice(0, 80) : null;
    if (!sessionId || sessionId.length < 6) {
      return jsonResponse({ error: 'Invalid sessionId' }, 400);
    }
    try {
      const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
      await stub.fetch(
        new Request('https://do.internal/live-ping', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-public-origin': url.origin,
          },
          body: JSON.stringify({ sessionId, quizId }),
        }),
      );
      ctx.waitUntil(
        caches.default
          .delete(new Request(`${url.origin}/live-quiz-counts`, { method: 'GET' }))
          .catch(() => {}),
      );
    } catch {
      // non-fatal live ping failure
    }
    return jsonResponse({ ok: true }, 200, { 'Cache-Control': 'no-store' });
  }
  return null;
}

export async function handlePaidCollectionCountsRoute(request, env, ctx, url, supabaseOrigin) {
  // 2b. Cached Paid Collection Unlock Counts (/paid-collection-counts, s-maxage=300)
  if (url.pathname === '/paid-collection-counts' && (request.method === 'GET' || request.method === 'HEAD')) {
    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: 'GET' });
    const cached = await cache.match(cacheKey);
    if (cached) return withCors(cached, { 'X-Cache': 'HIT' });

    if (env.DB && (await isD1LeaderboardSourceEnabled(env))) {
      try {
        const { results } = await env.DB.prepare(
          `SELECT c.id AS collection_id, COUNT(cu.user_id) AS owner_count
           FROM quiz_collections c
           LEFT JOIN collection_unlocks cu ON cu.collection_id = c.id
           WHERE c.visibility = 'public' AND c.price_vnd > 0
           GROUP BY c.id`,
        ).all();
        const res = jsonResponse(results ?? [], 200, {
          'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=60',
          'X-Data-Source': 'd1',
        });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
        return res;
      } catch {
        // Fall back to Supabase RPC below if collection_unlocks not yet migrated
      }
    }

    const supaKey =
      env.SUPABASE_ANON_KEY || request.headers.get('apikey') || DEFAULT_SUPABASE_ANON_KEY;
    const rpcHeaders = buildSupabaseHeaders(supaKey);
    try {
      const rpcRes = await fetch(
        `${supabaseOrigin}/rest/v1/rpc/get_paid_collection_unlock_counts`,
        {
          method: 'POST',
          headers: { ...rpcHeaders, 'Content-Type': 'application/json' },
          body: '{}',
        },
      );
      if (!rpcRes.ok) {
        return jsonResponse({ error: `Upstream RPC ${rpcRes.status}` }, 502);
      }
      const rows = await rpcRes.json();
      const res = jsonResponse(Array.isArray(rows) ? rows : [], 200, {
        'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=60',
      });
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
      return res;
    } catch (err) {
      return jsonResponse({ error: String(err) }, 502);
    }
  }
  return null;
}

export async function handleQuizLeaderboardRoute(request, env, ctx, url, supabaseOrigin) {
  // 2c. Cached Per-Quiz Leaderboard (/quiz-leaderboard?quiz_id=..., s-maxage=30)
  if (url.pathname === '/quiz-leaderboard' && (request.method === 'GET' || request.method === 'HEAD')) {
    const quizId = (url.searchParams.get('quiz_id') || '').trim();
    if (!quizId || !/^[0-9a-f-]{8,}$/i.test(quizId)) {
      return jsonResponse({ error: 'Invalid or missing quiz_id' }, 400);
    }
    const bypassCache =
      url.searchParams.get('fresh') === '1' || request.headers.get('x-d1-bypass') === '1';
    const canonicalUrl = `${url.origin}/quiz-leaderboard?quiz_id=${encodeURIComponent(quizId)}`;
    const cache = caches.default;
    const cacheKey = new Request(canonicalUrl, { method: 'GET' });
    if (!bypassCache) {
      const cached = await cache.match(cacheKey);
      if (cached) {
        return request.method === 'HEAD'
          ? new Response(null, { status: 200, headers: withCors(cached, { 'X-Cache': 'HIT' }).headers })
          : withCors(cached, { 'X-Cache': 'HIT' });
      }
    }

    if (env.DB && (await isD1LeaderboardSourceEnabled(env))) {
      try {
        const { results } = await env.DB.prepare(
          `SELECT a.id, a.quiz_id, a.user_id, a.mode, a.score, a.correct_count,
                  a.total_questions, a.duration_seconds, a.completed_at,
                  COALESCE(pr.full_name, pp.full_name, '') AS p_full_name,
                  COALESCE(pr.student_class, pp.student_class, '') AS p_student_class,
                  COALESCE(pr.avatar_url, pp.avatar_url, '') AS p_avatar_url,
                  pr.equipped_badge_id AS p_equipped_badge_id
           FROM attempts a
           INNER JOIN quizzes q ON q.id = a.quiz_id
           LEFT JOIN profiles pr ON pr.id = a.user_id
           LEFT JOIN profiles_public pp ON pp.id = a.user_id
           WHERE a.quiz_id = ?
             AND q.visibility = 'public'
             AND a.mode IN ('exam', 'study')
             AND a.score >= 4
           ORDER BY a.score DESC, a.duration_seconds ASC, a.completed_at DESC
           LIMIT 45`,
        )
          .bind(quizId)
          .all();

        const mapped = (results ?? []).map((r) => ({
          id: r.id,
          quiz_id: r.quiz_id,
          user_id: r.user_id,
          mode: r.mode,
          score: Number(r.score ?? 0),
          correct_count: Number(r.correct_count ?? 0),
          total_questions: Number(r.total_questions ?? 0),
          duration_seconds: Number(r.duration_seconds ?? 0),
          completed_at: r.completed_at,
          profile: {
            id: r.user_id,
            full_name: r.p_full_name || '',
            student_class: r.p_student_class || '',
            avatar_url: r.p_avatar_url || '',
            equipped_badge_id: r.p_equipped_badge_id ?? null,
          },
        }));

        const res = jsonResponse(mapped, 200, {
          'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=30',
          'X-Data-Source': 'd1',
          'X-Cache': 'MISS',
        });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
        return request.method === 'HEAD'
          ? new Response(null, { status: 200, headers: res.headers })
          : res;
      } catch {
        // Fall back to Supabase below if D1 user tables are not yet ready
      }
    }

    const supaKey =
      env.SUPABASE_ANON_KEY || request.headers.get('apikey') || DEFAULT_SUPABASE_ANON_KEY;
    const supaHeaders = buildSupabaseHeaders(supaKey);
    try {
      const selectCols = encodeURIComponent(
        'id,quiz_id,user_id,mode,score,correct_count,total_questions,duration_seconds,completed_at,profile:profiles(id,full_name,student_class,avatar_url,equipped_badge_id)',
      );
      const supaUrl =
        `${supabaseOrigin}/rest/v1/attempts?select=${selectCols}` +
        `&quiz_id=eq.${encodeURIComponent(quizId)}` +
        `&mode=in.(exam,study)&score=gte.4` +
        `&order=score.desc,duration_seconds.asc,completed_at.desc&limit=45`;
      const upRes = await fetch(supaUrl, { headers: supaHeaders });
      if (!upRes.ok) {
        return jsonResponse({ error: `Supabase error ${upRes.status}` }, upRes.status);
      }
      const data = await upRes.json();
      const res = jsonResponse(Array.isArray(data) ? data : [], 200, {
        'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=30',
        'X-Data-Source': 'supabase',
        'X-Cache': 'MISS',
      });
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
      return request.method === 'HEAD'
        ? new Response(null, { status: 200, headers: res.headers })
        : res;
    } catch (err) {
      return jsonResponse({ error: String(err) }, 502);
    }
  }
  return null;
}

export async function handleYoutubeOembedRoute(request, ctx, url) {
  if (url.pathname !== '/youtube-oembed' || request.method !== 'GET') return null;
  const videoId = (url.searchParams.get('id') || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return jsonResponse({ error: 'Invalid YouTube video ID' }, 400);
  }

  const canonicalUrl = `${url.origin}/youtube-oembed?id=${encodeURIComponent(videoId)}`;
  const cache = caches.default;
  const cacheKey = new Request(canonicalUrl, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) {
    return withCors(cached, { 'X-Cache': 'HIT' });
  }

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
    const upRes = await fetch(oembedUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!upRes.ok) {
      return jsonResponse({ error: `YouTube oEmbed returned ${upRes.status}` }, upRes.status === 404 ? 404 : 502);
    }
    const raw = await upRes.json();
    const payload = {
      ok: true,
      title: typeof raw?.title === 'string' ? raw.title : '',
      author_name: typeof raw?.author_name === 'string' ? raw.author_name : '',
      thumbnail_url: typeof raw?.thumbnail_url === 'string' ? raw.thumbnail_url : '',
    };
    const res = jsonResponse(payload, 200, {
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600',
      'X-Cache': 'MISS',
    });
    ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
}
