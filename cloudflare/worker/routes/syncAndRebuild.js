import { isAdminUser, verifySupabaseJwt } from '../lib/auth.js';
import { D1_TABLES, DEFAULT_SUPABASE_ANON_KEY } from '../lib/constants.js';
import { jsonResponse, purgeEdgeCacheForTable } from '../lib/http.js';
import {
  ensureDailyContent,
  rebuildR2CollectionsCatalog,
  rebuildR2CoursesCatalog,
  rebuildR2LeaderboardAttempts,
  rebuildR2QuizzesCatalog,
  rebuildR2StudyNotesCatalog,
  runR2QuizBundlesSync,
  syncR2AfterMutation,
  syncSingleNoteR2,
  upsertRowToD1,
} from '../lib/r2Catalog.js';

export async function handleD1SyncRoute(request, env, url, supabaseOrigin) {
  // 3. D1 + R2 Incremental Sync endpoint (POST /d1/sync)
  if (url.pathname === '/d1/sync' && request.method === 'POST') {
    const secretHeader = request.headers.get('x-sync-secret');
    const authHeader = request.headers.get('authorization');
    let authorized = Boolean(env.SYNC_SECRET && secretHeader === env.SYNC_SECRET);

    if (!authorized && authHeader?.startsWith('Bearer ')) {
      const userRes = await fetch(`${supabaseOrigin}/auth/v1/user`, {
        headers: {
          apikey: env.SUPABASE_ANON_KEY || request.headers.get('apikey') || DEFAULT_SUPABASE_ANON_KEY,
          Authorization: authHeader,
        },
      });
      if (userRes.ok) authorized = true;
    }

    if (!authorized) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    try {
      const body = await request.json();
      const table = body?.table;
      const id = body?.id;
      if (!table || !id || !D1_TABLES.has(table)) {
        return jsonResponse({ error: 'Invalid table or id' }, 400);
      }
      const result = await upsertRowToD1(env, table, id, supabaseOrigin);
      await syncR2AfterMutation(env, table, id);
      const purged = await purgeEdgeCacheForTable(table);
      return jsonResponse({ ok: true, purged, r2: Boolean(env.R2_CDN), ...result });
    } catch (err) {
      return jsonResponse({ error: String(err) }, 500);
    }
  }
  return null;
}

export async function handleR2RebuildRoute(request, env, url) {
  // 3b. Full R2 CDN Rebuild endpoint from D1 (POST /r2/rebuild)
  if (url.pathname === '/r2/rebuild' && request.method === 'POST') {
    const secretHeader = request.headers.get('x-sync-secret');
    let authorized = Boolean(
      (env.SYNC_SECRET && secretHeader === env.SYNC_SECRET) ||
        (env.ADMIN_SYNC_SECRET && secretHeader === env.ADMIN_SYNC_SECRET) ||
        (env.SUPABASE_SERVICE_ROLE_KEY && secretHeader === env.SUPABASE_SERVICE_ROLE_KEY),
    );
    if (!authorized) {
      const authUser = await verifySupabaseJwt(request, env).catch(() => null);
      if (authUser && isAdminUser(authUser)) {
        authorized = true;
      }
    }
    if (!authorized) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    if (!env.DB || !env.R2_CDN) {
      return jsonResponse({ error: 'Missing DB or R2_CDN binding' }, 500);
    }

    try {
      const scope = (url.searchParams.get('scope') || 'catalog').toLowerCase();
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
      const courseId = (url.searchParams.get('courseId') || '').trim();
      const shareCode = (url.searchParams.get('shareCode') || '').trim();

      if (scope === 'quizzes') {
        const result = await runR2QuizBundlesSync(env, {
          offset,
          limit,
          courseId,
          shareCode,
        });
        return jsonResponse(result);
      }

      if (scope === 'notes') {
        const { results: nIds } = await env.DB.prepare(
          'SELECT id FROM study_notes ORDER BY created_at DESC LIMIT ? OFFSET ?',
        )
          .bind(limit, offset)
          .all();
        for (const row of nIds ?? []) {
          await syncSingleNoteR2(env, row.id);
        }
        const processed = (nIds ?? []).length;
        return jsonResponse({
          ok: true,
          scope: 'notes',
          offset,
          limit,
          processed,
          nextOffset: processed === limit ? offset + limit : null,
        });
      }

      const forceFull =
        url.searchParams.get('full') === '1' || url.searchParams.get('full') === 'true';

      const [coursesCount, quizzesResult, notesCount, collectionsCount, lbResult] = await Promise.all([
        rebuildR2CoursesCatalog(env),
        rebuildR2QuizzesCatalog(env),
        rebuildR2StudyNotesCatalog(env),
        rebuildR2CollectionsCatalog(env),
        rebuildR2LeaderboardAttempts(env, { full: forceFull }),
      ]);

      return jsonResponse({
        ok: true,
        scope: 'catalog',
        coursesCount,
        quizzesCount: quizzesResult.count,
        statsSynced: quizzesResult.statsSynced,
        quizzesWithAttempts: quizzesResult.quizzesWithAttempts,
        quizzesWithRatings: quizzesResult.quizzesWithRatings,
        notesCount,
        collectionsCount,
        leaderboardAttemptsCount: lbResult.count,
        leaderboardProfilesCount: lbResult.profilesCount,
        leaderboardSyncMode: lbResult.mode,
        leaderboardFetchedCount: lbResult.fetchedCount,
      });
    } catch (err) {
      return jsonResponse({ error: String(err) }, 500);
    }
  }
  return null;
}

export async function handleDailyContentRefreshRoute(request, env, url) {
  // 3c. Manual Daily Content Refresh endpoint (POST /daily-content/refresh)
  if (url.pathname === '/daily-content/refresh' && request.method === 'POST') {
    const secretHeader = request.headers.get('x-sync-secret');
    const expectedSecret =
      env.ADMIN_SYNC_SECRET || env.SYNC_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
    if (expectedSecret && secretHeader !== expectedSecret) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    if (!env.R2_CDN) {
      return jsonResponse({ error: 'Missing R2_CDN binding' }, 500);
    }
    const result = await ensureDailyContent(env, { force: true });
    return jsonResponse(result, result.ok ? 200 : 500);
  }
  return null;
}
