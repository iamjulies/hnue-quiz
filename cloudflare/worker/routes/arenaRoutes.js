import { cleanupExpiredArenaPublicRooms, ensureArenaPublicRoomsTable } from '../lib/arenaHelpers.js';
import { verifySupabaseJwt, verifySupabaseJwtToken } from '../lib/auth.js';
import { isBridgedEnglishWorkerCourseCode, resolveWorkerCourseStudyTrack } from '../lib/d1Helpers.js';
import { jsonResponse, withCors } from '../lib/http.js';

export async function handleRealtimeWsRoute(request, env, url) {
  // 3c-3. WebSocket Realtime Hub (/api/cf/ws?token=<jwt>)
  if (url.pathname === '/api/cf/ws') {
    if (!env.REALTIME_HUB) {
      return jsonResponse({ error: 'REALTIME_HUB Durable Object binding missing' }, 500);
    }
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') {
      return jsonResponse({ error: 'Expected WebSocket upgrade' }, 426);
    }
    const authHeader = request.headers.get('authorization') || '';
    const queryToken = url.searchParams.get('token') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken.trim();
    const authUser = await verifySupabaseJwtToken(token, env);
    if (!authUser) {
      return jsonResponse({ error: 'Unauthorized: invalid or missing Supabase JWT' }, 401);
    }
    const headers = new Headers(request.headers);
    headers.set('x-ws-user-id', authUser.userId);
    headers.set('x-public-origin', url.origin);
    const hubStub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
    return await hubStub.fetch(new Request('https://do.internal/ws', { headers }));
  }
  return null;
}

export async function handleArenaPublicRoute(request, env, url) {
  // 3c-5b. Public Active Arena Rooms Directory (GET /api/cf/arena/public)
  if (url.pathname === '/api/cf/arena/public' && (request.method === 'GET' || request.method === 'HEAD')) {
    if (!env.DB) {
      return jsonResponse({ rooms: [], serverNowMs: Date.now() }, 200, { 'Cache-Control': 'no-store' });
    }
    try {
      await ensureArenaPublicRoomsTable(env);
      await cleanupExpiredArenaPublicRooms(env);
      const cutoffMs = Date.now() - 2 * 60 * 60 * 1000;
      const reqTrackRaw = (url.searchParams.get('track') || '').trim().toLowerCase();
      const reqTrackFilter =
        reqTrackRaw === 'thpt' || reqTrackRaw === 'university' || reqTrackRaw === 'english'
          ? reqTrackRaw
          : null;

      const { results } = await env.DB.prepare(
        `SELECT room_code, quiz_id, quiz_title, course_code, course_name, study_track, host_name,
                mode, status, current_index, question_count, player_count,
                guest_allowed, allow_late_join, enable_power_ups,
                question_ends_at_ms, race_ends_at_ms, updated_at_ms
         FROM arena_public_rooms
         WHERE status != 'finished' AND updated_at_ms >= ?
         ORDER BY CASE WHEN status = 'lobby' THEN 0 ELSE 1 END ASC, player_count DESC, updated_at_ms DESC
         LIMIT 40`,
      )
        .bind(cutoffMs)
        .all();

      const rooms = (results ?? [])
        .map((r) => {
          const inferredTrack =
            r.study_track === 'thpt' || r.study_track === 'english' || r.study_track === 'university'
              ? r.study_track
              : resolveWorkerCourseStudyTrack({ code: r.course_code });
          return {
            roomCode: String(r.room_code),
            quizId: String(r.quiz_id),
            quizTitle: String(r.quiz_title),
            courseCode: String(r.course_code || ''),
            courseName: String(r.course_name || ''),
            studyTrack: inferredTrack,
            hostName: String(r.host_name || 'Chủ phòng'),
            mode: r.mode === 'race' ? 'race' : 'kahoot',
            status: String(r.status || 'lobby'),
            currentIndex: Number(r.current_index ?? 0),
            questionCount: Number(r.question_count ?? 0),
            playerCount: Number(r.player_count ?? 0),
            guestAllowed: Number(r.guest_allowed ?? 1) !== 0,
            allowLateJoin: Number(r.allow_late_join ?? 1) !== 0,
            enablePowerUps: Number(r.enable_power_ups ?? 1) !== 0,
            questionEndsAtMs: Number(r.question_ends_at_ms ?? 0),
            raceEndsAtMs: Number(r.race_ends_at_ms ?? 0),
            updatedAtMs: Number(r.updated_at_ms ?? 0),
          };
        })
        .filter((room) => {
          if (!reqTrackFilter) return true;
          if (reqTrackFilter === 'english' && isBridgedEnglishWorkerCourseCode(room.courseCode)) {
            return true;
          }
          return room.studyTrack === reqTrackFilter;
        });

      return jsonResponse({ rooms, serverNowMs: Date.now() }, 200, { 'Cache-Control': 'no-store' });
    } catch (err) {
      return jsonResponse({ error: String(err), rooms: [], serverNowMs: Date.now() }, 500);
    }
  }
  return null;
}

