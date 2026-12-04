import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-gemini-api-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-2.5-flash"];
const PER_MODEL_TIMEOUT_MS = 50_000;
const TOTAL_WALL_BUDGET_MS = 110_000;
const TIMEOUT_FRIENDLY_ERROR =
  "AI xử lý tài liệu quá lâu. Hãy thử giảm số câu mỗi lần tạo (10–15 câu), chia nhỏ tài liệu, hoặc nhập Gemini API Key cá nhân trong Cài đặt để chạy trực tiếp.";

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

function sanitizeKey(raw: string): string {
  return raw.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const requestStartedAt = Date.now();

  try {
    const rawKey = req.headers.get("x-gemini-api-key") || Deno.env.get("GEMINI_API_KEY") || "";
    const apiKey = sanitizeKey(rawKey);
    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error:
            "Chưa cấu hình GEMINI_API_KEY dùng chung trên Supabase. Hãy nhập Gemini API Key cá nhân (AIza...) trong Cài đặt hoặc dùng tab Copy Prompt.",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const body = await req.json();
    const courseName = String(body.courseName || "Hóa học");
    const topic = String(body.topic || "");
    const textContent = String(body.textContent || "");
    const count = Math.min(40, Math.max(3, Number(body.questionCount || 10)));
    const difficulty = String(body.difficulty || "mixed");

    const binaryFiles: Array<{ name?: string; mimeType: string; base64: string }> = [];
    if (Array.isArray(body.files)) {
      for (const f of body.files) {
        if (f && f.base64 && f.mimeType) {
          binaryFiles.push({
            name: f.name ? String(f.name) : undefined,
            mimeType: String(f.mimeType),
            base64: String(f.base64),
          });
        }
      }
    } else if (body.fileBase64 && body.fileMimeType) {
      binaryFiles.push({
        mimeType: String(body.fileMimeType),
        base64: String(body.fileBase64),
      });
    }

    const hasSource = Boolean(textContent.trim()) || binaryFiles.length > 0;
    const bs = String.fromCharCode(92);

    const instruction = [
      "Bạn là giảng viên Khoa Hóa học, Trường Đại học Sư phạm Hà Nội (HNUE).",
      `Hãy biên soạn đúng ${count} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng) bằng tiếng Việt học thuật chuẩn xác.`,
      `Học phần: ${courseName}.`,
      topic ? `Chủ đề trọng tâm: ${topic}.` : "",
      `Mức độ: ${difficulty}.`,
      hasSource
        ? "NGUYÊN TẮC BÁM SÁT TÀI LIỆU (BẮT BUỘC): Phải bám sát tuyệt đối nội dung trong các tệp đính kèm và văn bản được cung cấp; ưu tiên phản ứng, số liệu, hằng số, định nghĩa có trong tài liệu. Không tự bịa kiến thức ngoài luồng nếu tài liệu đã nêu."
        : "",
      "QUY TẮC DANH PHÁP HÓA HỌC (BẮT BUỘC): Bắt buộc dùng danh pháp IUPAC chuẩn quốc tế theo CT GDPT 2018 và giáo trình Hóa học hiện hành (VD: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene, ethanal). Không dùng tên phiên âm cũ.",
      "QUY TẮC THIẾT KẾ 4 PHƯƠNG ÁN (BẮT BUỘC): Độ dài, văn phong và cấu trúc ngữ pháp của cả 4 phương án A, B, C, D PHẢI tương đương nhau (chênh lệch độ dài không quá 20–30%). TUYỆT ĐỐI KHÔNG viết đáp án đúng dài hơn hoặc chi tiết hơn hẳn 3 phương án nhiễu; không nhồi lời giải thích vào phương án (chỉ đặt ở explanation). Phương án nhiễu phải hợp lý về khoa học (nhầm hệ số, ngược dấu nhiệt động học, nhầm cơ chế, nhầm danh pháp IUPAC). Phân bố ngẫu nhiên correct_index đều giữa 0, 1, 2, 3.",
      `Mọi công thức hóa học phải dùng mhchem dạng $${bs}ce{...}$ và công thức toán dùng LaTeX $...$ hoặc $$...$$.`,
      "Không ghi tiền tố A. B. C. D. trong options. Có giải thích chi tiết trong explanation.",
    ]
      .filter(Boolean)
      .join("\n");

    const fileNote =
      binaryFiles.length > 0
        ? `\nCác tệp đính kèm (${binaryFiles.length} tệp): ${binaryFiles.map((f, i) => f.name || `Tệp ${i + 1}`).join(", ")}`
        : "";

    const parts: Array<Record<string, unknown>> = [
      {
        text: `${instruction}${fileNote}\n\nTài liệu:\n${textContent.trim() || "Hãy đọc kỹ toàn bộ nội dung trong các tệp đính kèm."}`,
      },
    ];

    for (const f of binaryFiles) {
      parts.push({ inline_data: { mime_type: f.mimeType, data: f.base64 } });
    }

    let lastStatus = 502;
    let lastError = "Không thể kết nối tới Gemini API.";

    for (const model of GEMINI_MODELS) {
      const elapsed = Date.now() - requestStartedAt;
      const remaining = TOTAL_WALL_BUDGET_MS - elapsed;
      if (remaining < 8_000) {
        return new Response(
          JSON.stringify({ error: TIMEOUT_FRIENDLY_ERROR }),
          { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      const timeoutMs = Math.min(PER_MODEL_TIMEOUT_MS, remaining);
      const controller = new AbortController();
      const timerId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: {
                temperature: 0.35,
                responseMimeType: "application/json",
                responseSchema: RESPONSE_SCHEMA,
              },
            }),
          },
        );

        if (!res.ok) {
          const errText = await res.text();
          if (
            res.status === 401 ||
            errText.includes("API_KEY_INVALID") ||
            errText.includes("API key not valid")
          ) {
            return new Response(
              JSON.stringify({
                error:
                  "GEMINI_API_KEY trên hệ thống không hợp lệ. Vui lòng kiểm tra lại secret hoặc nhập API Key cá nhân (AIza...) trong Cài đặt.",
              }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
            );
          }
          lastStatus = res.status;
          lastError = `Model ${model} lỗi (${res.status}): ${errText.slice(0, 220)}`;
          continue;
        }

        const geminiJson = await res.json();
        const outText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!outText) {
          lastError = `Model ${model} trả về rỗng.`;
          continue;
        }

        try {
          const parsed = JSON.parse(outText);
          return new Response(JSON.stringify({ ...parsed, model }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        } catch {
          return new Response(outText, {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } catch (fetchErr) {
        const isAbort =
          fetchErr instanceof DOMException
            ? fetchErr.name === "AbortError"
            : String(fetchErr).includes("AbortError");
        if (isAbort) {
          lastStatus = 504;
          lastError = `Model ${model} quá thời gian phản hồi (${Math.round(timeoutMs / 1000)}s).`;
          if (Date.now() - requestStartedAt >= TOTAL_WALL_BUDGET_MS - 8_000) {
            return new Response(
              JSON.stringify({ error: TIMEOUT_FRIENDLY_ERROR }),
              { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } },
            );
          }
          continue;
        }
        lastError = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      } finally {
        clearTimeout(timerId);
      }
    }

    return new Response(
      JSON.stringify({
        error:
          lastStatus === 504
            ? TIMEOUT_FRIENDLY_ERROR
            : `Đã thử fallback (${GEMINI_MODELS.join(" -> ")}) nhưng Gemini đều báo lỗi: ${lastError}`,
      }),
      { status: lastStatus === 504 ? 504 : 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Lỗi xử lý Edge Function" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
