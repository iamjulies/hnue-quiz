import { jsonResponse, readJsonBodySafe } from '../lib/http.js';
import { insertD1Notification } from '../lib/notifications.js';

export async function handleCfFollows(request, env, url, userId, method) {
  if (method === 'GET') {
    const targetUserId = (url.searchParams.get('user_id') || userId).trim();
    const mode = (url.searchParams.get('mode') || 'full').toLowerCase();

    if (mode === 'ids') {
      const [{ results: followingRows }, { results: followerRows }] = await Promise.all([
        env.DB.prepare('SELECT following_id FROM user_follows WHERE follower_id = ?')
          .bind(targetUserId)
          .all(),
        env.DB.prepare('SELECT follower_id FROM user_follows WHERE following_id = ?')
          .bind(targetUserId)
          .all(),
      ]);
      return jsonResponse({
        followingIds: (followingRows ?? []).map((r) => r.following_id),
        followerIds: (followerRows ?? []).map((r) => r.follower_id),
      });
    }

    if (mode === 'counts') {
      const [fwersRow, fwingRow, isFwingRow, targetFwsRow] = await Promise.all([
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?')
          .bind(targetUserId)
          .first(),
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?')
          .bind(targetUserId)
          .first(),
        targetUserId !== userId
          ? env.DB.prepare(
              'SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
            )
              .bind(userId, targetUserId)
              .first()
          : Promise.resolve(null),
        targetUserId !== userId
          ? env.DB.prepare(
              'SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
            )
              .bind(targetUserId, userId)
              .first()
          : Promise.resolve(null),
      ]);
      return jsonResponse({
        followersCount: Number(fwersRow?.cnt ?? 0),
        followingCount: Number(fwingRow?.cnt ?? 0),
        isFollowing: Boolean(isFwingRow?.ok),
        targetFollowsMe: Boolean(targetFwsRow?.ok),
      });
    }

    const [{ results: fwersRows }, { results: fwingRows }, myFwingRes] = await Promise.all([
      env.DB.prepare(
        `SELECT uf.follower_id AS uid, uf.created_at,
                COALESCE(pr.full_name, pp.full_name, '') AS full_name,
                COALESCE(pr.avatar_url, pp.avatar_url, '') AS avatar_url,
                COALESCE(pr.school, pp.school, '') AS school,
                COALESCE(pr.faculty, '') AS faculty,
                COALESCE(pr.student_class, pp.student_class, '') AS student_class,
                pr.last_seen_at, pr.show_active_status
         FROM user_follows uf
         LEFT JOIN profiles pr ON pr.id = uf.follower_id
         LEFT JOIN profiles_public pp ON pp.id = uf.follower_id
         WHERE uf.following_id = ?
         ORDER BY uf.created_at DESC`,
      )
        .bind(targetUserId)
        .all(),
      env.DB.prepare(
        `SELECT uf.following_id AS uid, uf.created_at,
                COALESCE(pr.full_name, pp.full_name, '') AS full_name,
                COALESCE(pr.avatar_url, pp.avatar_url, '') AS avatar_url,
                COALESCE(pr.school, pp.school, '') AS school,
                COALESCE(pr.faculty, '') AS faculty,
                COALESCE(pr.student_class, pp.student_class, '') AS student_class,
                pr.last_seen_at, pr.show_active_status
         FROM user_follows uf
         LEFT JOIN profiles pr ON pr.id = uf.following_id
         LEFT JOIN profiles_public pp ON pp.id = uf.following_id
         WHERE uf.follower_id = ?
         ORDER BY uf.created_at DESC`,
      )
        .bind(targetUserId)
        .all(),
      targetUserId !== userId
        ? env.DB.prepare('SELECT following_id FROM user_follows WHERE follower_id = ?')
            .bind(userId)
            .all()
        : Promise.resolve({ results: null }),
    ]);

    const mapMember = (r) => ({
      id: r.uid,
      full_name: r.full_name || 'Thành viên',
      avatar_url: r.avatar_url || '',
      school: r.school || '',
      faculty: r.faculty || '',
      student_class: r.student_class || '',
      last_seen_at: r.last_seen_at ?? null,
      show_active_status: r.show_active_status === null || r.show_active_status === undefined ? true : Boolean(r.show_active_status),
    });

    const followers = (fwersRows ?? []).map(mapMember);
    const following = (fwingRows ?? []).map(mapMember);
    const myFollowingIds =
      targetUserId === userId
        ? following.map((m) => m.id)
        : (myFwingRes?.results ?? []).map((r) => r.following_id);

    return jsonResponse({ followers, following, myFollowingIds });
  }

  if (method === 'POST') {
    const body = await readJsonBodySafe(request);
    const followingId = typeof body?.following_id === 'string' ? body.following_id.trim() : '';
    if (!followingId || followingId === userId) {
      return jsonResponse({ error: 'Invalid following_id' }, 400);
    }
    const existing = await env.DB.prepare(
      'SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
    )
      .bind(userId, followingId)
      .first();

    if (!existing) {
      await env.DB.prepare(
        'INSERT OR IGNORE INTO user_follows (follower_id, following_id, created_at) VALUES (?, ?, ?)',
      )
        .bind(userId, followingId, new Date().toISOString())
        .run();

      const mutualRow = await env.DB.prepare(
        'SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
      )
        .bind(followingId, userId)
        .first();
      await insertD1Notification(env, {
        targetUserId: followingId,
        actorId: userId,
        type: 'new_follower',
        metadata: { is_mutual: Boolean(mutualRow?.ok) },
      });
    }
    return jsonResponse({ ok: true, following_id: followingId });
  }

  if (method === 'DELETE') {
    const body = await readJsonBodySafe(request);
    const followingId = (url.searchParams.get('following_id') || body?.following_id || '').trim();
    if (!followingId) return jsonResponse({ error: 'Missing following_id' }, 400);
    await env.DB.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?')
      .bind(userId, followingId)
      .run();
    return jsonResponse({ ok: true, unfollowed: followingId });
  }

  return jsonResponse({ error: 'Method not allowed' }, 405);
}
