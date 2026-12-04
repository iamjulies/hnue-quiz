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
          passage: { type: "STRING" },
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

const CHEM_COURSE_TOPIC_REGEX =
  /\bchem(?:istry)?\b|h[oó]a\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử]|ch[aấ]t|tr[iị])|ho[aá]\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử])|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|hidrocacbon|hydrocarbon|c[aâ]n\s*b[aằ]ng\s*ion|ph[aâ]n\s*t[ií]ch\s*th[eể]\s*t[ií]ch|ph[aâ]n\s*t[ií]ch\s*c[oô]ng\s*c[uụ]|th\s*ph[aâ]n\s*t[ií]ch|th\s*h[uữ]u\s*c[oơ]|pp\s*ph[oổ]|c[aấ]u\s*tr[uú]c\s*ho[aá]\s*h[oọ]c|c[aấ]u\s*tr[uú]c\s*h[oó]a\s*h[oọ]c|khtn|khoa\s*h[oọ]c\s*t[uự]\s*nhi[eê]n|đ[iị][eệ]n\s*ho[aá]|đ[iị][eệ]n\s*h[oó]a|nhi[eệ]t\s*đ[oộ]ng|đ[oộ]ng\s*h[oó]a|l[uư][oợ]ng\s*t[uử]|iupac/i;

