import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface WebhookPayload {
  type?: string;
  table?: string;
  schema?: string;
  record?: Record<string, unknown> | null;
}

function truncateText(text: string, maxLen = 110): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3)}...`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const expectedSecret = (Deno.env.get("PUSH_WEBHOOK_SECRET") || "").trim();
    const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
    const incomingSecret = (req.headers.get("x-webhook-secret") || "").trim();
    const authHeader = (req.headers.get("authorization") || "").trim();
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const incomingBearer = bearerMatch ? bearerMatch[1].trim() : "";

    const authorized =
      (expectedSecret && incomingSecret === expectedSecret) ||
      (serviceRoleKey && incomingBearer === serviceRoleKey);

    if (!authorized) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const vapidPublicKey = (Deno.env.get("VAPID_PUBLIC_KEY") || "").trim();
    const vapidPrivateKey = (Deno.env.get("VAPID_PRIVATE_KEY") || "").trim();
    const vapidSubject = (Deno.env.get("VAPID_SUBJECT") || "mailto:admin@hnue-quiz.pages.dev").trim();

    if (!vapidPublicKey || !vapidPrivateKey) {
      return new Response(
        JSON.stringify({ error: "VAPID_PUBLIC_KEY hoặc VAPID_PRIVATE_KEY chưa được cấu hình." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Thiếu cấu hình Supabase." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const payload = (await req.json()) as WebhookPayload;
    if (payload.type !== "INSERT" || !payload.record) {
      return new Response(JSON.stringify({ ok: true, ignored: "Not an INSERT event" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const record = payload.record;
    const table = payload.table || "";

    let recipientId = "";
    let title = "HNUE Quiz";
    let body = "Bạn có thông báo mới.";
    let url = "/";
    let tag = "hnue-quiz-notif";

    if (table === "friend_messages") {
      recipientId = String(record.recipient_id || "");
      const senderId = String(record.sender_id || "");
      if (!recipientId || recipientId === senderId) {
        return new Response(JSON.stringify({ ok: true, ignored: "Invalid recipient" }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const [{ data: senderProf }, quizRes, presetRes] = await Promise.all([
        adminClient.from("profiles").select("full_name").eq("id", senderId).maybeSingle(),
        record.quiz_id
          ? adminClient.from("quizzes").select("title").eq("id", String(record.quiz_id)).maybeSingle()
          : Promise.resolve({ data: null }),
        record.msg_code !== null && record.msg_code !== undefined
          ? adminClient
              .from("preset_messages")
              .select("label")
              .eq("code", Number(record.msg_code))
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const senderName =
        (senderProf as { full_name?: string | null } | null)?.full_name?.trim() || "Bạn học";
      const quizTitle = (quizRes.data as { title?: string | null } | null)?.title?.trim() || "";
      const customText = typeof record.custom_text === "string" ? record.custom_text.trim() : "";
      const presetLabel =
        (presetRes.data as { label?: string | null } | null)?.label?.trim() || "";

      const msgPreview = customText
        ? truncateText(customText)
        : presetLabel || (quizTitle ? `Gửi cho bạn bộ đề: ${quizTitle}` : "Đã gửi một tin nhắn mới");

      title = `${senderName} • Direct Ôn Thi`;
      body = quizTitle && customText ? `${msgPreview} (Kèm đề: ${quizTitle})` : msgPreview;
      url = `/?openChatWith=${encodeURIComponent(senderId)}`;
      tag = `direct-${senderId}`;
    } else if (table === "notifications") {
      recipientId = String(record.user_id || "");
      const actorId = record.actor_id ? String(record.actor_id) : "";
      const notifType = String(record.type || "");
      const quizId = record.quiz_id ? String(record.quiz_id) : "";
      const metadata =
        record.metadata && typeof record.metadata === "object"
          ? (record.metadata as Record<string, unknown>)
          : {};

      if (!recipientId) {
        return new Response(JSON.stringify({ ok: true, ignored: "Missing user_id" }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const [actorRes, quizRes] = await Promise.all([
        actorId
          ? adminClient.from("profiles").select("full_name").eq("id", actorId).maybeSingle()
          : Promise.resolve({ data: null }),
        quizId
          ? adminClient.from("quizzes").select("title").eq("id", quizId).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const actorName =
        (actorRes.data as { full_name?: string | null } | null)?.full_name?.trim() || "Thành viên";
      const quizTitle =
        (quizRes.data as { title?: string | null } | null)?.title?.trim() ||
        (typeof metadata.quiz_title === "string" ? metadata.quiz_title.trim() : "") ||
        "bộ đề";

      if (notifType === "friend_ping") {
        const preview =
          typeof metadata.custom_text === "string" && metadata.custom_text.trim()
            ? truncateText(metadata.custom_text)
            : "Đã gửi cho bạn một lời nhắn ôn thi";
        title = `${actorName} • Direct Ôn Thi`;
        body = preview;
        url = actorId ? `/?openChatWith=${encodeURIComponent(actorId)}` : "/";
        tag = actorId ? `direct-${actorId}` : `notif-${record.id || "ping"}`;
      } else if (notifType === "new_follower") {
        title = "Người theo dõi mới • HNUE Quiz";
        body = metadata.is_mutual
          ? `${actorName} vừa theo dõi lại bạn — hai bạn đã trở thành bạn bè!`
          : `${actorName} vừa bắt đầu theo dõi bạn.`;
        url = actorId ? `/user/${actorId}` : "/leaderboard";
        tag = `follower-${actorId || record.id || "new"}`;
      } else if (notifType === "admin_edit") {
        title = "Cập nhật bộ đề • HNUE Quiz";
        body = `Admin đã kiểm tra và chỉnh sửa bộ đề "${quizTitle}" của bạn.`;
        url = quizId ? `/quiz/${quizId}` : "/dashboard";
        tag = `admin-edit-${quizId || record.id || "edit"}`;
      } else if (notifType === "report_resolved") {
        title = "Báo lỗi đã được xử lý • HNUE Quiz";
        body = `${actorName} đã kiểm tra và cập nhật câu hỏi theo góp ý của bạn trong "${quizTitle}".`;
        url = quizId ? `/quiz/${quizId}` : "/dashboard";
        tag = `report-resolved-${quizId || record.id || "resolved"}`;
      } else if (notifType === "mutual_attempt") {
        title = "Hoạt động bạn bè • HNUE Quiz";
        body = `${actorName} vừa hoàn thành bộ đề "${quizTitle}".`;
        url = quizId ? `/quiz/${quizId}` : "/leaderboard";
        tag = `attempt-${record.id || quizId || "done"}`;
      } else {
        // Default: new_quiz or other public quiz notification
        title = "Bộ đề mới từ tác giả bạn theo dõi";
        body = `${actorName} vừa chia sẻ bộ đề "${quizTitle}".`;
        url = quizId ? `/quiz/${quizId}` : "/courses";
        tag = `quiz-${quizId || record.id || "new"}`;
      }
    } else {
      return new Response(JSON.stringify({ ok: true, ignored: `Unsupported table: ${table}` }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: subs, error: subsErr } = await adminClient
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", recipientId);

    if (subsErr) throw subsErr;
    if (!subs || subs.length === 0) {
      return new Response(JSON.stringify({ ok: true, sent: 0, reason: "No subscriptions" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const pushPayload = JSON.stringify({
      title,
      body,
      url,
      tag,
      icon: "/pwa-192x192-v2.png",
    });

    const expiredEndpoints: string[] = [];
    let sentCount = 0;

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            pushPayload,
          );
          sentCount += 1;
        } catch (err: unknown) {
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            expiredEndpoints.push(sub.endpoint);
          }
        }
      }),
    );

    if (expiredEndpoints.length > 0) {
      await adminClient
        .from("push_subscriptions")
        .delete()
        .in("endpoint", expiredEndpoints);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        sent: sentCount,
        total: subs.length,
        cleanedExpired: expiredEndpoints.length,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : "Internal Server Error",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