export async function handleArenaWsRoute(request, env, url) {
  // 3c-6. Arena Live Room Lobby & WebSocket (/api/cf/arena/:code & /api/cf/arena/:code/ws)
  const arenaWsMatch = url.pathname.match(/^\/api\/cf\/arena\/([A-Za-z0-9]{6})\/ws$/);
  if (arenaWsMatch) {
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') {
      return jsonResponse({ error: 'Expected WebSocket upgrade' }, 426);
    }
    if (!env.QUIZ_ROOM) {
      return jsonResponse({ error: 'QUIZ_ROOM Durable Object binding missing' }, 500);
    }
    const roomCode = arenaWsMatch[1].toUpperCase();
    const tokenParam = url.searchParams.get('token') || '';
    const authUser = tokenParam
      ? await verifySupabaseJwtToken(tokenParam, env)
      : await verifySupabaseJwt(request, env);

    const headers = new Headers(request.headers);
    headers.delete('x-arena-user-id');
    headers.delete('x-arena-user-name');
    headers.delete('x-arena-avatar');
    headers.delete('x-arena-guest-id');

    if (authUser?.userId) {
      let profileName = authUser.email ? authUser.email.split('@')[0] : 'Thành viên';
      let profileAvatar = '';
      if (env.DB) {
        try {
          const pRow = await env.DB.prepare(
            'SELECT full_name, avatar_url FROM profiles WHERE id = ?',
          )
            .bind(authUser.userId)
            .first();
          if (pRow?.full_name) profileName = String(pRow.full_name).trim();
          if (pRow?.avatar_url) profileAvatar = String(pRow.avatar_url).trim();
        } catch {
          // non-fatal profile lookup fallback
        }
      }
      headers.set('x-arena-user-id', authUser.userId);
      headers.set('x-arena-user-name', encodeURIComponent(profileName.slice(0, 48)));
      if (profileAvatar) headers.set('x-arena-avatar', profileAvatar.slice(0, 400));
    } else {
      const guestName = String(url.searchParams.get('name') || 'Khách')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 32);
      const guestId = String(url.searchParams.get('guestId') || '')
        .replace(/[^A-Za-z0-9_-]/g, '')
        .slice(0, 48);
      if (guestName) headers.set('x-arena-user-name', encodeURIComponent(guestName));
      if (guestId) headers.set('x-arena-guest-id', guestId);
    }

    const stub = env.QUIZ_ROOM.get(env.QUIZ_ROOM.idFromName(roomCode));
    return await stub.fetch(new Request('https://do.internal/ws', { headers }));
  }
  return null;
}

export async function handleArenaStateRoute(request, env, url) {
  const arenaStateMatch = url.pathname.match(/^\/api\/cf\/arena\/([A-Za-z0-9]{6})$/);
  if (arenaStateMatch && (request.method === 'GET' || request.method === 'HEAD')) {
    if (!env.QUIZ_ROOM) {
      return jsonResponse({ error: 'QUIZ_ROOM Durable Object binding missing' }, 500);
    }
    const roomCode = arenaStateMatch[1].toUpperCase();
    const stub = env.QUIZ_ROOM.get(env.QUIZ_ROOM.idFromName(roomCode));
    const doRes = await stub.fetch(new Request('https://do.internal/state'));
    if (!doRes.ok) {
      return jsonResponse({ error: 'Phòng không tồn tại hoặc đã kết thúc' }, doRes.status);
    }
    return withCors(doRes, { 'Cache-Control': 'no-store' });
  }
  return null;
}