const CHEM_TEXT_REGEX =
  /\\ce\{|h[oó]a\s*h[oọ]c|ho[aá]\s*h[oọ]c|nguy[eê]n\s*t[oố]\s*h[oó]a|ph[aả]n\s*[uứ]ng\s*h[oó]a|li[eê]n\s*k[eế]t\s*h[oó]a|c[aâ]n\s*b[aằ]ng\s*h[oó]a|h[oó]a\s*tr[iị]|h[oó]a\s*ch[aấ]t|chu[aẩ]n\s*đ[oộ]|hiđrocacbon|hidrocacbon|axit\s+cacboxylic|acid\s+carboxylic|iupac|\bpka\b|\bpkb\b|\bmol\/l\b/i;

const ENGLISH_COURSE_TOPIC_REGEX =
  /ti[eế]ng\s*anh|\benglish\b|\bcambridge\b|\bpet\b|\bb1\b/i;

function isEnglishContext(params: {
  courseName?: string;
  courseCode?: string;
  courseCategory?: string;
  topic?: string;
}): boolean {
  if (params.courseCode && /^ENGL/i.test(params.courseCode.trim())) return true;
  const headerText = `${params.courseName || ""} ${params.topic || ""}`;
  return ENGLISH_COURSE_TOPIC_REGEX.test(headerText);
}

function isChemistryContext(params: {
  courseName?: string;
  courseCode?: string;
  courseCategory?: string;
  topic?: string;
  textContent?: string;
}): boolean {
  if (isEnglishContext(params)) return false;
  if (params.courseCategory === "Chuyên ngành Hóa học") return true;
  if (params.courseCode && /^CHEM/i.test(params.courseCode.trim())) return true;
  const headerText = `${params.courseName || ""} ${params.topic || ""}`;
  if (CHEM_COURSE_TOPIC_REGEX.test(headerText)) return true;
  if (params.textContent && CHEM_TEXT_REGEX.test(params.textContent.slice(0, 6000))) return true;
  return false;
}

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
    const courseName = String(body.courseName || "Học phần đại học").trim() || "Học phần đại học";
    const courseCode = body.courseCode ? String(body.courseCode) : "";
    const courseCategory = body.courseCategory ? String(body.courseCategory) : "";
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
    const isEnglish = isEnglishContext({
      courseName,
      courseCode,
      courseCategory,
      topic,
    });
    const isChem = !isEnglish && isChemistryContext({
      courseName,
      courseCode,
      courseCategory,
      topic,
      textContent,
    });

    const instruction = [
      `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseName}.`,
      isEnglish
        ? `Hãy biên soạn đúng ${count} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng) theo form chuẩn Cambridge B1 Preliminary (PET) / Destination B1:`
        : `Hãy biên soạn đúng ${count} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng) bằng tiếng Việt học thuật chuẩn xác (riêng học phần ngoại ngữ có thể viết câu hỏi/đáp án bằng ngoại ngữ tương ứng kèm giải thích rõ ràng).`,
      isEnglish
        ? "- Toàn bộ đoạn văn đọc hiểu (\"passage\", nếu có), câu hỏi (\"content\") và 4 phương án lựa chọn (\"options\") BẮT BUỘC viết bằng TIẾNG ANH chuẩn học thuật, tự nhiên (trình độ A2–B1)."
        : "",
      isEnglish
        ? "- Riêng phần giải thích (\"explanation\") BẮT BUỘC viết bằng TIẾNG VIỆT rõ ràng, chi tiết: nêu cấu trúc ngữ pháp, collocation/từ vựng hoặc dẫn chứng trong đoạn văn."
        : "",
      topic ? `Chủ đề trọng tâm: ${topic}.` : "",
      `Mức độ: ${difficulty}.`,
      hasSource
        ? "NGUYÊN TẮC BÁM SÁT TÀI LIỆU (BẮT BUỘC): Phải bám sát tuyệt đối nội dung trong các tệp đính kèm và văn bản được cung cấp; ưu tiên số liệu, định nghĩa, định lý, phản ứng và lập luận có trong tài liệu. Không tự bịa kiến thức ngoài luồng hoặc mâu thuẫn với nội dung tài liệu đã nêu."
        : "",
      isChem
        ? "QUY TẮC DANH PHÁP HÓA HỌC (BẮT BUỘC): Bắt buộc dùng danh pháp IUPAC chuẩn quốc tế theo CT GDPT 2018 và giáo trình Hóa học hiện hành (VD: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene, ethanal). Không dùng tên phiên âm cũ."
        : isEnglish
          ? "ĐỊNH DẠNG BÀI TẬP CHUẨN CAMBRIDGE PET / DESTINATION B1 (BẮT BUỘC): Kết hợp đa dạng Reading Comprehension (~120–250 từ), Cloze Gap-fill (đoạn văn có chỗ trống đánh số (1), (2), (3)...), Vocabulary/Collocations và Grammar in Context. Khi nhiều câu hỏi liên tiếp (3–5 câu) cùng dùng 1 bài đọc hiểu hoặc 1 bài Cloze Gap-fill, BẮT BUỘC gán nguyên văn đoạn văn giống hệt nhau vào trường \"passage\" của từng câu trong nhóm; câu hỏi đơn lẻ để \"passage\": \"\"."
          : `NGỮ CẢNH CHUYÊN NGÀNH (BẮT BUỘC): Giữ đúng văn phong, hệ khái niệm và kiến thức học thuật chuẩn của học phần "${courseName}". TUYỆT ĐỐI KHÔNG tự ý chèn ví dụ, thuật ngữ hay phương án nhiễu của môn Hóa học vào câu hỏi. Nếu có nhóm câu hỏi dùng chung đoạn văn bản ngữ cảnh, đặt nguyên văn đoạn văn vào trường "passage" của từng câu trong nhóm; câu đơn lẻ để "passage": "".`,
      "QUY TẮC THIẾT KẾ 4 PHƯƠNG ÁN TRẮC NGHIỆM CHỐNG ĐOÁN MÒ & CHUẨN SƯ PHẠM (BẮT BUỘC):",
      "- Độ dài, văn phong và cấu trúc ngữ pháp của cả 4 phương án A, B, C, D PHẢI tương đương nhau (chênh lệch độ dài không quá 20–30%). TUYỆT ĐỐI KHÔNG viết đáp án đúng dài hơn hoặc chi tiết hơn hẳn 3 phương án nhiễu; không nhồi lời giải thích vào phương án (chỉ đặt ở explanation).",
      "- CẤM TUYỆT ĐỐI dùng các phương án gộp hoặc phụ thuộc thứ tự như \"Tất cả đều đúng\", \"Tất cả đều sai\", \"Cả A và B đều đúng\", \"Cả B và C...\", \"Không có phương án nào đúng\" (để tương thích khi trộn đáp án).",
      "- KHÔNG lạm dụng các từ tuyệt đối (\"luôn luôn\", \"tất cả\", \"duy nhất\", \"mọi\", \"không bao giờ\", \"hoàn toàn\") làm dấu hiệu nhận biết phương án nhiễu; giữ ngữ khí cân đối giữa các lựa chọn.",
      "- KHÔNG copy nguyên văn cụm từ khóa đặc trưng ở câu dẫn vào riêng đáp án đúng; hãy diễn đạt lại (paraphrase) theo bản chất khoa học để chống chọn theo mặt chữ.",
      "- Khi câu hỏi có 2 vế hoặc 2 yếu tố trở lên, ưu tiên thiết kế 4 phương án theo ma trận đối xứng 2x2 (VD: tăng–tăng, tăng–giảm, giảm–tăng, giảm–giảm) để tránh loại trừ 1 chiều.",
      "- Với câu hỏi lý thuyết tổng hợp, có thể xen kẽ dạng cho 4 nhận định đánh số (1)–(4) và hỏi số nhận định đúng hoặc tổ hợp nhận định đúng (tối đa ~20% số câu, mức độ vừa sức, chuẩn ra đề ĐH / Bộ GD&ĐT).",
      isChem
        ? "- Với câu tính toán, tạo 3 phương án nhiễu từ lỗi sai phổ biến (quên đổi đơn vị, nhầm hệ số cân bằng/tỉ lệ mol, ngược dấu ΔH/ΔG/ΔS, tính theo chất dư) và giữ cùng định dạng, đơn vị, số chữ số thập phân ở cả 4 phương án. Phương án nhiễu lý thuyết phải hợp lý về khoa học (nhầm cơ chế, nhầm xu hướng, nhầm danh pháp IUPAC) và vừa sức."
        : "- Với câu tính toán (nếu có), tạo 3 phương án nhiễu từ lỗi sai phổ biến (quên đổi đơn vị, nhầm hệ số, ngược dấu, sai công thức) và giữ cùng định dạng, đơn vị, số chữ số thập phân ở cả 4 phương án. Phương án nhiễu lý thuyết phải hợp lý về mặt học thuật của đúng chuyên ngành và vừa sức.",
      "- Phân bố ngẫu nhiên correct_index đều giữa 0, 1, 2, 3.",
      isChem
        ? `Mọi công thức hóa học phải dùng mhchem dạng $${bs}ce{...}$ và công thức toán dùng LaTeX $...$ hoặc $$...$$.`
        : "Chỉ khi nội dung có công thức Toán học, Thống kê hoặc ký hiệu kỹ thuật thì dùng LaTeX chuẩn $...$ hoặc $$...$$; câu hỏi lý thuyết thuần văn bản trình bày tiếng Việt mạch lạc, không lạm dụng LaTeX không cần thiết.",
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
