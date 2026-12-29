import { verifySupabaseJwt } from '../lib/auth.js';
import { CORS_HEADERS, DEFAULT_SUPABASE_ORIGIN } from '../lib/constants.js';
import { jsonResponse } from '../lib/http.js';
import { handleOgCachePut } from '../lib/ogCache.js';
import {
  handleArenaPublicRoute,
  handleArenaStateRoute,
  handleArenaWsRoute,
  handleRealtimeWsRoute,
} from './arenaRoutes.js';
import { handlePublicMediaSignedView } from './cfMedia.js';
import { handleCfContent } from './cfContent.js';
import { handleCfUserApi } from './cfUserApi.js';
import { handlePublicRestRoute } from './publicPostgrest.js';
import {
  handleLiveQuizCountsRoute,
  handleLiveQuizPingRoute,
  handlePaidCollectionCountsRoute,
  handleQuizLeaderboardRoute,
  handleSiteNoticeRoute,
  handleYoutubeOembedRoute,
} from './siteAndLive.js';
import { handleD1SyncRoute, handleDailyContentRefreshRoute, handleR2RebuildRoute } from './syncAndRebuild.js';
import { handleTtsRequest } from './tts.js';
import { handleAdminVectorizeSyncRoute, handleSemanticSearch } from './vectorize.js';

export async function handleFetch(request, env, ctx) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');

  // 1. Edge Neural TTS (POST JSON { text, voice, rate } or GET ?text=...&voice=...&rate=...)
  if (url.pathname === '/tts') {
    return await handleTtsRequest(request, env, ctx);
  }

  // 1b. Persistent R2 Cache Writer for Dynamic OG PNGs
  if (url.pathname === '/og-cache/put') {
    return await handleOgCachePut(request, env, url);
  }

  // 2. Site-wide Notice, Maintenance, Live Counts, Paid Collection Counts & Per-Quiz Leaderboard
  const siteNoticeRes = await handleSiteNoticeRoute(request, env, ctx, url, supabaseOrigin);
  if (siteNoticeRes) return siteNoticeRes;

  const liveCountsRes = await handleLiveQuizCountsRoute(request, env, ctx, url);
  if (liveCountsRes) return liveCountsRes;

  const livePingRes = await handleLiveQuizPingRoute(request, env, ctx, url);
  if (livePingRes) return livePingRes;

  const paidCountsRes = await handlePaidCollectionCountsRoute(request, env, ctx, url, supabaseOrigin);
  if (paidCountsRes) return paidCountsRes;

  const quizLbRes = await handleQuizLeaderboardRoute(request, env, ctx, url, supabaseOrigin);
  if (quizLbRes) return quizLbRes;

  const ytOembedRes = await handleYoutubeOembedRoute(request, ctx, url);
  if (ytOembedRes) return ytOembedRes;

  // 3. D1 + R2 Incremental Sync & Rebuild Endpoints
  const d1SyncRes = await handleD1SyncRoute(request, env, url, supabaseOrigin);
  if (d1SyncRes) return d1SyncRes;

  const r2RebuildRes = await handleR2RebuildRoute(request, env, url);
  if (r2RebuildRes) return r2RebuildRes;

  const dailyRes = await handleDailyContentRefreshRoute(request, env, url);
  if (dailyRes) return dailyRes;

  // 3c-2. Public Signed R2 Media View (/media/view?key=...&exp=...&sig=...)
  if (url.pathname === '/media/view') {
    return await handlePublicMediaSignedView(request, env, url);
  }

  // 3c-3. WebSocket Realtime Hub (/api/cf/ws?token=<jwt>)
  const realtimeWsRes = await handleRealtimeWsRoute(request, env, url);
  if (realtimeWsRes) return realtimeWsRes;

  // 3c-4. Public Semantic Search (/api/cf/semantic-search, edge-cached 120s)
  if (url.pathname === '/api/cf/semantic-search' && request.method === 'GET') {
    return await handleSemanticSearch(request, env, ctx, url);
  }

  // 3c-5. Admin Vectorize Batch Sync (supports x-sync-secret OR Admin JWT)
  const vectorSyncRes = await handleAdminVectorizeSyncRoute(request, env, url);
  if (vectorSyncRes) return vectorSyncRes;

  // 3c-5b & 3c-6. Arena Live Rooms Directory, WebSocket & State
  const arenaPublicRes = await handleArenaPublicRoute(request, env, url);
  if (arenaPublicRes) return arenaPublicRes;

  const arenaWsRes = await handleArenaWsRoute(request, env, url);
  if (arenaWsRes) return arenaWsRes;

  const arenaStateRes = await handleArenaStateRoute(request, env, url);
  if (arenaStateRes) return arenaStateRes;

  // 3c-7. Public fresh Paid Donations read from D1 (GET /api/cf/content?entity=donations_paid)
  if (
    url.pathname === '/api/cf/content' &&
    request.method === 'GET' &&
    url.searchParams.get('entity') === 'donations_paid'
  ) {
    try {
      return await handleCfContent(request, env, ctx, url, null, null, 'GET');
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // 3d. Authenticated User D1 API (/api/cf/*)
  if (url.pathname.startsWith('/api/cf/')) {
    const authUser = await verifySupabaseJwt(request, env);
    if (!authUser) {
      return jsonResponse({ error: 'Unauthorized: invalid or missing Supabase JWT' }, 401);
    }
    try {
      return await handleCfUserApi(request, env, ctx, url, authUser);
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  // 4. Public PostgREST Read Cache + D1 Read-Replica (/rest/v1/<table>)
  const restRes = await handlePublicRestRoute(request, env, ctx, url, supabaseOrigin);
  if (restRes) return restRes;

  return jsonResponse({ error: 'Not found' }, 404);
}
