import { APP_ADMIN_EMAILS, DEFAULT_SUPABASE_ORIGIN, buildSupabaseHeaders } from './constants.js';

export async function resolveAdminUserIdsForD1(env) {
  const configured = String(env.ADMIN_USER_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (configured.length > 0) return configured;

  const supaKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supaKey) return [];
  const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');
  const out = [];
  for (const email of APP_ADMIN_EMAILS) {
    try {
      const res = await fetch(
        `${supabaseOrigin}/auth/v1/admin/users?email=${encodeURIComponent(email)}`,
        { headers: buildSupabaseHeaders(supaKey) },
      );
      if (!res.ok) continue;
      const json = await res.json();
      const users = Array.isArray(json?.users) ? json.users : [];
      const found = users.find((u) => String(u?.email || '').trim().toLowerCase() === email);
      if (found?.id) out.push(String(found.id));
    } catch {
      // ignore transient admin lookup failure
    }
  }
  return out;
}

export async function pushRealtimeEvent(env, { userIds = [], broadcastDonations = false } = {}, event, ctx = null) {
  if (!env?.REALTIME_HUB || !event) return;
  const run = async () => {
    try {
      const cleanUserIds = Array.isArray(userIds)
        ? Array.from(new Set(userIds.filter((x) => typeof x === 'string' && x.trim())))
        : [];
      if (cleanUserIds.length === 0 && !broadcastDonations) return;
      const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
      await stub.fetch('https://do.internal/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userIds: cleanUserIds,
          broadcastDonations: Boolean(broadcastDonations),
          event,
        }),
      });
    } catch {
      // non-fatal realtime push failure
    }
  };
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(run());
  } else {
    await run();
  }
}

export async function insertD1Notification(
  env,
  { targetUserId, actorId = null, type, quizId = null, metadata = {} },
  ctx = null,
) {
  if (!env.DB || !targetUserId) return;
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const metaObj = metadata ?? {};
  try {
    await env.DB.prepare(
      `INSERT INTO notifications (id, user_id, actor_id, type, quiz_id, metadata, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    )
      .bind(
        id,
        targetUserId,
        actorId,
        type,
        quizId,
        JSON.stringify(metaObj),
        createdAt,
      )
      .run();

    let actor = null;
    if (actorId && env.REALTIME_HUB) {
      try {
        const actorRow = await env.DB.prepare(
          `SELECT COALESCE(pr.id, pp.id) AS id,
                  COALESCE(pr.full_name, pp.full_name) AS full_name,
                  COALESCE(pr.avatar_url, pp.avatar_url) AS avatar_url,
                  pr.last_seen_at AS last_seen_at,
                  pr.show_active_status AS show_active_status
           FROM (SELECT ? AS uid) u
           LEFT JOIN profiles pr ON pr.id = u.uid
           LEFT JOIN profiles_public pp ON pp.id = u.uid`,
        )
          .bind(actorId)
          .first();
        if (actorRow?.id) {
          actor = {
            id: String(actorRow.id),
            full_name: actorRow.full_name || '',
            avatar_url: actorRow.avatar_url || '',
            last_seen_at: actorRow.last_seen_at ?? null,
            show_active_status:
              actorRow.show_active_status === null || actorRow.show_active_status === undefined
                ? true
                : Boolean(actorRow.show_active_status),
          };
        }
      } catch {
        // ignore optional actor enrichment error
      }
    }

    await pushRealtimeEvent(
      env,
      { userIds: [targetUserId] },
      {
        type: 'notification',
        event: 'INSERT',
        notification: {
          id,
          user_id: targetUserId,
          actor_id: actorId,
          type,
          quiz_id: quizId,
          metadata: metaObj,
          is_read: false,
          created_at: createdAt,
          actor,
        },
      },
      ctx,
    );
  } catch {
    // non-fatal
  }
}
