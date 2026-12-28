import { isAdminUser } from '../lib/auth.js';
import { DEFAULT_SUPABASE_ORIGIN, buildSupabaseHeaders } from '../lib/constants.js';
import { jsonResponse, readJsonBodySafe } from '../lib/http.js';
import { insertD1Notification, pushRealtimeEvent, resolveAdminUserIdsForD1 } from '../lib/notifications.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

function generateOrderCodeD1() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `MUA-${suffix}`;
}

export async function handleCfOrders(request, env, ctx, url, userId, authUser, method) {
  const isAdm = isAdminUser(authUser);

  if (method === 'GET') {
    const action = (url.searchParams.get('action') || 'my_unlocks').trim();

    if (action === 'my_unlocks') {
      const { results } = await env.DB.prepare(
        'SELECT collection_id FROM collection_unlocks WHERE user_id = ?',
      )
        .bind(userId)
        .all();
      return jsonResponse({
        unlockedIds: (results ?? []).map((r) => String(r.collection_id)),
      });
    }

    if (action === 'check_unlock') {
      const colId = (url.searchParams.get('collection_id') || '').trim();
      if (!colId) return jsonResponse({ error: 'Missing collection_id' }, 400);
      const row = await env.DB.prepare(
        'SELECT collection_id FROM collection_unlocks WHERE collection_id = ? AND user_id = ? LIMIT 1',
      )
        .bind(colId, userId)
        .first();
      return jsonResponse({ unlocked: Boolean(row?.collection_id) });
    }

    if (action === 'admin_orders') {
      if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);
      const { results } = await env.DB.prepare(
        `SELECT o.*, c.title AS collection_title, c.price_vnd AS collection_price_vnd,
                COALESCE(NULLIF(TRIM(pr.full_name), ''), NULLIF(TRIM(pp.full_name), ''), 'Thành viên') AS buyer_name,
                COALESCE(pr.student_class, pp.student_class, '') AS buyer_class,
                COALESCE(pr.avatar_url, pp.avatar_url, '') AS buyer_avatar_url
         FROM collection_orders o
         INNER JOIN quiz_collections c ON c.id = o.collection_id
         LEFT JOIN profiles pr ON pr.id = o.user_id
         LEFT JOIN profiles_public pp ON pp.id = o.user_id
         ORDER BY
           CASE WHEN o.status = 'pending' THEN 0 WHEN o.status = 'paid' THEN 1 ELSE 2 END,
           o.buyer_confirmed_at DESC,
           o.created_at DESC`,
      ).all();
      const orders = (results ?? []).map((r) => ({
        ...r,
        buyer_email: '',
        collection_price_vnd: Number(r.collection_price_vnd ?? 0),
        amount_vnd: Number(r.amount_vnd ?? 0),
      }));
      return jsonResponse({ orders });
    }

    if (action === 'admin_unlocks') {
      if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);
      const { results } = await env.DB.prepare(
        `SELECT u.collection_id, c.title AS collection_title, u.user_id,
                COALESCE(NULLIF(TRIM(pr.full_name), ''), NULLIF(TRIM(pp.full_name), ''), 'Thành viên') AS buyer_name,
                u.order_id, u.unlocked_at
         FROM collection_unlocks u
         INNER JOIN quiz_collections c ON c.id = u.collection_id
         LEFT JOIN profiles pr ON pr.id = u.user_id
         LEFT JOIN profiles_public pp ON pp.id = u.user_id
         ORDER BY u.unlocked_at DESC`,
      ).all();
      const unlocks = (results ?? []).map((r) => ({
        ...r,
        buyer_email: '',
      }));
      return jsonResponse({ unlocks });
    }

    return jsonResponse({ error: 'Invalid orders action' }, 400);
  }

  if (method === 'POST') {
    const body = await readJsonBodySafe(request);
    const action = typeof body?.action === 'string' ? body.action.trim() : 'create_or_reuse';

    if (action !== 'admin_grant_unlock') {
      const rl = await checkKvRateLimit(env, {
        scope: 'orders',
        key: userId,
        limit: 10,
        windowSeconds: 600,
        message: 'Bạn tạo đơn quá nhanh. Vui lòng thử lại sau ít phút.',
      });
      if (!rl.allowed) return rateLimitResponse(rl);
    }

    if (action === 'admin_grant_unlock') {
      if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const collectionId = typeof body?.collection_id === 'string' ? body.collection_id.trim() : '';
      if (!email || !collectionId) {
        return jsonResponse({ error: 'Missing email or collection_id' }, 400);
      }
      const supaKey = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!supaKey) {
        return jsonResponse({ error: 'Missing SUPABASE_SERVICE_ROLE_KEY for email lookup' }, 500);
      }
      const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');
      const uRes = await fetch(
        `${supabaseOrigin}/auth/v1/admin/users?email=${encodeURIComponent(email)}`,
        { headers: buildSupabaseHeaders(supaKey) },
      );
      if (!uRes.ok) {
        return jsonResponse({ error: 'Không thể tra cứu tài khoản qua email' }, 502);
      }
      const uJson = await uRes.json();
      const targetUser = (Array.isArray(uJson?.users) ? uJson.users : []).find(
        (u) => String(u?.email || '').trim().toLowerCase() === email,
      );
      if (!targetUser?.id) {
        return jsonResponse({ error: `Không tìm thấy tài khoản nào với email: ${email}` }, 404);
      }
      const targetUserId = String(targetUser.id);
      const already = await env.DB.prepare(
        'SELECT 1 AS ok FROM collection_unlocks WHERE collection_id = ? AND user_id = ? LIMIT 1',
      )
        .bind(collectionId, targetUserId)
        .first();
      if (!already) {
        await env.DB.prepare(
          'INSERT OR IGNORE INTO collection_unlocks (collection_id, user_id, order_id, unlocked_at) VALUES (?, ?, NULL, ?)',
        )
          .bind(collectionId, targetUserId, new Date().toISOString())
          .run();
        const col = await env.DB.prepare('SELECT title FROM quiz_collections WHERE id = ?')
          .bind(collectionId)
          .first();
        await insertD1Notification(env, {
          targetUserId,
          type: 'collection_unlocked',
          metadata: {
            collection_id: collectionId,
            collection_title: col?.title || 'Tuyển tập bộ đề',
          },
        }, ctx);
        pushRealtimeEvent(
          env,
          { userIds: [targetUserId] },
          {
            type: 'order_update',
            event: 'UPDATE',
            order: {
              id: null,
              collection_id: collectionId,
              user_id: targetUserId,
              status: 'paid',
            },
          },
          ctx,
        );
      }
      const prof = await env.DB.prepare('SELECT full_name FROM profiles WHERE id = ?')
        .bind(targetUserId)
        .first();
      return jsonResponse({
        ok: true,
        user_id: targetUserId,
        buyer_email: targetUser.email,
        buyer_name: prof?.full_name?.trim() || targetUser.email,
        already_unlocked: Boolean(already?.ok),
      });
    }

    const collectionId = typeof body?.collection_id === 'string' ? body.collection_id.trim() : '';
    if (!collectionId) return jsonResponse({ error: 'Missing collection_id' }, 400);
    const col = await env.DB.prepare('SELECT id, title, price_vnd FROM quiz_collections WHERE id = ?')
      .bind(collectionId)
      .first();
    if (!col) return jsonResponse({ error: 'Không tìm thấy tuyển tập.' }, 404);
    const freshPriceVnd = Math.max(0, Math.round(Number(col.price_vnd ?? 0)));
    if (freshPriceVnd <= 0) {
      return jsonResponse(
        { error: 'Tuyển tập này vừa được chuyển sang miễn phí. Vui lòng tải lại để làm bài ngay!' },
        400,
      );
    }

    const existing = await env.DB.prepare(
      `SELECT id, collection_id, user_id, order_code, amount_vnd, status, buyer_confirmed_at, activated_at, created_at
       FROM collection_orders
       WHERE user_id = ? AND collection_id = ? AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(userId, collectionId)
      .first();

    if (existing && Number(existing.amount_vnd) === freshPriceVnd) {
      return jsonResponse({ order: existing });
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const orderId = crypto.randomUUID();
      const orderCode = generateOrderCodeD1();
      const nowIso = new Date().toISOString();
      try {
        await env.DB.prepare(
          `INSERT INTO collection_orders (id, collection_id, user_id, order_code, amount_vnd, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
        )
          .bind(orderId, collectionId, userId, orderCode, freshPriceVnd, nowIso)
          .run();
        const created = await env.DB.prepare('SELECT * FROM collection_orders WHERE id = ?')
          .bind(orderId)
          .first();
        return jsonResponse({ order: created }, 201);
      } catch {
        // retry on order_code collision
      }
    }
    return jsonResponse({ error: 'Không thể tạo mã đơn duy nhất. Vui lòng thử lại.' }, 500);
  }

  if (method === 'PATCH') {
    const body = await readJsonBodySafe(request);
    const action = typeof body?.action === 'string' ? body.action.trim() : '';
    const orderId = typeof body?.order_id === 'string' ? body.order_id.trim() : '';
    if (!orderId) return jsonResponse({ error: 'Missing order_id' }, 400);

    if (action === 'buyer_confirm') {
      const nowIso = new Date().toISOString();
      const existing = await env.DB.prepare(
        "SELECT * FROM collection_orders WHERE id = ? AND user_id = ? AND status = 'pending'",
      )
        .bind(orderId, userId)
        .first();
      if (!existing) return jsonResponse({ error: 'Không tìm thấy đơn chờ thanh toán.' }, 404);
      await env.DB.prepare('UPDATE collection_orders SET buyer_confirmed_at = ? WHERE id = ?')
        .bind(nowIso, orderId)
        .run();
      const col = await env.DB.prepare('SELECT title FROM quiz_collections WHERE id = ?')
        .bind(existing.collection_id)
        .first();
      const adminIds = await resolveAdminUserIdsForD1(env);
      await Promise.all(
        adminIds.map((aid) =>
          insertD1Notification(env, {
            targetUserId: aid,
            actorId: userId,
            type: 'collection_order_pending',
            metadata: {
              order_id: existing.id,
              order_code: existing.order_code,
              amount_vnd: Number(existing.amount_vnd ?? 0),
              collection_id: existing.collection_id,
              collection_title: col?.title || 'Tuyển tập bộ đề',
            },
          }),
        ),
      );
      const updated = await env.DB.prepare('SELECT * FROM collection_orders WHERE id = ?')
        .bind(orderId)
        .first();
      return jsonResponse({ order: updated });
    }

    if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);

    if (action === 'admin_activate') {
      const existing = await env.DB.prepare('SELECT * FROM collection_orders WHERE id = ?')
        .bind(orderId)
        .first();
      if (!existing) return jsonResponse({ error: 'Order not found' }, 404);
      const nowIso = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE collection_orders SET status = 'paid', activated_by = ?, activated_at = ? WHERE id = ? AND status = 'pending'",
        ).bind(userId, nowIso, orderId),
        env.DB.prepare(
          `INSERT INTO collection_unlocks (collection_id, user_id, order_id, unlocked_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(collection_id, user_id) DO UPDATE SET order_id = excluded.order_id`,
        ).bind(existing.collection_id, existing.user_id, orderId, nowIso),
      ]);
      const col = await env.DB.prepare('SELECT title FROM quiz_collections WHERE id = ?')
        .bind(existing.collection_id)
        .first();
      await insertD1Notification(env, {
        targetUserId: existing.user_id,
        type: 'collection_unlocked',
        metadata: {
          collection_id: existing.collection_id,
          collection_title: col?.title || 'Tuyển tập bộ đề',
          order_id: orderId,
        },
      }, ctx);
      pushRealtimeEvent(
        env,
        { userIds: [existing.user_id] },
        {
          type: 'order_update',
          event: 'UPDATE',
          order: {
            id: orderId,
            collection_id: existing.collection_id,
            user_id: existing.user_id,
            status: 'paid',
          },
        },
        ctx,
      );
      return jsonResponse({ ok: true });
    }

    if (action === 'admin_cancel') {
      await env.DB.prepare(
        "UPDATE collection_orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'",
      )
        .bind(orderId)
        .run();
      return jsonResponse({ ok: true });
    }

    if (action === 'admin_restore') {
      await env.DB.prepare(
        "UPDATE collection_orders SET status = 'pending' WHERE id = ? AND status = 'cancelled'",
      )
        .bind(orderId)
        .run();
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Invalid action' }, 400);
  }

  return jsonResponse({ error: 'Method not allowed' }, 405);
}
