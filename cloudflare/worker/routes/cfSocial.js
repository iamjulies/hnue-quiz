import { jsonResponse, readJsonBodySafe } from '../lib/http.js';
import { insertD1Notification, pushRealtimeEvent } from '../lib/notifications.js';

export async function handleCfFriendStats(env, url, viewerId) {
  const targetUserId = (url.searchParams.get('target_user_id') || '').trim();
  if (!targetUserId) return jsonResponse({ allowed: false });

  if (targetUserId !== viewerId) {
    const [f1, f2] = await Promise.all([
      env.DB.prepare('SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1')
        .bind(viewerId, targetUserId)
        .first(),
      env.DB.prepare('SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1')
        .bind(targetUserId, viewerId)
        .first(),
    ]);
    if (!f1?.ok || !f2?.ok) {
      return jsonResponse({ allowed: false });
    }
  }

  const rawTrack = (url.searchParams.get('track') || '').trim().toLowerCase();
  const trackFilter = rawTrack === 'thpt' || rawTrack === 'university' ? rawTrack : null;

  const { results } = await env.DB.prepare(
    `SELECT a.id, a.quiz_id, a.mode, a.score, a.correct_count, a.total_questions, a.duration_seconds, a.completed_at,
            qz.title AS qz_title, qz.visibility AS qz_visibility,
            c.id AS c_id, c.code AS c_code, c.name AS c_name, c.school AS c_school
     FROM attempts a
     LEFT JOIN quizzes qz ON qz.id = a.quiz_id
     LEFT JOIN courses c ON c.id = qz.course_id
     WHERE a.user_id = ?
     ORDER BY a.completed_at DESC`,
  )
    .bind(targetUserId)
    .all();

  const rows = (results ?? []).filter((r) => {
    if (!trackFilter) return true;
    const isThptRow =
      String(r.c_school || '').trim() === 'Ôn thi THPT Quốc gia' ||
      String(r.c_code || '').trim().toUpperCase().startsWith('THPT-');
    return trackFilter === 'thpt' ? isThptRow : !isThptRow;
  });
  let examCount = 0;
  let studyCount = 0;
  let mistakesCount = 0;
  let scoreSum = 0;
  let bestScore = 0;
  let totalCorrect = 0;
  let totalQuestions = 0;
  let totalDurationSec = 0;
  const courseMap = new Map();

  for (const r of rows) {
    const s = Number(r.score ?? 0) || 0;
    const cc = Number(r.correct_count ?? 0) || 0;
    const tq = Number(r.total_questions ?? 0) || 0;
    const dur = Number(r.duration_seconds ?? 0) || 0;
    if (r.mode === 'exam') examCount += 1;
    else if (r.mode === 'study') studyCount += 1;
    else if (r.mode === 'mistakes') mistakesCount += 1;
    scoreSum += s;
    if (s > bestScore) bestScore = s;
    totalCorrect += cc;
    totalQuestions += tq;
    totalDurationSec += dur;

    const cKey = r.c_id || 'other';
    const cur = courseMap.get(cKey) ?? {
      key: cKey,
      code: r.c_code || 'CHUNG',
      name: r.c_name || 'Học phần khác',
      count: 0,
      scoreSum: 0,
      best: 0,
      correct: 0,
      totalQ: 0,
    };
    cur.count += 1;
    cur.scoreSum += s;
    if (s > cur.best) cur.best = s;
    cur.correct += cc;
    cur.totalQ += tq;
    courseMap.set(cKey, cur);
  }

  const totalAttempts = rows.length;
  const overview = {
    totalAttempts,
    examCount,
    studyCount,
    mistakesCount,
    avgScore: totalAttempts > 0 ? Math.round((scoreSum / totalAttempts) * 100) / 100 : 0,
    bestScore: totalAttempts > 0 ? Math.round(bestScore * 100) / 100 : 0,
    totalCorrect,
    totalQuestions,
    accuracyPct: totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0,
    totalDurationSec,
  };

  const recent10 = rows
    .slice(0, 10)
    .reverse()
    .map((r) => ({
      id: r.id,
      score: Math.round((Number(r.score ?? 0) || 0) * 100) / 100,
      completed_at: r.completed_at,
      title: r.qz_visibility === 'public' ? (r.qz_title || 'Bộ đề') : 'Đề riêng tư',
    }));

  const courseStats = Array.from(courseMap.values())
    .map((cs) => ({
      key: cs.key,
      code: cs.code,
      name: cs.name,
      count: cs.count,
      avg: Math.round((cs.scoreSum / cs.count) * 100) / 100,
      best: Math.round(cs.best * 100) / 100,
      accuracy: cs.totalQ > 0 ? Math.round((cs.correct / cs.totalQ) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count || b.avg - a.avg);

  return jsonResponse({
    allowed: true,
    overview,
    recent10,
    courseStats,
  });
}

export async function handleCfMessages(request, env, ctx, url, userId, method) {
  if (method === 'GET') {
    const friendId = (url.searchParams.get('friend_id') || '').trim();
    const before = (url.searchParams.get('before') || '').trim();
    const limit = Math.min(150, Math.max(1, Number(url.searchParams.get('limit') || 60) || 60));

    if (friendId) {
      let sql = `SELECT * FROM friend_messages
                 WHERE ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))`;
      const bindings = [userId, friendId, friendId, userId];
      if (before) {
        sql += ' AND created_at < ?';
        bindings.push(before);
      }
      sql += ' ORDER BY created_at DESC LIMIT ?';
      bindings.push(limit);
      const { results } = await env.DB.prepare(sql).bind(...bindings).all();
      return jsonResponse({
        messages: (results ?? []).map((r) => ({ ...r, is_read: Boolean(r.is_read) })),
      });
    }

    const { results } = await env.DB.prepare(
      `SELECT * FROM friend_messages
       WHERE sender_id = ? OR recipient_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
      .bind(userId, userId, limit)
      .all();
    return jsonResponse({
      messages: (results ?? []).map((r) => ({ ...r, is_read: Boolean(r.is_read) })),
    });
  }

  if (method === 'POST') {
    const body = await readJsonBodySafe(request);
    const targetUserId = typeof body?.target_user_id === 'string' ? body.target_user_id.trim() : '';
    const msgCode =
      body?.msg_code !== null && body?.msg_code !== undefined ? Number(body.msg_code) : null;
    const quizId = typeof body?.quiz_id === 'string' && body.quiz_id.trim() ? body.quiz_id.trim() : null;
    const customText =
      typeof body?.custom_text === 'string' && body.custom_text.trim() ? body.custom_text.trim() : null;
    const replyToId =
      typeof body?.reply_to_id === 'string' && body.reply_to_id.trim() ? body.reply_to_id.trim() : null;

    if (!targetUserId || targetUserId === userId) {
      return jsonResponse({ error: 'Invalid target_user_id' }, 400);
    }
    if (customText && customText.length > 400) {
      return jsonResponse({ error: 'Tin nhắn vượt quá 400 ký tự' }, 400);
    }
    if (!customText && !msgCode) {
      return jsonResponse({ error: 'Missing msg_code or custom_text' }, 400);
    }

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO friend_messages (
         id, sender_id, recipient_id, msg_code, custom_text, quiz_id, reply_to_id, is_read, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    )
      .bind(id, userId, targetUserId, customText ? null : msgCode, customText, quizId, replyToId, nowIso)
      .run();

    let quizTitle = null;
    let shareCode = null;
    if (quizId) {
      const qz = await env.DB.prepare('SELECT title, share_code FROM quizzes WHERE id = ?')
        .bind(quizId)
        .first();
      if (qz) {
        quizTitle = qz.title || null;
        shareCode = qz.share_code || null;
      }
    }

    await insertD1Notification(env, {
      targetUserId,
      actorId: userId,
      type: 'friend_ping',
      quizId,
      metadata: {
        ...(customText ? { custom_text: customText } : { msg_code: msgCode }),
        ...(quizTitle ? { quiz_title: quizTitle } : {}),
        ...(shareCode ? { share_code: shareCode } : {}),
      },
    });

    const created = await env.DB.prepare('SELECT * FROM friend_messages WHERE id = ?').bind(id).first();
    const normalizedCreated = created ? { ...created, is_read: Boolean(created.is_read) } : null;
    if (normalizedCreated) {
      pushRealtimeEvent(
        env,
        { userIds: [userId, targetUserId] },
        { type: 'friend_message', event: 'INSERT', message: normalizedCreated },
        ctx,
      );
    }
    return jsonResponse({ ok: true, message: normalizedCreated }, 201);
  }

  if (method === 'PATCH') {
    const body = await readJsonBodySafe(request);
    const action = typeof body?.action === 'string' ? body.action.trim() : '';

    if (action === 'mark_read') {
      const senderId = typeof body?.sender_id === 'string' ? body.sender_id.trim() : '';
      if (!senderId) return jsonResponse({ error: 'Missing sender_id' }, 400);
      await env.DB.batch([
        env.DB.prepare(
          'UPDATE friend_messages SET is_read = 1 WHERE recipient_id = ? AND sender_id = ? AND is_read = 0',
        ).bind(userId, senderId),
        env.DB.prepare(
          "DELETE FROM notifications WHERE user_id = ? AND actor_id = ? AND type = 'friend_ping'",
        ).bind(userId, senderId),
      ]);
      pushRealtimeEvent(
        env,
        { userIds: [senderId, userId] },
        { type: 'friend_message', event: 'MARK_READ', senderId, readerId: userId },
        ctx,
      );
      return jsonResponse({ ok: true });
    }

    if (action === 'reaction') {
      const msgId = typeof body?.id === 'string' ? body.id.trim() : '';
      const reaction =
        typeof body?.reaction === 'string' && body.reaction.trim()
          ? body.reaction.trim().slice(0, 16)
          : null;
      if (!msgId) return jsonResponse({ error: 'Missing message id' }, 400);
      await env.DB.prepare('UPDATE friend_messages SET reaction = ? WHERE id = ? AND recipient_id = ?')
        .bind(reaction, msgId, userId)
        .run();
      const updated = await env.DB.prepare('SELECT * FROM friend_messages WHERE id = ? AND recipient_id = ?')
        .bind(msgId, userId)
        .first();
      if (updated) {
        pushRealtimeEvent(
          env,
          { userIds: [updated.sender_id, updated.recipient_id] },
          {
            type: 'friend_message',
            event: 'UPDATE',
            message: { ...updated, is_read: Boolean(updated.is_read) },
          },
          ctx,
        );
      }
      return jsonResponse({ ok: true });
    }

    if (action === 'recall') {
      const msgId = typeof body?.id === 'string' ? body.id.trim() : '';
      if (!msgId) return jsonResponse({ error: 'Missing message id' }, 400);
      const existing = await env.DB.prepare(
        'SELECT * FROM friend_messages WHERE id = ? AND sender_id = ? AND recalled_at IS NULL',
      )
        .bind(msgId, userId)
        .first();
      if (!existing) return jsonResponse({ error: 'Message not found or cannot be recalled' }, 404);
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        'UPDATE friend_messages SET recalled_at = ?, custom_text = NULL, quiz_id = NULL, reaction = NULL WHERE id = ? AND sender_id = ?',
      )
        .bind(nowIso, msgId, userId)
        .run();
      pushRealtimeEvent(
        env,
        { userIds: [existing.sender_id, existing.recipient_id] },
        {
          type: 'friend_message',
          event: 'UPDATE',
          message: {
            ...existing,
            recalled_at: nowIso,
            custom_text: null,
            quiz_id: null,
            reaction: null,
            is_read: Boolean(existing.is_read),
          },
        },
        ctx,
      );
      return jsonResponse({ ok: true, id: msgId, recalled_at: nowIso });
    }

    if (action === 'edit') {
      const msgId = typeof body?.id === 'string' ? body.id.trim() : '';
      const clean = typeof body?.custom_text === 'string' ? body.custom_text.trim() : '';
      if (!msgId || !clean) return jsonResponse({ error: 'Missing message id or text' }, 400);
      if (clean.length > 400) return jsonResponse({ error: 'Message text exceeds 400 characters' }, 400);
      const existing = await env.DB.prepare(
        'SELECT * FROM friend_messages WHERE id = ? AND sender_id = ? AND recalled_at IS NULL',
      )
        .bind(msgId, userId)
        .first();
      if (
        !existing ||
        existing.quiz_id ||
        /^\[sticker:[a-z0-9-]+\]$/i.test(String(existing.custom_text || ''))
      ) {
        return jsonResponse({ error: 'Message not found or cannot be edited' }, 404);
      }
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        'UPDATE friend_messages SET custom_text = ?, edited_at = ? WHERE id = ? AND sender_id = ?',
      )
        .bind(clean, nowIso, msgId, userId)
        .run();
      pushRealtimeEvent(
        env,
        { userIds: [existing.sender_id, existing.recipient_id] },
        {
          type: 'friend_message',
          event: 'UPDATE',
          message: {
            ...existing,
            custom_text: clean,
            edited_at: nowIso,
            is_read: Boolean(existing.is_read),
          },
        },
        ctx,
      );
      return jsonResponse({ ok: true, id: msgId, edited_at: nowIso, custom_text: clean });
    }

    return jsonResponse({ error: 'Invalid action' }, 400);
  }

  return jsonResponse({ error: 'Method not allowed' }, 405);
}
