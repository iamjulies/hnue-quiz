import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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
    const expectedKey = (Deno.env.get("SEPAY_WEBHOOK_API_KEY") || "").trim();
    if (!expectedKey) {
      return new Response(
        JSON.stringify({ error: "SEPAY_WEBHOOK_API_KEY chưa được cấu hình trên Supabase." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const authHeader = req.headers.get("authorization") || "";
    const authMatch = authHeader.match(/^Apikey\s+(.+)$/i);
    if (!authMatch || authMatch[1].trim() !== expectedKey) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = (await req.json()) as Record<string, unknown>;
    const transferType = String(body.transferType || "").toLowerCase();
    const transferAmount = Math.round(Number(body.transferAmount || 0));

    if (transferType !== "in" || !Number.isFinite(transferAmount) || transferAmount <= 0) {
      return new Response(JSON.stringify({ success: true, ignored: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const content = String(body.content || body.description || "");
    const codeMatch = content.match(/HNUE[A-Z0-9]{6}/i);
    if (!codeMatch) {
      return new Response(JSON.stringify({ success: true, matched: false }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const transferCode = codeMatch[0].toUpperCase();
    const sepayTxId =
      body.id !== undefined && body.id !== null ? String(body.id).trim() : "";

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Missing Supabase env" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    if (sepayTxId) {
      const { data: dup } = await supabase
        .from("donations")
        .select("id")
        .eq("sepay_tx_id", sepayTxId)
        .maybeSingle();

      if (dup) {
        return new Response(JSON.stringify({ success: true, duplicate: true }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const { data: pending, error: findErr } = await supabase
      .from("donations")
      .select("id, amount, status")
      .eq("transfer_code", transferCode)
      .eq("status", "pending")
      .maybeSingle();

    if (findErr) {
      return new Response(JSON.stringify({ error: findErr.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!pending) {
      return new Response(JSON.stringify({ success: true, matched: false }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (transferAmount < Number(pending.amount || 0)) {
      return new Response(JSON.stringify({ success: true, insufficient_amount: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const nextAmount = Math.max(Number(pending.amount || 0), transferAmount);
    const { error: updateErr } = await supabase
      .from("donations")
      .update({
        status: "paid",
        source: "sepay",
        paid_at: new Date().toISOString(),
        sepay_tx_id: sepayTxId || null,
        amount: nextAmount,
      })
      .eq("id", pending.id)
      .eq("status", "pending");

    if (updateErr) {
      return new Response(JSON.stringify({ error: updateErr.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Webhook error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
