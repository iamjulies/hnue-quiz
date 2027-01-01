import { captureWeeklyLeaderboardSnapshot, computeAdminMetricsSummaryFromD1 } from '../cron/metricsAndSnapshots.js';
import { hasPremiumAiAccess, isAdminUser } from '../lib/auth.js';
import {
  normalizeCompactAttemptAnswers,
  parseAttemptAnswersJson,
  parseUserRowFields,
  resolveWorkerCourseStudyTrack,
} from '../lib/d1Helpers.js';
import { jsonResponse, purgeEdgeCacheForTable, readJsonBodySafe } from '../lib/http.js';
import { pushRealtimeEvent } from '../lib/notifications.js';
import {
  appendAttemptToR2Leaderboard,
  getPaidLockedQuizIdsFromD1,
  rebuildR2CollectionsCatalog,
  rebuildR2CoursesCatalog,
  rebuildR2LeaderboardAttempts,
  rebuildR2QuizzesCatalog,
  rebuildR2StudyNotesCatalog,
  runR2QuizBundlesSync,
  syncSingleNoteR2,
} from '../lib/r2Catalog.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';
import { handleCfGenerateQuiz } from './cfAiQuiz.js';
import { handleCfAiGenerate } from './cfAiGenerate.js';
import { handleCfAiImage } from './cfAiImage.js';
import { handleCfContent } from './cfContent.js';
import { handleCfFollows } from './cfFollows.js';
import { handleCfMedia } from './cfMedia.js';
import { handleCfOrders } from './cfOrders.js';
import { handleCfReports } from './cfReports.js';
import { handleCfFriendStats, handleCfMessages } from './cfSocial.js';
import { handleListeningTtsRequest } from './tts.js';
import { handleAdminVectorizeSync, handleSemanticRecommend } from './vectorize.js';

