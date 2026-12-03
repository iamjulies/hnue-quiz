import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-gemini-api-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          content: { type: "STRING" },
          options: { type: "ARRAY", items: { type: "STRING" } },
          correct_index: { type: "INTEGER" },
          explanation: { type: "STRING" },
          difficulty: { type: "STRING", enum: ["easy", "medium", "hard"] },
        },
        required: ["content", "options", "correct_index", "explanation", "difficulty"],
      },
    },
  },
  required: ["questions"],
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const apiKey = req.headers.get("x-gemini-api-key")?.trim() || Deno.env.get("GEMINI_API_KEY")?.trim();
    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error:
            "Chưa cấu hình GEMINI_API_KEY dùng chung trên Supabase. Hãy nhập Gemini API Key cá nhân trong Cài đặt hoặc dùng tab Copy Prompt.",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const body = await req.json();
    const courseName = String(body.courseName || "Hóa học");
    const topic = String(body.topic || "");
    const textContent = String(body.textContent || "");
    const fileBase64 = body.fileBase64 ? String(body.fileBase64) : "";
    const fileMimeType = body.fileMimeType ? String(body.fileMimeType) : "";
    const count = Math.min(40, Math.max(3, Number(body.questionCount || 10)));
    const difficulty = String(body.difficulty || "mixed");

    const instruction = [
      "Bạn là giảng viên Khoa Hóa học, Trường Đại học Sư phạm Hà Nội (HNUE).",
      "Hãy biên soạn đúng " + count + " câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D) bằng tiếng Việt.",
      "Học phần: " + courseName + ".",
      topic ? "Chủ đề trọng tâm: " + topic + "." : "",
      "Mức độ: " + difficulty + ".",
      "Mọi công thức hóa học phải dùng mhchem dạng $\\ce{...}$ và công thức toán dùng LaTeX $...$ hoặc $$...$$.",
      "Không ghi tiền tố A. B. C. D. trong options. Có giải thích chi tiết trong explanation.",
    ]
      .filter(Boolean)
      .join("\n");

    const parts: Array<Record<string, unknown>> = [
      { text: instruction + "\n\nTài liệu:\n" + (textContent || "Dựa theo file đính kèm.") },
    ];

    if (fileBase64 && fileMimeType) {
      parts.push({ inline_data: { mime_type: fileMimeType, data: fileBase64 } });
    }

    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
        encodeURIComponent(apiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: "application/json",
            responseSchema: RESPONSE_SCHEMA,
          },
        }),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      return new Response(
        JSON.stringify({ error: "Gemini API lỗi (" + res.status + "): " + errText.slice(0, 200) }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const geminiJson = await res.json();
    const outText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    return new Response(outText, {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Lỗi xử lý Edge Function" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