export async function handleCfUserApi(request, env, ctx, url, authUser) {
  if (!env.DB) {
    return jsonResponse({ error: 'D1 database binding missing' }, 500);
  }

  const subPath = url.pathname.replace(/^\/api\/cf/, '').replace(/\/+$/, '') || '/';
  const userId = authUser.userId;
  const method = request.method.toUpperCase();

  // --- 0. /api/cf/admin/active-drafts (Admin-only D1 active drafts summary) ---
  if (subPath === '/admin/active-drafts') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    const thirtyMinAgoIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const [{ results }, countRow] = await Promise.all([
      env.DB.prepare(
        'SELECT user_id, updated_at FROM quiz_drafts WHERE updated_at >= ? ORDER BY updated_at DESC LIMIT 500',
      )
        .bind(thirtyMinAgoIso)
        .all(),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM quiz_drafts WHERE updated_at >= ?')
        .bind(thirtyMinAgoIso)
        .first(),
    ]);
    return jsonResponse({
      count: Number(countRow?.cnt ?? (results ?? []).length),
      drafts: results ?? [],
    });
  }

  // --- 0b. /api/cf/admin/metrics-summary (Admin-only R2 pre-built cache or fresh D1 summary) ---
  if (subPath === '/admin/metrics-summary') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    const fresh = url.searchParams.get('fresh') === '1';
    if (!fresh && env.R2_CDN) {
      try {
        const cachedObj = await env.R2_CDN.get('catalog/admin-metrics-summary.json');
        if (cachedObj) {
          const cachedData = await cachedObj.json();
          if (cachedData && Array.isArray(cachedData.profiles)) {
            return jsonResponse({ ...cachedData, source: 'r2-cache' });
          }
        }
      } catch {
        // Fallback to live D1 computation
      }
    }
    const summary = await computeAdminMetricsSummaryFromD1(env);
    if (env.R2_CDN && ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(
        env.R2_CDN.put('catalog/admin-metrics-summary.json', JSON.stringify(summary), {
          httpMetadata: {
            contentType: 'application/json; charset=utf-8',
            cacheControl: 'public, max-age=60, s-maxage=300',
          },
        }).catch(() => {}),
      );
    }
    return jsonResponse({ ...summary, source: 'd1-live' });
  }

  // --- 0c. /api/cf/admin/vectorize-sync (Admin / x-sync-secret batch indexer) ---
  if (subPath === '/admin/vectorize-sync') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    return await handleAdminVectorizeSync(request, env);
  }

  // --- 0d. /api/cf/admin/weekly-snapshot (Admin-only manual capture/rebuild) ---
  if (subPath === '/admin/weekly-snapshot') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    const body = await readJsonBodySafe(request);
    const targetWeekOffset = Number.isFinite(Number(body?.targetWeekOffset))
      ? Math.trunc(Number(body.targetWeekOffset))
      : -1;
    const sendNotifications = body?.sendNotifications !== false;
    const result = await captureWeeklyLeaderboardSnapshot(
      env,
      { targetWeekOffset, sendNotifications },
      ctx,
    );
    return jsonResponse({ ok: true, ...result });
  }

  // --- 0e. /api/cf/admin/r2-sync (Admin-only R2 quizzes/catalog resync from D1) ---
  if (subPath === '/admin/r2-sync') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    if (!env.DB || !env.R2_CDN) {
      return jsonResponse({ error: 'Missing DB or R2_CDN binding' }, 500);
    }
    const body = await readJsonBodySafe(request);
    const scope = String(body?.scope || url.searchParams.get('scope') || 'quizzes').toLowerCase();
    const offset = Number(body?.offset ?? url.searchParams.get('offset') ?? 0) || 0;
    const limit = Number(body?.limit ?? url.searchParams.get('limit') ?? 50) || 50;
    const courseId = String(body?.courseId ?? url.searchParams.get('courseId') ?? '').trim();
    const shareCode = String(body?.shareCode ?? url.searchParams.get('shareCode') ?? '').trim();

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
      const safeOffset = Math.max(0, Math.trunc(offset));
      const safeLimit = Math.min(200, Math.max(1, Math.trunc(limit)));
      const { results: nIds } = await env.DB.prepare(
        'SELECT id FROM study_notes ORDER BY created_at DESC LIMIT ? OFFSET ?',
      )
        .bind(safeLimit, safeOffset)
        .all();
      const ids = (nIds ?? []).map((r) => r.id).filter(Boolean);
      for (let i = 0; i < ids.length; i += 10) {
        await Promise.all(ids.slice(i, i + 10).map((nid) => syncSingleNoteR2(env, nid)));
      }
      const processed = ids.length;
      return jsonResponse({
        ok: true,
        scope: 'notes',
        offset: safeOffset,
        limit: safeLimit,
        processed,
        hasMore: processed === safeLimit,
        nextOffset: processed === safeLimit ? safeOffset + safeLimit : null,
      });
    }

    const forceFull = Boolean(body?.full) || url.searchParams.get('full') === '1';
    const [coursesCount, quizzesResult, notesCount, collectionsCount, lbResult] = await Promise.all([
      rebuildR2CoursesCatalog(env),
      rebuildR2QuizzesCatalog(env),
      rebuildR2StudyNotesCatalog(env),
      rebuildR2CollectionsCatalog(env),
      rebuildR2LeaderboardAttempts(env, { full: forceFull }),
    ]);
    await purgeEdgeCacheForTable('quizzes');
    return jsonResponse({
      ok: true,
      scope: 'catalog',
      coursesCount,
      quizzesCount: quizzesResult.count,
      notesCount,
      collectionsCount,
      leaderboardAttemptsCount: lbResult.count,
    });
  }

  // --- 0f. /api/cf/arena/create (Authenticated user creates live Arena room from public non-paid quiz) ---
  if (subPath === '/arena/create') {
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    if (!env.QUIZ_ROOM) {
      return jsonResponse({ error: 'QUIZ_ROOM Durable Object binding missing' }, 500);
    }

    const rl = await checkKvRateLimit(env, {
      scope: 'arena_create',
      key: userId,
      limit: 10,
      windowSeconds: 600,
      message: 'Bạn đã tạo quá nhiều phòng Đấu Trường trong 10 phút. Vui lòng thử lại sau.',
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl);
    }

    const body = await readJsonBodySafe(request);
    const quizId = typeof body?.quizId === 'string' ? body.quizId.trim() : '';
    if (!quizId) {
      return jsonResponse({ error: 'Thiếu quizId' }, 400);
    }

    const mode = body?.mode === 'race' ? 'race' : 'kahoot';
    const visibility = body?.visibility === 'public' ? 'public' : 'private';
    const timePerQuestionSec = Math.min(
      180,
      Math.max(5, Math.trunc(Number(body?.timePerQuestionSec) || 20)),
    );
    const guestAllowed = body?.guestAllowed !== false;
    const allowLateJoin = body?.allowLateJoin !== false;
    const enablePowerUps = body?.enablePowerUps !== false;
    const rawQuestionLimit = Math.trunc(Number(body?.questionLimit ?? body?.maxQuestions ?? 0) || 0);

    const quizRow = await env.DB.prepare(
      `SELECT q.id, q.title, q.visibility, q.is_archived, q.time_limit_minutes, q.course_id,
              c.code AS course_code, c.name AS course_name, c.school AS course_school
       FROM quizzes q
       LEFT JOIN courses c ON c.id = q.course_id
       WHERE q.id = ?`,
    )
      .bind(quizId)
      .first();

    if (!quizRow || quizRow.visibility !== 'public' || Boolean(quizRow.is_archived)) {
      return jsonResponse({ error: 'Chỉ hỗ trợ mở Đấu Trường cho bộ đề công khai đang hoạt động.' }, 400);
    }

    const lockedIds = await getPaidLockedQuizIdsFromD1(env);
    if (lockedIds.has(quizId)) {
      return jsonResponse(
        { error: 'Bộ đề thuộc Tuyển tập trả phí, chưa hỗ trợ mở Đấu Trường Live.' },
        403,
      );
    }

    const { results: qRows } = await env.DB.prepare(
      `SELECT id, question_type, passage, content, options, option_images, correct_index, correct_indices,
              tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index
       FROM questions
       WHERE quiz_id = ?
       ORDER BY order_index ASC`,
    )
      .bind(quizId)
      .all();

    const rawQuestions = (Array.isArray(qRows) ? qRows : []).filter(
      (q) => String(q?.question_type || 'mcq') !== 'writing',
    );
    if (rawQuestions.length < 3) {
      return jsonResponse(
        { error: `Bộ đề cần có ít nhất 3 câu hỏi trắc nghiệm/điền đáp án để mở Đấu Trường (hiện có ${rawQuestions.length} câu).` },
        400,
      );
    }
    const questionLimit =
      rawQuestionLimit >= 3 ? Math.min(rawQuestionLimit, rawQuestions.length) : 0;

    const parsedQuestions = rawQuestions.map((q, idx) => {
      const parseJson = (val, fallback) => {
        if (typeof val !== 'string') return val ?? fallback;
        try {
          return JSON.parse(val);
        } catch {
          return fallback;
        }
      };
      return {
        index: idx,
        id: String(q.id),
        question_type: String(q.question_type || 'mcq'),
        passage: String(q.passage || ''),
        content: String(q.content || ''),
        options: Array.isArray(parseJson(q.options, [])) ? parseJson(q.options, []) : [],
        option_images: Array.isArray(parseJson(q.option_images, null))
          ? parseJson(q.option_images, null)
          : null,
        correct_index: Number(q.correct_index ?? 0),
        correct_indices: parseJson(q.correct_indices, null),
        tf_answers: parseJson(q.tf_answers, null),
        short_answers: parseJson(q.short_answers, null),
        match_items: parseJson(q.match_items, null),
        explanation: String(q.explanation || ''),
        difficulty: String(q.difficulty || 'medium'),
        image_url: q.image_url ? String(q.image_url) : null,
      };
    });

    const hostProf = await env.DB.prepare(
      'SELECT full_name, avatar_url FROM profiles WHERE id = ?',
    )
      .bind(userId)
      .first()
      .catch(() => null);

    const fallbackName = authUser.email ? authUser.email.split('@')[0] : 'Chủ phòng';
    const hostName = String(hostProf?.full_name || '').trim() || fallbackName;
    const hostAvatar = hostProf?.avatar_url ? String(hostProf.avatar_url) : null;
    const defaultRaceMin = Math.max(1, Math.min(180, Number(quizRow.time_limit_minutes) || 15));
    const raceMinutes = Math.min(
      180,
      Math.max(1, Math.trunc(Number(body?.raceMinutes) || defaultRaceMin)),
    );

    const arenaStudyTrack = resolveWorkerCourseStudyTrack({
      code: quizRow.course_code,
      school: quizRow.course_school,
    });

    const roomPayloadBase = {
      mode,
      visibility,
      studyTrack: arenaStudyTrack,
      quizId: String(quizRow.id),
      quizTitle: String(
        quizRow.title ||
          (arenaStudyTrack === 'thpt'
            ? 'Đấu Trường THPT Quiz'
            : arenaStudyTrack === 'english'
              ? 'Đấu Trường Eng Quiz'
              : 'Đấu Trường HNUE Quiz'),
      ),
      courseCode: quizRow.course_code ? String(quizRow.course_code) : '',
      courseName: quizRow.course_name ? String(quizRow.course_name) : '',
      hostId: userId,
      hostName,
      hostAvatar,
      guestAllowed,
      allowLateJoin,
      enablePowerUps,
      timePerQuestionSec,
      raceMinutes,
      questionLimit,
      questions: parsedQuestions,
    };

    const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let createdCode = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const rand = new Uint8Array(6);
      crypto.getRandomValues(rand);
      let code = '';
      for (let i = 0; i < 6; i += 1) {
        code += ALPHABET[rand[i] % ALPHABET.length];
      }
      const stub = env.QUIZ_ROOM.get(env.QUIZ_ROOM.idFromName(code));
      const initRes = await stub.fetch(
        new Request('https://do.internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...roomPayloadBase, roomCode: code }),
        }),
      );
      if (initRes.ok) {
        createdCode = code;
        break;
      }
    }

    if (!createdCode) {
      return jsonResponse({ error: 'Không thể khởi tạo mã phòng lúc này, vui lòng thử lại.' }, 500);
    }

    return jsonResponse({
      ok: true,
      roomCode: createdCode,
      mode,
      quizId: roomPayloadBase.quizId,
      quizTitle: roomPayloadBase.quizTitle,
      questionCount: questionLimit >= 3 ? questionLimit : parsedQuestions.length,
    });
  }

  // --- 0e. /api/cf/admin/realtime-pulse (Admin-only 5s live pulse: DO sockets + today/24h D1) ---
  if (subPath === '/admin/realtime-pulse') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    const nowMs = Date.now();
    const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
    const ONE_HOUR_MS = 60 * 60 * 1000;
    const vnNow = new Date(nowMs + VN_OFFSET_MS);
    const todayStartUtcMs =
      Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate()) - VN_OFFSET_MS;
    const currentHourStartVnMs = Math.floor((nowMs + VN_OFFSET_MS) / ONE_HOUR_MS) * ONE_HOUR_MS;
    const rolling24hStartMs = currentHourStartVnMs - 23 * ONE_HOUR_MS - VN_OFFSET_MS;
    const minLookbackIso = new Date(Math.min(todayStartUtcMs, rolling24hStartMs)).toISOString();
    const todayStartIso = new Date(todayStartUtcMs).toISOString();
    const iso5m = new Date(nowMs - 5 * 60 * 1000).toISOString();
    const iso15m = new Date(nowMs - 15 * 60 * 1000).toISOString();
    const iso1h = new Date(nowMs - 60 * 60 * 1000).toISOString();
    const iso24h = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const iso30m = new Date(nowMs - 30 * 60 * 1000).toISOString();

    const fetchLiveHub = async () => {
      if (!env.REALTIME_HUB) {
        return { counts: {}, totalOnline: 0, inExamCount: 0, updatedAt: new Date(nowMs).toISOString() };
      }
      try {
        const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
        const doRes = await stub.fetch(
          new Request('https://do.internal/live-counts', {
            headers: { 'x-public-origin': url.origin },
          }),
        );
        if (doRes.ok) {
          const doJson = await doRes.json();
          if (doJson && typeof doJson === 'object') {
            const counts = doJson.counts && typeof doJson.counts === 'object' ? doJson.counts : {};
            const inExamCount = Number.isFinite(Number(doJson.inExamCount))
              ? Number(doJson.inExamCount)
              : Object.values(counts).reduce((s, n) => s + Number(n || 0), 0);
            return {
              counts,
              totalOnline: Number(doJson.totalOnline ?? 0),
              inExamCount,
              updatedAt: doJson.updatedAt || new Date(nowMs).toISOString(),
            };
          }
        }
      } catch {
        // non-fatal DO lookup error
      }
      return { counts: {}, totalOnline: 0, inExamCount: 0, updatedAt: new Date(nowMs).toISOString() };
    };

    const [liveHub, recentAttemptsRes, activeDraftsRow, newUsersRow, onlineRow] = await Promise.all([
      fetchLiveHub(),
      env.DB.prepare(
        `SELECT a.user_id, a.score, a.correct_count, a.completed_at
         FROM attempts a
         INNER JOIN quizzes q ON q.id = a.quiz_id
         WHERE q.visibility = 'public'
           AND a.mode IN ('exam', 'study')
           AND a.completed_at >= ?`,
      )
        .bind(minLookbackIso)
        .all(),
      env.DB.prepare('SELECT COUNT(DISTINCT user_id) AS cnt FROM quiz_drafts WHERE updated_at >= ?')
        .bind(iso30m)
        .first(),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM profiles WHERE created_at >= ?')
        .bind(todayStartIso)
        .first(),
      env.DB.prepare(
        `SELECT
           SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS online5m,
           SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS online15m,
           SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS online1h,
           COUNT(*) AS online24h
         FROM profiles
         WHERE last_seen_at >= ?`,
      )
        .bind(iso5m, iso15m, iso1h, iso24h)
        .first(),
    ]);

    const hourlyBuckets = Array.from({ length: 24 }, (_, idx) => {
      const slotUtcMs = rolling24hStartMs + idx * ONE_HOUR_MS;
      const vnSlot = new Date(slotUtcMs + VN_OFFSET_MS);
      const h = vnSlot.getUTCHours();
      const dd = String(vnSlot.getUTCDate()).padStart(2, '0');
      const mm = String(vnSlot.getUTCMonth() + 1).padStart(2, '0');
      return {
        idx,
        hour: h,
        nextHour: (h + 1) % 24,
        dateLabel: `${dd}/${mm}`,
        attempts: 0,
        xp: 0,
        userIds: new Set(),
      };
    });

    let todayAttemptsCount = 0;
    let todayXp = 0;
    for (const row of recentAttemptsRes?.results ?? []) {
      const ts = row?.completed_at ? new Date(row.completed_at).getTime() : NaN;
      if (!Number.isFinite(ts)) continue;
      const xp = Math.round((Number(row.score) || 0) * (Number(row.correct_count) || 0) * 10);
      if (ts >= todayStartUtcMs) {
        todayAttemptsCount += 1;
        todayXp += xp;
      }
      if (ts >= rolling24hStartMs && ts <= nowMs) {
        const slotIdx = Math.min(23, Math.max(0, Math.floor((ts - rolling24hStartMs) / ONE_HOUR_MS)));
        hourlyBuckets[slotIdx].attempts += 1;
        hourlyBuckets[slotIdx].xp += xp;
        if (row.user_id) hourlyBuckets[slotIdx].userIds.add(String(row.user_id));
      }
    }

    return jsonResponse(
      {
        generatedAt: new Date(nowMs).toISOString(),
        liveOnlineNow: Number(liveHub.totalOnline ?? 0),
        liveInExamNow: Number(liveHub.inExamCount ?? 0),
        countsByQuiz: liveHub.counts ?? {},
        todayAttemptsCount,
        todayXp,
        todayNewUsers: Number(newUsersRow?.cnt ?? 0),
        activeDrafts30m: Number(activeDraftsRow?.cnt ?? 0),
        online5m: Number(onlineRow?.online5m ?? 0),
        online15m: Number(onlineRow?.online15m ?? 0),
        online1h: Number(onlineRow?.online1h ?? 0),
        online24h: Number(onlineRow?.online24h ?? 0),
        hourlyAttempts24h: hourlyBuckets.map((b) => ({
          idx: b.idx,
          hour: b.hour,
          nextHour: b.nextHour,
          dateLabel: b.dateLabel,
          attempts: b.attempts,
          xp: b.xp,
          users: b.userIds.size,
        })),
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  // --- 1. /api/cf/drafts (GET, PUT/POST, DELETE) ---
  if (subPath === '/drafts') {
    if (method === 'GET') {
      const quizId = url.searchParams.get('quiz_id');
      if (quizId) {
        const row = await env.DB.prepare(
          'SELECT * FROM quiz_drafts WHERE user_id = ? AND quiz_id = ?',
        )
          .bind(userId, quizId)
          .first();
        return jsonResponse({ draft: row ? parseUserRowFields(row) : null });
      }
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20) || 20));
      const { results } = await env.DB.prepare(
        `SELECT d.*, q.title AS quiz_title, c.name AS course_name, c.code AS course_code
         FROM quiz_drafts d
         LEFT JOIN quizzes q ON q.id = d.quiz_id
         LEFT JOIN courses c ON c.id = q.course_id
         WHERE d.user_id = ?
         ORDER BY d.updated_at DESC
         LIMIT ?`,
      )
        .bind(userId, limit)
        .all();
      const drafts = (results ?? []).map((row) => {
        const { quiz_title, course_name, course_code, ...rest } = row;
        const parsed = parseUserRowFields(rest);
        parsed.quiz = quiz_title
          ? {
              id: parsed.quiz_id,
              title: quiz_title,
              course: course_name || course_code ? { name: course_name || '', code: course_code || '' } : null,
            }
          : null;
        return parsed;
      });
      return jsonResponse({ drafts });
    }

    if (method === 'PUT' || method === 'POST') {
      const body = await readJsonBodySafe(request);
      const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
      if (!quizId || !body?.draft_payload) {
        return jsonResponse({ error: 'Missing quiz_id or draft_payload' }, 400);
      }
      const mode = typeof body.mode === 'string' && body.mode.trim() ? body.mode.trim() : 'study';
      const updatedAt =
        typeof body.updated_at === 'string' && body.updated_at.trim()
          ? body.updated_at.trim()
          : new Date().toISOString();
      const payloadStr =
        typeof body.draft_payload === 'string'
          ? body.draft_payload
          : JSON.stringify(body.draft_payload);
      const answeredCount = Math.max(0, Number(body.answered_count ?? 0) || 0);
      const totalQuestions = Math.max(0, Number(body.total_questions ?? 0) || 0);

      await env.DB.prepare(
        `INSERT OR REPLACE INTO quiz_drafts (user_id, quiz_id, mode, draft_payload, answered_count, total_questions, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(userId, quizId, mode, payloadStr, answeredCount, totalQuestions, updatedAt)
        .run();
      return jsonResponse({
        ok: true,
        draft: {
          user_id: userId,
          quiz_id: quizId,
          mode,
          answered_count: answeredCount,
          total_questions: totalQuestions,
          updated_at: updatedAt,
        },
      });
    }

    if (method === 'DELETE') {
      const body = await readJsonBodySafe(request);
      const quizId = (url.searchParams.get('quiz_id') || body?.quiz_id || '').trim();
      if (quizId) {
        await env.DB.prepare('DELETE FROM quiz_drafts WHERE user_id = ? AND quiz_id = ?')
          .bind(userId, quizId)
          .run();
        return jsonResponse({ ok: true, deleted: quizId });
      }
      if (url.searchParams.get('all') === '1') {
        await env.DB.prepare('DELETE FROM quiz_drafts WHERE user_id = ?').bind(userId).run();
        return jsonResponse({ ok: true, cleared: true });
      }
      return jsonResponse({ error: 'Missing quiz_id' }, 400);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 2. /api/cf/wrong-bank (GET, POST, DELETE) ---
  if (subPath === '/wrong-bank') {
    if (method === 'GET') {
      const quizId = (url.searchParams.get('quiz_id') || '').trim();
      const includeMastered = url.searchParams.get('include_mastered') === '1';
      const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit') || 500) || 500));
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);

      let sql = 'SELECT * FROM wrong_bank WHERE user_id = ?';
      const bindings = [userId];
      if (!includeMastered) {
        sql += ' AND is_mastered = 0';
      }
      if (quizId) {
        sql += ' AND quiz_id = ?';
        bindings.push(quizId);
      }
      sql += ' ORDER BY last_wrong_at DESC LIMIT ? OFFSET ?';
      bindings.push(limit, offset);

      const { results } = await env.DB.prepare(sql).bind(...bindings).all();
      return jsonResponse({ items: (results ?? []).map(parseUserRowFields) });
    }

    if (method === 'POST') {
      const body = await readJsonBodySafe(request);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      if (body.action === 'master' && typeof body.question_id === 'string' && body.question_id.trim()) {
        const qid = body.question_id.trim();
        const nowIso = new Date().toISOString();
        await env.DB.prepare(
          'UPDATE wrong_bank SET is_mastered = 1, last_practiced_at = ?, updated_at = ? WHERE user_id = ? AND question_id = ?',
        )
          .bind(nowIso, nowIso, userId, qid)
          .run();
        return jsonResponse({ ok: true, wrongAddedCount: 0, masteredCount: 1 });
      }

      const mode = typeof body.mode === 'string' ? body.mode : 'exam';
      const entries = Array.isArray(body.entries)
        ? body.entries
        : body.question_id && body.quiz_id
          ? [
              {
                questionId: body.question_id,
                quizId: body.quiz_id,
                isCorrect: body.action === 'master' || Boolean(body.is_correct),
                isAnswered: body.is_answered ?? true,
              },
            ]
          : [];

      const deduped = new Map();
      for (const e of entries) {
        const qid = e?.questionId || e?.question_id;
        const qzId = e?.quizId || e?.quiz_id;
        if (qid && qzId) {
          deduped.set(String(qid), {
            questionId: String(qid),
            quizId: String(qzId),
            isCorrect: Boolean(e.isCorrect ?? e.is_correct),
            isAnswered: e.isAnswered ?? e.is_answered ?? true,
          });
        }
      }

      if (deduped.size === 0) {
        return jsonResponse({ ok: true, wrongAddedCount: 0, masteredCount: 0 });
      }

      const wrongEntries = [];
      const masterIds = [];
      for (const e of deduped.values()) {
        if (e.isCorrect) {
          masterIds.push(e.questionId);
        } else if (mode === 'exam' || mode === 'omr' || e.isAnswered) {
          wrongEntries.push(e);
        }
      }

      const allIds = Array.from(deduped.keys());
      const existingByQid = new Map();
      for (let i = 0; i < allIds.length; i += 80) {
        const chunk = allIds.slice(i, i + 80);
        const placeholders = chunk.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
          `SELECT id, question_id, wrong_count, is_mastered FROM wrong_bank WHERE user_id = ? AND question_id IN (${placeholders})`,
        )
          .bind(userId, ...chunk)
          .all();
        for (const r of results ?? []) {
          existingByQid.set(r.question_id, {
            id: r.id,
            wrong_count: Number(r.wrong_count) || 1,
            is_mastered: Boolean(r.is_mastered),
          });
        }
      }

      const nowIso = new Date().toISOString();
      const statements = [];

      for (const e of wrongEntries) {
        const prev = existingByQid.get(e.questionId);
        const rowId = prev?.id || crypto.randomUUID();
        const nextWrongCount = prev ? prev.wrong_count + 1 : 1;
        statements.push(
          env.DB.prepare(
            `INSERT INTO wrong_bank (id, user_id, question_id, quiz_id, wrong_count, is_mastered, last_wrong_at, last_practiced_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
             ON CONFLICT(user_id, question_id) DO UPDATE SET
               quiz_id = excluded.quiz_id,
               wrong_count = excluded.wrong_count,
               is_mastered = 0,
               last_wrong_at = excluded.last_wrong_at,
               last_practiced_at = excluded.last_practiced_at,
               updated_at = excluded.updated_at`,
          ).bind(rowId, userId, e.questionId, e.quizId, nextWrongCount, nowIso, nowIso, nowIso),
        );
      }

      const idsToMaster = masterIds.filter((qid) => {
        const prev = existingByQid.get(qid);
        return Boolean(prev && !prev.is_mastered);
      });
      for (const qid of idsToMaster) {
        statements.push(
          env.DB.prepare(
            'UPDATE wrong_bank SET is_mastered = 1, last_practiced_at = ?, updated_at = ? WHERE user_id = ? AND question_id = ?',
          ).bind(nowIso, nowIso, userId, qid),
        );
      }

      for (let i = 0; i < statements.length; i += 50) {
        await env.DB.batch(statements.slice(i, i + 50));
      }

      return jsonResponse({
        ok: true,
        wrongAddedCount: wrongEntries.length,
        masteredCount: idsToMaster.length,
      });
    }

    if (method === 'DELETE') {
      const body = await readJsonBodySafe(request);
      const questionId = (url.searchParams.get('question_id') || body?.question_id || '').trim();
      const quizId = (url.searchParams.get('quiz_id') || body?.quiz_id || '').trim();
      if (url.searchParams.get('all') === '1') {
        await env.DB.prepare('DELETE FROM wrong_bank WHERE user_id = ?').bind(userId).run();
        return jsonResponse({ ok: true, cleared: true });
      }
      if (questionId) {
        await env.DB.prepare('DELETE FROM wrong_bank WHERE user_id = ? AND question_id = ?')
          .bind(userId, questionId)
          .run();
        return jsonResponse({ ok: true, deletedQuestionId: questionId });
      }
      if (quizId) {
        await env.DB.prepare('DELETE FROM wrong_bank WHERE user_id = ? AND quiz_id = ?')
          .bind(userId, quizId)
          .run();
        return jsonResponse({ ok: true, deletedQuizId: quizId });
      }
      return jsonResponse({ error: 'Missing question_id or quiz_id' }, 400);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 3. /api/cf/notifications (GET, PATCH, DELETE) ---
  if (subPath === '/notifications') {
    if (method === 'GET') {
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30) || 30));
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
      const unreadOnly = url.searchParams.get('unread_only') === '1';

      const whereUnread = unreadOnly ? ' AND n.is_read = 0' : '';
      const [{ results }, unreadRow] = await Promise.all([
        env.DB.prepare(
          `SELECT n.*,
                  COALESCE(pr.full_name, pp.full_name) AS actor_full_name,
                  COALESCE(pr.avatar_url, pp.avatar_url) AS actor_avatar_url,
                  pr.last_seen_at AS actor_last_seen_at,
                  pr.show_active_status AS actor_show_active_status
           FROM notifications n
           LEFT JOIN profiles pr ON pr.id = n.actor_id
           LEFT JOIN profiles_public pp ON pp.id = n.actor_id
           WHERE n.user_id = ?${whereUnread}
           ORDER BY n.created_at DESC
           LIMIT ? OFFSET ?`,
        )
          .bind(userId, limit, offset)
          .all(),
        env.DB.prepare(
          'SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0',
        )
          .bind(userId)
          .first(),
      ]);

      const items = (results ?? []).map((row) => {
        const {
          actor_full_name,
          actor_avatar_url,
          actor_last_seen_at,
          actor_show_active_status,
          ...rest
        } = row;
        const parsed = parseUserRowFields(rest);
        parsed.actor = parsed.actor_id
          ? {
              id: parsed.actor_id,
              full_name: actor_full_name || '',
              avatar_url: actor_avatar_url || '',
              last_seen_at: actor_last_seen_at ?? null,
              show_active_status:
                actor_show_active_status === null || actor_show_active_status === undefined
                  ? true
                  : Boolean(actor_show_active_status),
            }
          : null;
        return parsed;
      });

      return jsonResponse({
        items,
        unreadCount: Number(unreadRow?.cnt ?? 0),
      });
    }

    if (method === 'PATCH' || method === 'POST') {
      const body = await readJsonBodySafe(request);
      const isReadVal = body?.is_read === false ? 0 : 1;
      if (body?.mark_all) {
        await env.DB.prepare('UPDATE notifications SET is_read = ? WHERE user_id = ? AND is_read != ?')
          .bind(isReadVal, userId, isReadVal)
          .run();
        pushRealtimeEvent(
          env,
          { userIds: [userId] },
          { type: 'notification', event: 'UPDATE', markAll: true, is_read: Boolean(isReadVal) },
          ctx,
        );
        return jsonResponse({ ok: true, markAll: true });
      }
      const ids = Array.isArray(body?.ids)
        ? body.ids.filter((x) => typeof x === 'string' && x.trim())
        : typeof body?.id === 'string' && body.id.trim()
          ? [body.id.trim()]
          : [];
      if (ids.length === 0) {
        return jsonResponse({ error: 'Missing ids or mark_all' }, 400);
      }
      for (let i = 0; i < ids.length; i += 80) {
        const chunk = ids.slice(i, i + 80);
        const placeholders = chunk.map(() => '?').join(',');
        await env.DB.prepare(
          `UPDATE notifications SET is_read = ? WHERE user_id = ? AND id IN (${placeholders})`,
        )
          .bind(isReadVal, userId, ...chunk)
          .run();
      }
      pushRealtimeEvent(
        env,
        { userIds: [userId] },
        { type: 'notification', event: 'UPDATE', ids, is_read: Boolean(isReadVal) },
        ctx,
      );
      return jsonResponse({ ok: true, updatedCount: ids.length });
    }

    if (method === 'DELETE') {
      const notifId = (url.searchParams.get('id') || '').trim();
      if (notifId) {
        await env.DB.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?')
          .bind(notifId, userId)
          .run();
        pushRealtimeEvent(
          env,
          { userIds: [userId] },
          { type: 'notification', event: 'DELETE', id: notifId },
          ctx,
        );
        return jsonResponse({ ok: true, deleted: notifId });
      }
      if (url.searchParams.get('all') === '1') {
        await env.DB.prepare('DELETE FROM notifications WHERE user_id = ?').bind(userId).run();
        pushRealtimeEvent(
          env,
          { userIds: [userId] },
          { type: 'notification', event: 'DELETE', all: true },
          ctx,
        );
        return jsonResponse({ ok: true, cleared: true });
      }
      return jsonResponse({ error: 'Missing id' }, 400);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 4. /api/cf/bookmarks (GET, POST, DELETE) — quiz_bookmarks & question_bookmarks ---
  if (subPath === '/bookmarks') {
    if (method === 'GET') {
      const kind = (url.searchParams.get('type') || 'all').toLowerCase();
      const quizIdFilter = (url.searchParams.get('quiz_id') || '').trim();

      if (kind === 'quiz') {
        const { results } = await env.DB.prepare(
          'SELECT * FROM quiz_bookmarks WHERE user_id = ? ORDER BY created_at DESC',
        )
          .bind(userId)
          .all();
        return jsonResponse({ quizBookmarks: results ?? [] });
      }

      if (kind === 'question') {
        const { results } = quizIdFilter
          ? await env.DB.prepare(
              'SELECT * FROM question_bookmarks WHERE user_id = ? AND quiz_id = ? ORDER BY created_at DESC',
            )
              .bind(userId, quizIdFilter)
              .all()
          : await env.DB.prepare(
              'SELECT * FROM question_bookmarks WHERE user_id = ? ORDER BY created_at DESC',
            )
              .bind(userId)
              .all();
        return jsonResponse({ questionBookmarks: results ?? [] });
      }

      const [qzRes, qsRes] = await Promise.all([
        env.DB.prepare(
          'SELECT * FROM quiz_bookmarks WHERE user_id = ? ORDER BY created_at DESC',
        )
          .bind(userId)
          .all(),
        env.DB.prepare(
          'SELECT * FROM question_bookmarks WHERE user_id = ? ORDER BY created_at DESC',
        )
          .bind(userId)
          .all(),
      ]);
      return jsonResponse({
        quizBookmarks: qzRes.results ?? [],
        questionBookmarks: qsRes.results ?? [],
      });
    }

    if (method === 'POST') {
      const body = await readJsonBodySafe(request);
      const kind = String(body?.type || (body?.question_id ? 'question' : 'quiz')).toLowerCase();
      const nowIso = new Date().toISOString();

      if (kind === 'question') {
        const questionId = typeof body?.question_id === 'string' ? body.question_id.trim() : '';
        const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
        if (!questionId || !quizId) {
          return jsonResponse({ error: 'Missing question_id or quiz_id' }, 400);
        }
        const rowId = typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO question_bookmarks (id, user_id, question_id, quiz_id, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, question_id) DO NOTHING`,
        )
          .bind(rowId, userId, questionId, quizId, nowIso)
          .run();
        return jsonResponse({ ok: true, type: 'question', question_id: questionId, quiz_id: quizId });
      }

      const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
      if (!quizId) {
        return jsonResponse({ error: 'Missing quiz_id' }, 400);
      }
      await env.DB.prepare(
        `INSERT INTO quiz_bookmarks (user_id, quiz_id, created_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id, quiz_id) DO NOTHING`,
      )
        .bind(userId, quizId, nowIso)
        .run();
      return jsonResponse({ ok: true, type: 'quiz', quiz_id: quizId });
    }

    if (method === 'DELETE') {
      const body = await readJsonBodySafe(request);
      const questionId = (url.searchParams.get('question_id') || body?.question_id || '').trim();
      const quizId = (url.searchParams.get('quiz_id') || body?.quiz_id || '').trim();
      const kind = (url.searchParams.get('type') || body?.type || (questionId ? 'question' : 'quiz')).toLowerCase();

      if (kind === 'question' || questionId) {
        if (!questionId) return jsonResponse({ error: 'Missing question_id' }, 400);
        await env.DB.prepare('DELETE FROM question_bookmarks WHERE user_id = ? AND question_id = ?')
          .bind(userId, questionId)
          .run();
        return jsonResponse({ ok: true, type: 'question', deleted: questionId });
      }

      if (!quizId) return jsonResponse({ error: 'Missing quiz_id' }, 400);
      await env.DB.prepare('DELETE FROM quiz_bookmarks WHERE user_id = ? AND quiz_id = ?')
        .bind(userId, quizId)
        .run();
      return jsonResponse({ ok: true, type: 'quiz', deleted: quizId });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 5. /api/cf/profile (GET, PATCH/PUT) ---
  if (subPath === '/profile') {
    if (method === 'GET') {
      const requestedId = (url.searchParams.get('id') || userId).trim();
      const isSelfOrAdmin = requestedId === userId || isAdminUser(authUser);

      const row = await env.DB.prepare('SELECT * FROM profiles WHERE id = ?')
        .bind(requestedId)
        .first();
      if (!row) {
        const pub = await env.DB.prepare('SELECT * FROM profiles_public WHERE id = ?')
          .bind(requestedId)
          .first();
        return jsonResponse({ profile: pub ?? null });
      }
      const parsed = parseUserRowFields(row);
      if (!isSelfOrAdmin) {
        const {
          weekly_goal: _wg,
          streak_freeze_dates: _sfd,
          study_note_code: _snc,
          ...publicSafe
        } = parsed;
        return jsonResponse({ profile: publicSafe });
      }
      return jsonResponse({ profile: parsed });
    }

    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJsonBodySafe(request);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }

      const existing = await env.DB.prepare('SELECT * FROM profiles WHERE id = ?')
        .bind(userId)
        .first();

      const ALLOWED_STRING_FIELDS = [
        'full_name',
        'student_class',
        'faculty',
        'school',
        'bio',
        'avatar_url',
        'equipped_badge_id',
        'last_seen_at',
      ];
      const next = {
        id: userId,
        full_name: existing?.full_name ?? '',
        student_class: existing?.student_class ?? '',
        faculty: existing?.faculty ?? '',
        school: existing?.school ?? 'Trường Đại học Sư phạm Hà Nội',
        bio: existing?.bio ?? '',
        avatar_url: existing?.avatar_url ?? '',
        equipped_badge_id: existing?.equipped_badge_id ?? null,
        weekly_goal: Number(existing?.weekly_goal ?? 7) || 7,
        streak_freeze_dates: existing?.streak_freeze_dates ?? '[]',
        study_note_code: existing?.study_note_code ?? null,
        last_seen_at: existing?.last_seen_at ?? null,
        show_active_status: existing ? Number(existing.show_active_status ?? 1) : 1,
        social_links: existing?.social_links ?? '{}',
        created_at: existing?.created_at ?? new Date().toISOString(),
      };

      for (const field of ALLOWED_STRING_FIELDS) {
        if (field in body) {
          if (body[field] === null && (field === 'equipped_badge_id' || field === 'last_seen_at')) {
            next[field] = null;
          } else if (typeof body[field] === 'string') {
            next[field] = body[field];
          }
        }
      }
      if ('weekly_goal' in body && body.weekly_goal !== undefined) {
        const wg = Number(body.weekly_goal);
        if (Number.isFinite(wg) && wg >= 1 && wg <= 100) {
          next.weekly_goal = Math.round(wg);
        }
      }
      if ('study_note_code' in body) {
        next.study_note_code =
          body.study_note_code === null ? null : Number(body.study_note_code) || null;
      }
      if ('show_active_status' in body) {
        next.show_active_status = body.show_active_status ? 1 : 0;
      }
      if ('streak_freeze_dates' in body) {
        next.streak_freeze_dates = Array.isArray(body.streak_freeze_dates)
          ? JSON.stringify(body.streak_freeze_dates)
          : typeof body.streak_freeze_dates === 'string'
            ? body.streak_freeze_dates
            : '[]';
      }
      if ('social_links' in body) {
        next.social_links =
          body.social_links && typeof body.social_links === 'object'
            ? JSON.stringify(body.social_links)
            : typeof body.social_links === 'string'
              ? body.social_links
              : '{}';
      }

      const nowIso = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT OR REPLACE INTO profiles (
             id, full_name, student_class, faculty, school, bio, avatar_url,
             equipped_badge_id, weekly_goal, streak_freeze_dates, study_note_code,
             last_seen_at, show_active_status, social_links, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          next.id,
          next.full_name,
          next.student_class,
          next.faculty,
          next.school,
          next.bio,
          next.avatar_url,
          next.equipped_badge_id,
          next.weekly_goal,
          next.streak_freeze_dates,
          next.study_note_code,
          next.last_seen_at,
          next.show_active_status,
          next.social_links,
          next.created_at,
        ),
        env.DB.prepare(
          `INSERT OR REPLACE INTO profiles_public (id, full_name, student_class, school, avatar_url, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).bind(userId, next.full_name, next.student_class, next.school, next.avatar_url, nowIso),
      ]);

      ctx.waitUntil(purgeEdgeCacheForTable('profiles_public').catch(() => {}));
      return jsonResponse({ ok: true, profile: parseUserRowFields(next) });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 6. /api/cf/attempts (GET, POST, PATCH, DELETE) ---
  if (subPath === '/attempts') {
    if (method === 'GET') {
      const attemptId = (url.searchParams.get('attempt_id') || '').trim();
      const quizId = (url.searchParams.get('quiz_id') || '').trim();
      const excludeMode = (url.searchParams.get('exclude_mode') || '').trim();
      const modesParam = (url.searchParams.get('modes') || '').trim();
      const hasOmrImage = url.searchParams.get('has_omr_image') === '1';
      const includeAnswers = url.searchParams.get('include_answers') === '1';

      if (attemptId) {
        const attempt = await env.DB.prepare('SELECT * FROM attempts WHERE id = ?')
          .bind(attemptId)
          .first();
        if (!attempt) return jsonResponse({ error: 'Attempt not found' }, 404);
        if (attempt.user_id !== userId && !isAdminUser(authUser)) {
          return jsonResponse({ error: 'Forbidden' }, 403);
        }
        const { answers_json: rawAnswersJson, ...cleanAttempt } = attempt;
        let resolvedAnswers = parseAttemptAnswersJson(rawAnswersJson, attemptId);
        if (resolvedAnswers.length === 0) {
          const { results: legacyAnswers } = await env.DB.prepare(
            'SELECT * FROM attempt_answers WHERE attempt_id = ? ORDER BY created_at ASC',
          )
            .bind(attemptId)
            .all();
          resolvedAnswers = (legacyAnswers ?? []).map(parseUserRowFields);
        }
        return jsonResponse({
          attempt: cleanAttempt,
          answers: resolvedAnswers,
        });
      }

      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);

      const attemptColumns = includeAnswers
        ? `a.id, a.quiz_id, a.user_id, a.mode, a.score, a.correct_count, a.total_questions,
           a.duration_seconds, a.tab_switch_count, a.omr_image_path, a.completed_at, a.answers_json`
        : `a.id, a.quiz_id, a.user_id, a.mode, a.score, a.correct_count, a.total_questions,
           a.duration_seconds, a.tab_switch_count, a.omr_image_path, a.completed_at`;

      let sql = `SELECT ${attemptColumns},
                        qz.title AS qz_title, qz.share_code AS qz_share_code,
                        qz.time_limit_minutes AS qz_time_limit_minutes, qz.visibility AS qz_visibility,
                        c.id AS c_id, c.code AS c_code, c.name AS c_name, c.category AS c_category
                 FROM attempts a
                 LEFT JOIN quizzes qz ON qz.id = a.quiz_id
                 LEFT JOIN courses c ON c.id = qz.course_id
                 WHERE a.user_id = ?`;
      const bindings = [userId];

      if (quizId) {
        sql += ' AND a.quiz_id = ?';
        bindings.push(quizId);
      }
      if (excludeMode) {
        sql += ' AND a.mode != ?';
        bindings.push(excludeMode);
      }
      if (modesParam) {
        const modeList = modesParam
          .split(',')
          .map((m) => m.trim())
          .filter((m) => m === 'exam' || m === 'study' || m === 'mistakes');
        if (modeList.length > 0) {
          sql += ` AND a.mode IN (${modeList.map(() => '?').join(',')})`;
          bindings.push(...modeList);
        }
      }
      if (hasOmrImage) {
        sql += ' AND a.omr_image_path IS NOT NULL';
      }
      sql += ' ORDER BY a.completed_at DESC LIMIT ? OFFSET ?';
      bindings.push(limit, offset);

      const { results } = await env.DB.prepare(sql).bind(...bindings).all();

      const attemptsList = (results ?? []).map((row) => {
        const {
          qz_title,
          qz_share_code,
          qz_time_limit_minutes,
          qz_visibility,
          c_id,
          c_code,
          c_name,
          c_category,
          ...rest
        } = row;
        return {
          ...rest,
          quiz: qz_title
            ? {
                id: rest.quiz_id,
                title: qz_title,
                share_code: qz_share_code || null,
                time_limit_minutes: Number(qz_time_limit_minutes ?? 15),
                visibility: qz_visibility || 'public',
                course: c_id
                  ? {
                      id: c_id,
                      code: c_code || '',
                      name: c_name || '',
                      category: c_category || '',
                    }
                  : null,
              }
            : null,
        };
      });

      if (includeAnswers && attemptsList.length > 0 && attemptsList.length <= 20) {
        const byAttempt = new Map();
        const missingIds = [];
        const cleanAttempts = attemptsList.map((a) => {
          const { answers_json: rawAnswersJson, ...cleanAttempt } = a;
          const inlineAnswers = parseAttemptAnswersJson(rawAnswersJson, a.id);
          if (inlineAnswers.length > 0) {
            byAttempt.set(a.id, inlineAnswers);
          } else {
            missingIds.push(a.id);
          }
          return cleanAttempt;
        });

        if (missingIds.length > 0) {
          const placeholders = missingIds.map(() => '?').join(',');
          const { results: ansRows } = await env.DB.prepare(
            `SELECT * FROM attempt_answers WHERE attempt_id IN (${placeholders})`,
          )
            .bind(...missingIds)
            .all();
          for (const row of ansRows ?? []) {
            const parsed = parseUserRowFields(row);
            const list = byAttempt.get(parsed.attempt_id) ?? [];
            list.push(parsed);
            byAttempt.set(parsed.attempt_id, list);
          }
        }

        return jsonResponse({
          attempts: cleanAttempts.map((a) => ({
            ...a,
            answers: byAttempt.get(a.id) ?? [],
          })),
        });
      }

      return jsonResponse({ attempts: attemptsList });
    }

    if (method === 'POST') {
      const body = await readJsonBodySafe(request);
      const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
      if (!quizId) {
        return jsonResponse({ error: 'Missing quiz_id' }, 400);
      }
      const attemptId =
        typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID();
      const mode =
        body.mode === 'study' || body.mode === 'mistakes' || body.mode === 'exam'
          ? body.mode
          : 'exam';
      const score = Number(body.score ?? 0) || 0;
      const correctCount = Math.max(0, Number(body.correct_count ?? 0) || 0);
      const totalQuestions = Math.max(0, Number(body.total_questions ?? 0) || 0);
      const durationSeconds = Math.max(0, Number(body.duration_seconds ?? 0) || 0);
      const tabSwitchCount = Math.max(0, Number(body.tab_switch_count ?? 0) || 0);
      const omrImagePath =
        typeof body.omr_image_path === 'string' && body.omr_image_path.trim()
          ? body.omr_image_path.trim()
          : null;
      const completedAt =
        typeof body.completed_at === 'string' && body.completed_at.trim()
          ? body.completed_at.trim()
          : new Date().toISOString();

      const compactAnswers = normalizeCompactAttemptAnswers(body.answers, attemptId, completedAt);
      const answersJson = compactAnswers.length > 0 ? JSON.stringify(compactAnswers) : null;

      await env.DB.prepare(
        `INSERT OR REPLACE INTO attempts (
           id, quiz_id, user_id, mode, score, correct_count,
           total_questions, duration_seconds, tab_switch_count, omr_image_path, completed_at, answers_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          attemptId,
          quizId,
          userId,
          mode,
          score,
          correctCount,
          totalQuestions,
          durationSeconds,
          tabSwitchCount,
          omrImagePath,
          completedAt,
          answersJson,
        )
        .run();

      // Fast D1 + R2 leaderboard update if attempt belongs to a public quiz in exam/study mode
      if (mode === 'exam' || mode === 'study') {
        const quizMeta = await env.DB.prepare(
          'SELECT id, course_id, visibility, author_id FROM quizzes WHERE id = ?',
        )
          .bind(quizId)
          .first()
          .catch(() => null);
        if (quizMeta && quizMeta.visibility === 'public') {
          await env.DB.prepare(
            'UPDATE quizzes SET attempt_count = COALESCE(attempt_count, 0) + 1 WHERE id = ?',
          )
            .bind(quizId)
            .run()
            .catch(() => {});
          ctx.waitUntil(
            caches.default
              .delete(
                new Request(
                  `${url.origin}/quiz-leaderboard?quiz_id=${encodeURIComponent(quizId)}`,
                  { method: 'GET' },
                ),
              )
              .catch(() => {}),
          );
          ctx.waitUntil(
            appendAttemptToR2Leaderboard(
              env,
              {
                id: attemptId,
                quiz_id: quizId,
                mode,
                score,
                correct_count: correctCount,
                total_questions: totalQuestions,
                duration_seconds: durationSeconds,
                completed_at: completedAt,
              },
              quizMeta,
              userId,
            ),
          );
        }
      }

      return jsonResponse({ ok: true, id: attemptId, answersSaved: compactAnswers.length }, 201);
    }

    if (method === 'PATCH') {
      const body = await readJsonBodySafe(request);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }

      if (Array.isArray(body.clear_omr_ids) && body.clear_omr_ids.length > 0) {
        const ids = body.clear_omr_ids
          .filter((x) => typeof x === 'string' && x.trim())
          .slice(0, 80);
        if (ids.length > 0) {
          const placeholders = ids.map(() => '?').join(',');
          await env.DB.prepare(
            `UPDATE attempts SET omr_image_path = NULL WHERE user_id = ? AND id IN (${placeholders})`,
          )
            .bind(userId, ...ids)
            .run();
        }
        return jsonResponse({ ok: true, cleared: ids.length });
      }

      const attemptId = typeof body.id === 'string' ? body.id.trim() : '';
      if (!attemptId) {
        return jsonResponse({ error: 'Missing attempt id' }, 400);
      }
      const existing = await env.DB.prepare('SELECT * FROM attempts WHERE id = ?')
        .bind(attemptId)
        .first();
      if (!existing) {
        return jsonResponse({ error: 'Attempt not found' }, 404);
      }
      if (existing.user_id !== userId && !isAdminUser(authUser)) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }

      const nextScore = 'score' in body ? Number(body.score ?? 0) || 0 : Number(existing.score ?? 0);
      const nextCorrect =
        'correct_count' in body
          ? Math.max(0, Number(body.correct_count ?? 0) || 0)
          : Number(existing.correct_count ?? 0);
      const nextTotal =
        'total_questions' in body
          ? Math.max(0, Number(body.total_questions ?? 0) || 0)
          : Number(existing.total_questions ?? 0);
      const nextCompletedAt =
        typeof body.completed_at === 'string' && body.completed_at.trim()
          ? body.completed_at.trim()
          : existing.completed_at;
      const nextOmrImagePath =
        'omr_image_path' in body
          ? typeof body.omr_image_path === 'string' && body.omr_image_path.trim()
            ? body.omr_image_path.trim()
            : null
          : existing.omr_image_path;

      const hasNewAnswers = Array.isArray(body.answers);
      const nextAnswersJson = hasNewAnswers
        ? JSON.stringify(normalizeCompactAttemptAnswers(body.answers, attemptId, nextCompletedAt))
        : existing.answers_json ?? null;

      await env.DB.prepare(
        `UPDATE attempts
         SET score = ?, correct_count = ?, total_questions = ?, completed_at = ?, omr_image_path = ?, answers_json = ?
         WHERE id = ?`,
      )
        .bind(
          nextScore,
          nextCorrect,
          nextTotal,
          nextCompletedAt,
          nextOmrImagePath,
          nextAnswersJson,
          attemptId,
        )
        .run();

      return jsonResponse({ ok: true, id: attemptId });
    }

    if (method === 'DELETE') {
      if (url.searchParams.get('all') === '1') {
        await env.DB.batch([
          env.DB.prepare(
            'DELETE FROM attempt_answers WHERE attempt_id IN (SELECT id FROM attempts WHERE user_id = ?)',
          ).bind(userId),
          env.DB.prepare('DELETE FROM attempts WHERE user_id = ?').bind(userId),
        ]);
        return jsonResponse({ ok: true, cleared: true });
      }
      const attemptId = (url.searchParams.get('id') || '').trim();
      if (!attemptId) return jsonResponse({ error: 'Missing id' }, 400);
      const existing = await env.DB.prepare('SELECT user_id FROM attempts WHERE id = ?')
        .bind(attemptId)
        .first();
      if (!existing) return jsonResponse({ ok: true, deleted: false });
      if (existing.user_id !== userId && !isAdminUser(authUser)) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM attempt_answers WHERE attempt_id = ?').bind(attemptId),
        env.DB.prepare('DELETE FROM attempts WHERE id = ?').bind(attemptId),
      ]);
      return jsonResponse({ ok: true, deleted: attemptId });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 7. /api/cf/follows (GET, POST, DELETE) ---
  if (subPath === '/follows') {
    return await handleCfFollows(request, env, url, userId, method);
  }

  // --- 8. /api/cf/reports (GET, POST, PATCH) ---
  if (subPath === '/reports') {
    return await handleCfReports(request, env, url, userId, authUser, method);
  }

  // --- 9. /api/cf/orders (GET, POST, PATCH) ---
  if (subPath === '/orders') {
    return await handleCfOrders(request, env, ctx, url, userId, authUser, method);
  }

  // --- 10. /api/cf/ai-settings (GET, PUT/POST) ---
  if (subPath === '/ai-settings') {
    if (method === 'GET') {
      const row = await env.DB.prepare(
        'SELECT gemini_api_key, updated_at FROM user_ai_settings WHERE user_id = ?',
      )
        .bind(userId)
        .first();
      return jsonResponse({
        gemini_api_key: row ? String(row.gemini_api_key ?? '') : null,
        updated_at: row?.updated_at ?? null,
      });
    }
    if (method === 'PUT' || method === 'POST') {
      const body = await readJsonBodySafe(request);
      const key = typeof body?.gemini_api_key === 'string' ? body.gemini_api_key.trim() : '';
      const updatedAt = new Date().toISOString();
      await env.DB.prepare(
        'INSERT OR REPLACE INTO user_ai_settings (user_id, gemini_api_key, updated_at) VALUES (?, ?, ?)',
      )
        .bind(userId, key, updatedAt)
        .run();
      return jsonResponse({ ok: true, updated_at: updatedAt });
    }
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 11. /api/cf/friend-stats (GET) ---
  if (subPath === '/friend-stats') {
    if (method !== 'GET') return jsonResponse({ error: 'Method not allowed' }, 405);
    return await handleCfFriendStats(env, url, userId);
  }

  // --- 12. /api/cf/messages (GET, POST, PATCH) ---
  if (subPath === '/messages') {
    return await handleCfMessages(request, env, ctx, url, userId, method);
  }

  // --- 13. /api/cf/content (GET, POST, PATCH, DELETE) ---
  if (subPath === '/content') {
    return await handleCfContent(request, env, ctx, url, userId, authUser, method);
  }

  // --- 14. /api/cf/media/* (POST upload, GET view/signed-url, DELETE) ---
  if (subPath === '/media' || subPath.startsWith('/media/')) {
    return await handleCfMedia(request, env, url, subPath, userId, authUser, method);
  }

  // --- 14b. /api/cf/tts/listening (POST generate & deduplicate R2 MP3 audio) ---
  if (subPath === '/tts/listening') {
    return await handleListeningTtsRequest(request, env, userId);
  }

  // --- 15. /api/cf/ai/generate-quiz (POST) ---
  if (subPath === '/ai/generate-quiz') {
    return await handleCfGenerateQuiz(request, env, userId);
  }

  // --- 15b. /api/cf/ai-image (POST generate option illustration via Cloudflare Workers AI / Azure FLUX.2 + store to R2) ---
  if (subPath === '/ai-image') {
    return await handleCfAiImage(request, env, userId, method, hasPremiumAiAccess(authUser, env));
  }

  // --- 15c. /api/cf/ai-generate (POST Azure Microsoft Foundry multi-model text router) ---
  if (subPath === '/ai-generate') {
    return await handleCfAiGenerate(request, env, userId, authUser, method);
  }

  // --- 16. /api/cf/semantic-recommend (POST, JWT required) ---
  if (subPath === '/semantic-recommend') {
    if (method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
    return await handleSemanticRecommend(request, env);
  }

  return jsonResponse({ error: 'Unknown /api/cf route' }, 404);
}
