import {
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_ORIGIN,
  R2_CACHE_CONTROL,
  buildSupabaseHeaders,
} from './constants.js';
import {
  expandQuestionTypesSummary,
  normalizeGradeLevelWorker,
  parseRowFields,
  parseUserRowFields,
} from './d1Helpers.js';
import { pushRealtimeEvent } from './notifications.js';

// ---------- R2 JSON CDN Builders ----------

async function putR2Json(env, key, data) {
  if (!env.R2_CDN) return;
  await env.R2_CDN.put(key, JSON.stringify(data), {
    httpMetadata: {
      contentType: 'application/json; charset=utf-8',
      cacheControl: R2_CACHE_CONTROL,
    },
  });
}

function getTodayVietnamDateStr() {
  const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return vnNow.toISOString().slice(0, 10);
}

function stripJsonFence(text) {
  const trimmed = String(text || '').trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function validateDailyContentPayload(raw, todayVN) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Daily content is not an object');
  }

  const dailyQuote = typeof raw.daily_quote === 'string' ? raw.daily_quote.trim() : '';
  if (!dailyQuote || dailyQuote.length > 85) {
    throw new Error(`Invalid daily_quote length: ${dailyQuote.length}`);
  }

  if (!Array.isArray(raw.mini_questions) || raw.mini_questions.length !== 3) {
    throw new Error('mini_questions must have exactly 3 items');
  }
  const miniQuestions = raw.mini_questions.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`mini_questions[${idx}] is not an object`);
    }
    const subject = typeof item.subject === 'string' ? item.subject.trim() : '';
    const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : '';
    const trapHint = typeof item.trapHint === 'string' ? item.trapHint.trim() : '';
    const options = Array.isArray(item.options)
      ? item.options.map((o) => (typeof o === 'string' ? o.trim() : ''))
      : [];
    const correctIndex = Number(item.correctIndex);

    if (!subject || !prompt || !trapHint) {
      throw new Error(`mini_questions[${idx}] missing subject/prompt/trapHint`);
    }
    if (options.length !== 4 || options.some((o) => !o)) {
      throw new Error(`mini_questions[${idx}] must have 4 non-empty options`);
    }
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
      throw new Error(`mini_questions[${idx}] invalid correctIndex: ${item.correctIndex}`);
    }
    const rawId = typeof item.id === 'string' ? item.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) : '';
    const id = rawId ? `${todayVN}-${rawId}-${idx + 1}` : `daily-q-${todayVN}-${idx + 1}`;
    return {
      id,
      subject,
      prompt,
      options,
      correctIndex,
      trapHint,
    };
  });

  if (!Array.isArray(raw.trap_cards) || raw.trap_cards.length !== 3) {
    throw new Error('trap_cards must have exactly 3 items');
  }
  const defaultTones = ['rose', 'indigo', 'emerald'];
  const allowedTones = new Set(defaultTones);
  const trapCards = raw.trap_cards.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`trap_cards[${idx}] is not an object`);
    }
    const subject = typeof item.subject === 'string' ? item.subject.trim() : '';
    const question = typeof item.question === 'string' ? item.question.trim() : '';
    const trapBreakdown = typeof item.trapBreakdown === 'string' ? item.trapBreakdown.trim() : '';
    const fiveSecTip = typeof item.fiveSecTip === 'string' ? item.fiveSecTip.trim() : '';
    const rawTone = typeof item.colorTone === 'string' ? item.colorTone.trim().toLowerCase() : '';
    const colorTone = allowedTones.has(rawTone) ? rawTone : defaultTones[idx];

    if (!subject || !question || !trapBreakdown || !fiveSecTip) {
      throw new Error(`trap_cards[${idx}] missing required fields`);
    }
    const rawId = typeof item.id === 'string' ? item.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) : '';
    const id = rawId ? `${todayVN}-${rawId}-${idx + 1}` : `daily-trap-${todayVN}-${idx + 1}`;
    return {
      id,
      subject,
      colorTone,
      question,
      trapBreakdown,
      fiveSecTip,
    };
  });

  return {
    date: todayVN,
    generatedAt: new Date().toISOString(),
    daily_quote: dailyQuote,
    mini_questions: miniQuestions,
    trap_cards: trapCards,
  };
}

function getDailyContentR2Key(track) {
  if (track === 'thpt') return 'catalog/daily-content-thpt.json';
  if (track === 'english') return 'catalog/daily-content-english.json';
  return 'catalog/daily-content.json';
}

function buildDailyContentPrompt(track, todayVN) {
  if (track === 'english') {
    return `Bạn là giảng viên luyện thi Chứng chỉ Tiếng Anh Quốc tế (Cambridge PET B1, TOEIC Reading, VSTEP B1–C1, IELTS Reading, Grammar B1–C1). Hôm nay là ngày ${todayVN} (giờ Việt Nam). Hãy tạo bộ nội dung ôn tập hằng ngày (Daily Content) cho trang chủ Eng Quiz ở định dạng JSON thuần theo đúng schema sau:
{
  "daily_quote": "string (1 câu thông điệp song ngữ/tiếng Anh ngắn gọn, truyền cảm hứng luyện thi kiểu 'daily fluency • ...', độ dài dưới 85 ký tự)",
  "mini_questions": [
    {
      "id": "string-slug-ngan",
      "subject": "Tên chứng chỉ • Kỹ năng ngắn (VD: TOEIC Part 5 • Grammar, PET B1 • Vocabulary, IELTS • Collocations)",
      "prompt": "Câu hỏi tiếng Anh ngắn gọn, rõ ràng (có thể kèm chỉ dẫn ngắn)",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "correctIndex": 0,
      "trapHint": "Bẫy nhiễu cần tránh: giải thích ngắn bằng tiếng Việt (tự nhiên, dễ hiểu) vì sao đáp án đúng và các bẫy ngữ pháp/từ vựng ở các lựa chọn còn lại (KHÔNG dùng chữ cái A/B/C/D cố định)"
    }
  ],
  "trap_cards": [
    {
      "id": "string-slug-ngan",
      "subject": "Chứng chỉ / Chủ điểm (VD: TOEIC • Confusing Words, VSTEP • Prepositions, IELTS • Hedging)",
      "colorTone": "rose",
      "question": "Câu hỏi bẫy kinh điển người học tiếng Anh rất hay nhầm (collocation, false friends, thì, mệnh đề quan hệ, đảo ngữ...)",
      "trapBreakdown": "Bóc tách ngắn gọn bằng tiếng Việt (có ví dụ tiếng Anh) vì sao hay sai và quy tắc chuẩn (KHÔNG dùng chữ cái A/B/C/D cố định)",
      "fiveSecTip": "Mẹo nhớ nhanh trong 5 giây"
    }
  ]
}
Yêu cầu bắt buộc:
- mini_questions: ĐÚNG 3 câu hỏi tiếng Anh chất lượng học thuật cao (1 câu Grammar/Structure kiểu TOEIC Part 5 hoặc PET, 1 câu Vocabulary/Collocation kiểu IELTS/VSTEP, 1 câu Phrasal Verb/Preposition/Tense trap). Mỗi câu có ĐÚNG 4 phương án trong "options" và "correctIndex" nguyên 0..3.
- trap_cards: ĐÚNG 3 thẻ có "colorTone" lần lượt là "rose", "indigo", "emerald", nội dung chuẩn B1–C1, không trùng ý với mini_questions.
- daily_quote: dưới 85 ký tự, nhẹ nhàng, tạo động lực học tiếng Anh mỗi ngày.
- Chỉ trả về JSON hợp lệ.`;
  }

  if (track === 'thpt') {
    return `Bạn là giáo viên luyện thi Tốt nghiệp THPT Quốc gia (GDPT 2018 • Form 2025+). Hôm nay là ngày ${todayVN} (giờ Việt Nam). Hãy tạo bộ nội dung ôn tập hằng ngày (Daily Content) cho trang chủ THPT Quiz ở định dạng JSON thuần theo đúng schema sau:
{
  "daily_quote": "string (1 câu thông điệp ngắn gọn, ấm áp/tiếp sức sĩ tử THPTQG kiểu 'focus & shine • ...', độ dài dưới 85 ký tự)",
  "mini_questions": [
    {
      "id": "string-slug-ngan",
      "subject": "Tên môn GDPT 2018 • Chủ đề ngắn (VD: Toán 12 • Nguyên hàm)",
      "prompt": "Câu hỏi súc tích bằng tiếng Việt, hỗ trợ LaTeX $...$ và $\\\\ce{...}$ khi phù hợp",
      "options": ["Phương án 1", "Phương án 2", "Phương án 3", "Phương án 4"],
      "correctIndex": 0,
      "trapHint": "Bẫy nhiễu cần tránh: giải thích ngắn gọn vì sao đáp án đúng và bẫy ở các phương án nhiễu (tuyệt đối KHÔNG dùng chữ cái A/B/C/D cố định)"
    }
  ],
  "trap_cards": [
    {
      "id": "string-slug-ngan",
      "subject": "Tên môn THPTQG",
      "colorTone": "rose",
      "question": "Câu hỏi bẫy kinh điển thí sinh THPTQG hay mất điểm oan",
      "trapBreakdown": "Bóc tách ngắn gọn lý do mất điểm oan và kiến thức chuẩn (KHÔNG dùng chữ cái A/B/C/D cố định)",
      "fiveSecTip": "Mẹo nhớ nhanh trong 5 giây"
    }
  ]
}
Yêu cầu bắt buộc:
- mini_questions: ĐÚNG 3 câu trắc nghiệm chuẩn chương trình GDPT 2018 (Lớp 10, 11, 12 hoặc ôn thi THPTQG: Toán, Vật lí, Hóa học, Sinh học, Ngữ văn, Lịch sử, Địa lí, Tiếng Anh, Tin học, GDKT&PL), tuyệt đối KHÔNG dùng môn đại học như Triết học Mác - Lênin hay Tâm lí học giáo dục; ít nhất 1 câu dùng LaTeX $...$ hoặc $\\\\ce{...}$. Mỗi câu có ĐÚNG 4 phương án và "correctIndex" nguyên 0..3.
- trap_cards: ĐÚNG 3 thẻ có "colorTone" lần lượt là "rose", "indigo", "emerald", nội dung chuẩn GDPT 2018, không trùng ý với mini_questions.
- daily_quote: dưới 85 ký tự, truyền cảm hứng cho học sinh THPT.
- Chỉ trả về JSON hợp lệ.`;
  }

  return `Bạn là giảng viên Đại học Sư phạm Hà Nội (HNUE). Hôm nay là ngày ${todayVN} (giờ Việt Nam). Hãy tạo bộ nội dung ôn tập hằng ngày (Daily Content) cho trang chủ HNUE Quiz ở định dạng JSON thuần theo đúng schema sau:
{
  "daily_quote": "string (1 câu thông điệp ngắn gọn, ấm áp/truyền cảm hứng mùa thi cho subtitle hero, kiểu 'cozy study nights • ...', độ dài dưới 85 ký tự)",
  "mini_questions": [
    {
      "id": "string-slug-ngan",
      "subject": "Tên môn • Chủ đề ngắn",
      "prompt": "Câu hỏi súc tích bằng tiếng Việt, hỗ trợ LaTeX $...$ và $\\\\ce{...}$ khi phù hợp",
      "options": ["Phương án 1", "Phương án 2", "Phương án 3", "Phương án 4"],
      "correctIndex": 0,
      "trapHint": "Bẫy nhiễu cần tránh: giải thích ngắn gọn vì sao đáp án đúng và bẫy ở các phương án nhiễu (không dùng chữ cái A/B/C/D cố định)"
    }
  ],
  "trap_cards": [
    {
      "id": "string-slug-ngan",
      "subject": "Tên môn học",
      "colorTone": "rose",
      "question": "Câu hỏi bẫy kinh điển mà sinh viên dễ nhầm lẫn",
      "trapBreakdown": "Bóc tách ngắn gọn lý do mất điểm oan và kiến thức chuẩn",
      "fiveSecTip": "Mẹo nhớ nhanh trong 5 giây"
    }
  ]
}
Yêu cầu bắt buộc:
- mini_questions: ĐÚNG 3 câu trắc nghiệm kiến thức đại cương / khoa học HNUE đa dạng (Triết học Mác - Lênin, Tâm lí học giáo dục, Xác suất thống kê, Cơ sở văn hóa VN, Hóa học, Sinh học, Toán cao cấp...), trong đó có ít nhất 1 câu sử dụng công thức LaTeX $...$ hoặc $\\\\ce{...}$. Mỗi câu phải có ĐÚNG 4 phương án trong "options" và "correctIndex" là số nguyên từ 0 đến 3.
- trap_cards: ĐÚNG 3 thẻ có "colorTone" lần lượt là "rose", "indigo", "emerald". Nội dung thực chất, chính xác học thuật, không trùng ý với mini_questions.
- daily_quote: dưới 85 ký tự, nhẹ nhàng, hợp sinh viên ôn thi.
- Chỉ trả về JSON hợp lệ.`;
}

async function ensureSingleDailyContent(env, track, options = {}) {
  if (!env.R2_CDN) {
    return { ok: false, track, skipped: true, reason: 'missing_r2_binding' };
  }
  const todayVN = getTodayVietnamDateStr();
  const force = Boolean(options.force);
  const r2Key = getDailyContentR2Key(track);

  if (!force) {
    try {
      const existingObj = await env.R2_CDN.get(r2Key);
      if (existingObj) {
        const existingData = await existingObj.json();
        if (existingData?.date === todayVN) {
          return { ok: true, track, skipped: true, reason: 'already_up_to_date', date: todayVN };
        }
      }
    } catch {
      // Proceed to regenerate if existing object cannot be read/parsed
    }
  }

  const apiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  if (!apiKey) {
    return { ok: false, track, skipped: true, reason: 'missing_gemini_api_key', date: todayVN };
  }

  const geminiPrompt = buildDailyContentPrompt(track, todayVN);

  try {
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: geminiPrompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.9,
        },
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`Gemini daily content (${track}) HTTP ${res.status}:`, errText.slice(0, 300));
      return { ok: false, track, error: `Gemini HTTP ${res.status}`, date: todayVN };
    }

    const body = await res.json();
    const rawText = body?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      console.error(`Gemini daily content (${track}) returned empty text`);
      return { ok: false, track, error: 'Empty Gemini response', date: todayVN };
    }

    const parsed = JSON.parse(stripJsonFence(rawText));
    const validated = validateDailyContentPayload(parsed, todayVN);

    await env.R2_CDN.put(r2Key, JSON.stringify(validated), {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'public, max-age=3600',
      },
    });

    return {
      ok: true,
      track,
      regenerated: true,
      date: todayVN,
      dailyQuote: validated.daily_quote,
      questionsCount: validated.mini_questions.length,
      trapCardsCount: validated.trap_cards.length,
    };
  } catch (err) {
    console.error(`ensureDailyContent (${track}) failed:`, err);
    return {
      ok: false,
      track,
      error: err instanceof Error ? err.message : String(err),
      date: todayVN,
    };
  }
}

export async function ensureDailyContent(env, options = {}) {
  const [university, thpt, english] = await Promise.all([
    ensureSingleDailyContent(env, 'university', options),
    ensureSingleDailyContent(env, 'thpt', options),
    ensureSingleDailyContent(env, 'english', options),
  ]);
  return {
    ok: Boolean(university.ok || thpt.ok || english.ok),
    university,
    thpt,
    english,
  };
}

export async function rebuildR2CoursesCatalog(env) {
  if (!env.DB || !env.R2_CDN) return 0;
  const { results } = await env.DB.prepare(
    'SELECT * FROM courses ORDER BY is_official DESC, code ASC',
  ).all();
  const rows = (results ?? []).map(parseRowFields);
  await putR2Json(env, 'catalog/courses.json', rows);
  return rows.length;
}

export async function isD1LeaderboardSourceEnabled(env) {
  const mode = String(env.CF_D1_LEADERBOARD_SOURCE || '').trim().toLowerCase();
  if (mode === 'true' || mode === '1') return true;
  if (mode === 'false' || mode === '0') return false;
  if (mode === 'auto' && env.DB && env.R2_CDN) {
    try {
      const [d1Row, r2Obj] = await Promise.all([
        env.DB.prepare(
          "SELECT COUNT(*) AS cnt, MAX(completed_at) AS max_at FROM attempts WHERE mode IN ('exam', 'study')",
        ).first(),
        env.R2_CDN.get('catalog/leaderboard-attempts.json'),
      ]);
      const d1Count = Number(d1Row?.cnt ?? 0);
      if (d1Count === 0) return false;
      if (!r2Obj) return true;
      const r2Json = await r2Obj.json().catch(() => null);
      const r2Count = Array.isArray(r2Json?.attempts) ? r2Json.attempts.length : 0;
      return d1Count >= r2Count;
    } catch {
      return false;
    }
  }
  return false;
}

function mergeProfileCatalogRows(pFullRows, pPublicRows) {
  const pMap = new Map();
  for (const p of pFullRows ?? []) {
    if (p?.id) pMap.set(p.id, p);
  }
  for (const p of pPublicRows ?? []) {
    if (!p?.id) continue;
    const prev = pMap.get(p.id);
    if (!prev) {
      pMap.set(p.id, p);
    } else {
      pMap.set(p.id, {
        id: p.id,
        full_name: p.full_name || prev.full_name || '',
        student_class: p.student_class || prev.student_class || '',
        school: p.school || prev.school || '',
        avatar_url: p.avatar_url || prev.avatar_url || null,
      });
    }
  }
  return pMap;
}

export async function rebuildR2QuizzesCatalog(env) {
  if (!env.DB || !env.R2_CDN) {
    return { count: 0, statsSynced: false, quizzesWithAttempts: 0, quizzesWithRatings: 0 };
  }
  const useD1Stats = await isD1LeaderboardSourceEnabled(env);
  const [
    { results: qzRows },
    { results: cRows },
    { results: pPublicRows },
    { results: pFullRows },
    { results: d1RatingRows },
  ] = await Promise.all([
    env.DB.prepare(
      "SELECT * FROM quizzes WHERE visibility = 'public' ORDER BY is_official DESC, created_at DESC",
    ).all(),
    env.DB.prepare('SELECT * FROM courses').all(),
    env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles_public').all(),
    env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles')
      .all()
      .catch(() => ({ results: [] })),
    env.DB.prepare(
      'SELECT quiz_id, COUNT(*) AS cnt, AVG(rating) AS avg_rating FROM quiz_ratings GROUP BY quiz_id',
    ).all(),
  ]);

  const attemptCountMap = new Map();
  const ratingMap = new Map();
  for (const r of d1RatingRows ?? []) {
    if (!r?.quiz_id) continue;
    const count = Number(r.cnt ?? 0);
    const avg = count > 0 ? Math.round(Number(r.avg_rating ?? 0) * 10) / 10 : 0;
    ratingMap.set(r.quiz_id, { avg, count });
  }

  let statsSynced = false;
  if (useD1Stats) {
    try {
      const { results: d1AttCounts } = await env.DB.prepare(
        'SELECT quiz_id, COUNT(*) AS cnt FROM attempts GROUP BY quiz_id',
      ).all();
      for (const item of d1AttCounts ?? []) {
        if (item?.quiz_id) {
          attemptCountMap.set(item.quiz_id, Number(item.cnt ?? 0));
        }
      }
      statsSynced = true;
    } catch {
      // Fall through to D1 cached attempt_count
    }
  } else {
    const supaKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
    if (supaKey) {
      const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');
      const headers = buildSupabaseHeaders(supaKey);
      try {
        const attRes = await fetch(
          `${supabaseOrigin}/rest/v1/quizzes?visibility=eq.public&select=id,attempts(count)&limit=1000`,
          { headers },
        );
        if (attRes.ok) {
          const attRows = await attRes.json();
          for (const item of attRows ?? []) {
            attemptCountMap.set(item.id, Number(item.attempts?.[0]?.count ?? 0));
          }
        }
        statsSynced = attRes.ok;
      } catch {
        // Fallback to D1 attempt_count if Supabase stats fetch fails
      }
    }
  }

  const cMap = new Map();
  for (const c of cRows ?? []) cMap.set(c.id, parseRowFields(c));
  const pMap = mergeProfileCatalogRows(pFullRows, pPublicRows);

  let quizzesWithAttempts = 0;
  let quizzesWithRatings = 0;
  const catalog = (qzRows ?? []).map((raw) => {
    const q = parseRowFields(raw);
    const attemptCount = attemptCountMap.has(q.id)
      ? attemptCountMap.get(q.id)
      : Number(q.attempt_count ?? 0);
    const ratingInfo = ratingMap.get(q.id);
    const ratingAvg = ratingInfo?.avg ?? Number(q.rating_avg ?? 0);
    const ratingCount = ratingInfo?.count ?? Number(q.rating_count ?? 0);
    if (attemptCount > 0) quizzesWithAttempts += 1;
    if (ratingCount > 0) quizzesWithRatings += 1;
    return {
      ...q,
      course: q.course_id ? (cMap.get(q.course_id) ?? null) : null,
      author: q.author_id ? (pMap.get(q.author_id) ?? null) : null,
      questions: expandQuestionTypesSummary(q.question_types_summary, Number(q.question_count ?? 0)),
      attempt_count: attemptCount,
      attempts: [{ count: attemptCount }],
      rating_avg: ratingAvg,
      rating_count: ratingCount,
    };
  });

  await putR2Json(env, 'catalog/quizzes.json', catalog);
  return {
    count: catalog.length,
    statsSynced,
    quizzesWithAttempts,
    quizzesWithRatings,
  };
}

async function rebuildR2LeaderboardAttemptsFromD1(env) {
  if (!env.DB || !env.R2_CDN) {
    return { count: 0, profilesCount: 0, fetchedCount: 0, mode: 'd1-skipped' };
  }

  const { results: rows } = await env.DB.prepare(
    `SELECT a.id, a.quiz_id, a.user_id, a.mode, a.score, a.correct_count,
            a.total_questions, a.duration_seconds, a.completed_at,
            q.id AS q_id, q.course_id AS q_course_id, q.visibility AS q_visibility, q.author_id AS q_author_id
     FROM attempts a
     INNER JOIN quizzes q ON q.id = a.quiz_id
     WHERE q.visibility = 'public' AND a.mode IN ('exam', 'study')
     ORDER BY a.completed_at DESC
     LIMIT 10000`,
  ).all();

  const profileIds = new Set();
  const attempts = (rows ?? []).map((r) => {
    if (r.user_id) profileIds.add(r.user_id);
    if (r.q_author_id) profileIds.add(r.q_author_id);
    return {
      id: r.id,
      quiz_id: r.quiz_id,
      user_id: r.user_id,
      mode: r.mode,
      score: Number(r.score ?? 0),
      correct_count: Number(r.correct_count ?? 0),
      total_questions: Number(r.total_questions ?? 0),
      duration_seconds: Number(r.duration_seconds ?? 0),
      completed_at: r.completed_at,
      quiz: {
        id: r.q_id,
        course_id: r.q_course_id || null,
        visibility: r.q_visibility || 'public',
        author_id: r.q_author_id || null,
      },
    };
  });

  const profiles = {};
  const idList = Array.from(profileIds);
  for (let i = 0; i < idList.length; i += 80) {
    const chunk = idList.slice(i, i + 80);
    const placeholders = chunk.map(() => '?').join(',');
    const { results: pRows } = await env.DB.prepare(
      `SELECT id, full_name, student_class, faculty, school, avatar_url, equipped_badge_id, last_seen_at, show_active_status
       FROM profiles WHERE id IN (${placeholders})`,
    )
      .bind(...chunk)
      .all();
    for (const p of pRows ?? []) {
      if (p?.id) {
        profiles[p.id] = {
          ...p,
          show_active_status: Boolean(p.show_active_status ?? 1),
        };
      }
    }
  }

  const missingFromProfiles = idList.filter((pid) => !profiles[pid]);
  for (let i = 0; i < missingFromProfiles.length; i += 80) {
    const chunk = missingFromProfiles.slice(i, i + 80);
    const placeholders = chunk.map(() => '?').join(',');
    const { results: pubRows } = await env.DB.prepare(
      `SELECT id, full_name, student_class, school, avatar_url FROM profiles_public WHERE id IN (${placeholders})`,
    )
      .bind(...chunk)
      .all();
    for (const dp of pubRows ?? []) {
      if (dp?.id && !profiles[dp.id]) {
        profiles[dp.id] = {
          id: dp.id,
          full_name: dp.full_name || '',
          student_class: dp.student_class || '',
          faculty: '',
          school: dp.school || '',
          avatar_url: dp.avatar_url || '',
          equipped_badge_id: null,
          last_seen_at: null,
          show_active_status: true,
        };
      }
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    attempts,
    profiles,
  };
  await env.R2_CDN.put('catalog/leaderboard-attempts.json', JSON.stringify(payload), {
    httpMetadata: {
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=5, s-maxage=15',
    },
  });
  return {
    count: attempts.length,
    profilesCount: Object.keys(profiles).length,
    fetchedCount: attempts.length,
    mode: 'd1',
  };
}

export async function rebuildR2LeaderboardAttempts(env, options = {}) {
  if (!env.R2_CDN) return { count: 0, profilesCount: 0, fetchedCount: 0, mode: 'skipped' };
  if (options.source === 'd1' || (await isD1LeaderboardSourceEnabled(env))) {
    return await rebuildR2LeaderboardAttemptsFromD1(env);
  }
  const supaKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
  if (!supaKey) return { count: 0, profilesCount: 0, fetchedCount: 0, mode: 'skipped' };

  const forceFull = Boolean(options.full);
  const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');
  const headers = buildSupabaseHeaders(supaKey);
  const pageSize = 1000;
  const maxPages = 10;

  let existingAttempts = [];
  let existingProfiles = {};
  let sinceIso = null;

  if (!forceFull) {
    try {
      const existingObj = await env.R2_CDN.get('catalog/leaderboard-attempts.json');
      if (existingObj) {
        const existingData = await existingObj.json();
        if (
          existingData?.profiles &&
          typeof existingData.profiles === 'object' &&
          !Array.isArray(existingData.profiles)
        ) {
          existingProfiles = existingData.profiles;
        }
        if (
          existingData?.generatedAt &&
          Array.isArray(existingData?.attempts) &&
          existingData.attempts.length > 0
        ) {
          const genMs = new Date(existingData.generatedAt).getTime();
          if (Number.isFinite(genMs)) {
            existingAttempts = existingData.attempts;
            sinceIso = new Date(genMs - 5 * 60 * 1000).toISOString();
          }
        }
      }
    } catch {
      existingAttempts = [];
      existingProfiles = {};
      sinceIso = null;
    }
  }

  const fetchedAttempts = [];
  const sinceFilter = sinceIso ? `&completed_at=gte.${encodeURIComponent(sinceIso)}` : '';

  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const select = encodeURIComponent(
      'id,quiz_id,user_id,mode,score,correct_count,total_questions,duration_seconds,completed_at,quiz:quizzes!inner(id,course_id,visibility,author_id)',
    );
    const url = `${supabaseOrigin}/rest/v1/attempts?select=${select}&quiz.visibility=eq.public&mode=in.(exam,study)${sinceFilter}&order=completed_at.desc`;
    const res = await fetch(url, {
      headers: {
        ...headers,
        Range: `${from}-${to}`,
      },
    });
    if (!res.ok) break;
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    fetchedAttempts.push(...batch);
    if (batch.length < pageSize) break;
  }

  let attempts = fetchedAttempts;
  if (sinceIso) {
    const byId = new Map();
    for (const a of fetchedAttempts) {
      if (a?.id) byId.set(a.id, a);
    }
    for (const a of existingAttempts) {
      if (a?.id && !byId.has(a.id)) byId.set(a.id, a);
    }
    attempts = Array.from(byId.values()).sort((a, b) => {
      const ta = a.completed_at ? new Date(a.completed_at).getTime() : 0;
      const tb = b.completed_at ? new Date(b.completed_at).getTime() : 0;
      return tb - ta;
    });
  }

  const profileIds = new Set();
  for (const a of attempts) {
    if (a.user_id) profileIds.add(a.user_id);
    if (a.quiz?.author_id) profileIds.add(a.quiz.author_id);
  }

  const PROFILE_SELECT =
    'id,full_name,student_class,faculty,school,avatar_url,equipped_badge_id,last_seen_at,show_active_status';
  const profiles = { ...existingProfiles };
  const hasCachedProfiles = !forceFull && Object.keys(profiles).length > 0;

  if (hasCachedProfiles) {
    // Incremental profile refresh: only fetch missing IDs + users active in newly fetched attempts
    const idsToFetchSet = new Set();
    for (const pid of profileIds) {
      if (!profiles[pid]) idsToFetchSet.add(pid);
    }
    for (const a of fetchedAttempts) {
      if (a?.user_id) idsToFetchSet.add(a.user_id);
      if (a?.quiz?.author_id && !profiles[a.quiz.author_id]) {
        idsToFetchSet.add(a.quiz.author_id);
      }
    }

    const idsToFetch = Array.from(idsToFetchSet);
    const batchSize = 80;
    for (let i = 0; i < idsToFetch.length; i += batchSize) {
      const chunk = idsToFetch.slice(i, i + batchSize);
      const pUrl = `${supabaseOrigin}/rest/v1/profiles?id=in.(${chunk.map((id) => encodeURIComponent(id)).join(',')})&select=${PROFILE_SELECT}`;
      const pRes = await fetch(pUrl, { headers });
      if (!pRes.ok) continue;
      const pBatch = await pRes.json();
      if (!Array.isArray(pBatch)) continue;
      for (const p of pBatch) {
        if (p?.id) {
          profiles[p.id] = {
            ...p,
            show_active_status: Boolean(p.show_active_status ?? true),
          };
        }
      }
    }

    // Fallback to D1 profiles_public for any still-missing profile IDs
    if (env.DB) {
      const stillMissing = Array.from(profileIds).filter((pid) => !profiles[pid]);
      for (let i = 0; i < stillMissing.length; i += 80) {
        const chunk = stillMissing.slice(i, i + 80);
        const placeholders = chunk.map(() => '?').join(',');
        try {
          const { results: d1Profs } = await env.DB.prepare(
            `SELECT id, full_name, student_class, school, avatar_url FROM profiles_public WHERE id IN (${placeholders})`,
          )
            .bind(...chunk)
            .all();
          for (const dp of d1Profs ?? []) {
            if (dp?.id && !profiles[dp.id]) {
              profiles[dp.id] = {
                id: dp.id,
                full_name: dp.full_name || '',
                student_class: dp.student_class || '',
                faculty: '',
                school: dp.school || '',
                avatar_url: dp.avatar_url || '',
                equipped_badge_id: null,
                last_seen_at: null,
                show_active_status: true,
              };
            }
          }
        } catch {
          // Ignore D1 fallback errors
        }
      }
    }
  } else {
    for (let offset = 0; offset < 5000; offset += 1000) {
      const pUrl = `${supabaseOrigin}/rest/v1/profiles?select=${PROFILE_SELECT}&order=id.asc`;
      const pRes = await fetch(pUrl, {
        headers: {
          ...headers,
          Range: `${offset}-${offset + 999}`,
        },
      });
      if (!pRes.ok) break;
      const pBatch = await pRes.json();
      if (!Array.isArray(pBatch) || pBatch.length === 0) break;
      for (const p of pBatch) {
        if (p?.id) {
          profiles[p.id] = {
            ...p,
            show_active_status: Boolean(p.show_active_status ?? true),
          };
        }
      }
      if (pBatch.length < 1000) break;
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    attempts,
    profiles,
  };
  await env.R2_CDN.put('catalog/leaderboard-attempts.json', JSON.stringify(payload), {
    httpMetadata: {
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=5, s-maxage=15',
    },
  });
  return {
    count: attempts.length,
    profilesCount: Object.keys(profiles).length,
    fetchedCount: fetchedAttempts.length,
    mode: sinceIso ? 'incremental' : 'full',
  };
}

export async function getPaidLockedQuizIdsFromD1(env) {
  const locked = new Set();
  if (!env.DB) return locked;
  try {
    const { results: paidCols } = await env.DB.prepare(
      "SELECT id, preview_quiz_count FROM quiz_collections WHERE price_vnd > 0 AND visibility = 'public'",
    ).all();
    if (!paidCols || paidCols.length === 0) return locked;

    const previewMap = new Map();
    for (const c of paidCols) {
      previewMap.set(c.id, Math.max(0, Number(c.preview_quiz_count ?? 1)));
    }
    const { results: items } = await env.DB.prepare(
      'SELECT collection_id, quiz_id FROM quiz_collection_items ORDER BY sort_order ASC, added_at ASC',
    ).all();
    const indexByCol = new Map();
    for (const it of items ?? []) {
      const previewCount = previewMap.get(it.collection_id);
      if (previewCount === undefined) continue;
      const idx = indexByCol.get(it.collection_id) ?? 0;
      indexByCol.set(it.collection_id, idx + 1);
      if (idx >= previewCount && it.quiz_id) {
        locked.add(it.quiz_id);
      }
    }
  } catch {
    // Column might not exist before D1 ALTER TABLE migration; fail open for free collections
  }
  return locked;
}

export async function syncSingleQuizR2(env, quizId, precomputedLockedIds = null) {
  if (!env.DB || !env.R2_CDN) return;
  const lockedIds = precomputedLockedIds ?? (await getPaidLockedQuizIdsFromD1(env));
  if (lockedIds.has(quizId)) {
    await env.R2_CDN.delete(`quizzes/${quizId}.json`);
    return;
  }
  const rawQuiz = await env.DB.prepare('SELECT * FROM quizzes WHERE id = ?').bind(quizId).first();
  if (!rawQuiz || rawQuiz.visibility !== 'public') {
    await env.R2_CDN.delete(`quizzes/${quizId}.json`);
    return;
  }
  const quiz = parseRowFields(rawQuiz);
  const [courseRow, authorPublicRow, authorFullRow, qRes, attemptCountRow] = await Promise.all([
    quiz.course_id
      ? env.DB.prepare('SELECT id, code, name, category, icon, color, is_official, school FROM courses WHERE id = ?')
          .bind(quiz.course_id)
          .first()
      : Promise.resolve(null),
    quiz.author_id
      ? env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles_public WHERE id = ?')
          .bind(quiz.author_id)
          .first()
      : Promise.resolve(null),
    quiz.author_id
      ? env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles WHERE id = ?')
          .bind(quiz.author_id)
          .first()
          .catch(() => null)
      : Promise.resolve(null),
    env.DB.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY order_index ASC')
      .bind(quizId)
      .all(),
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM attempts WHERE quiz_id = ?')
      .bind(quizId)
      .first()
      .catch(() => null),
  ]);

  quiz.course = courseRow ? parseRowFields(courseRow) : null;
  quiz.author =
    authorPublicRow || authorFullRow
      ? {
          id: authorPublicRow?.id || authorFullRow?.id || quiz.author_id,
          full_name: authorPublicRow?.full_name || authorFullRow?.full_name || '',
          student_class: authorPublicRow?.student_class || authorFullRow?.student_class || '',
          school: authorPublicRow?.school || authorFullRow?.school || '',
          avatar_url: authorPublicRow?.avatar_url || authorFullRow?.avatar_url || null,
        }
      : null;
  quiz.attempt_count = Math.max(Number(quiz.attempt_count ?? 0), Number(attemptCountRow?.cnt ?? 0));
  let questions = (qRes.results ?? []).map(parseRowFields);

  // Guard against incomplete D1 questions seed: backfill from Supabase if D1 has 0 or fewer questions
  if (questions.length === 0 || questions.length < Number(quiz.question_count ?? 0)) {
    const supaKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
    if (supaKey) {
      const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');
      const headers = buildSupabaseHeaders(supaKey);
      try {
        const res = await fetch(
          `${supabaseOrigin}/rest/v1/questions?quiz_id=eq.${encodeURIComponent(quizId)}&select=*&order=order_index.asc`,
          { headers },
        );
        if (res.ok) {
          const supaQuestions = await res.json();
          if (Array.isArray(supaQuestions) && supaQuestions.length > questions.length) {
            questions = supaQuestions;
            const qTypesSummary = {};
            for (const q of supaQuestions) {
              const t = q.question_type || 'mcq';
              qTypesSummary[t] = (qTypesSummary[t] ?? 0) + 1;
            }
            await env.DB.prepare(
              'UPDATE quizzes SET question_count = ?, question_types_summary = ? WHERE id = ?',
            )
              .bind(supaQuestions.length, JSON.stringify(qTypesSummary), quizId)
              .run();
            for (const q of supaQuestions) {
              await env.DB.prepare(
                `INSERT OR REPLACE INTO questions (id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              )
                .bind(
                  q.id,
                  q.quiz_id,
                  q.question_type || 'mcq',
                  q.passage || '',
                  q.content || '',
                  JSON.stringify(q.options ?? []),
                  Number(q.correct_index ?? 0),
                  q.correct_indices ? JSON.stringify(q.correct_indices) : null,
                  q.tf_answers ? JSON.stringify(q.tf_answers) : null,
                  q.short_answers ? JSON.stringify(q.short_answers) : null,
                  q.match_items ? JSON.stringify(q.match_items) : null,
                  q.explanation || '',
                  q.difficulty || 'medium',
                  q.image_url || null,
                  Number(q.order_index ?? 0),
                  q.created_at || new Date().toISOString(),
                )
                .run();
            }
          }
        }
      } catch {
        // Ignore transient Supabase fallback error
      }
    }
  }

  // Never overwrite R2 with empty questions array
  if (questions.length === 0) {
    return;
  }

  await putR2Json(env, `quizzes/${quizId}.json`, { quiz, questions });
}

function extractVideoMetaFromNoteHead(contentHead) {
  if (typeof contentHead !== 'string' || !contentHead) return null;
  const match = contentHead.match(/^\s*<!--\s*HNUE_VIDEO:(\{[\s\S]*?\})\s*-->/i);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    const youtubeId = String(parsed?.youtubeId || '').trim();
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(youtubeId)) return null;
    const url = String(parsed?.url || '').trim();
    const channel = String(parsed?.channel || '').trim();
    return {
      youtubeId,
      ...(url ? { url } : {}),
      ...(channel ? { channel } : {}),
    };
  } catch {
    return null;
  }
}

export async function rebuildR2StudyNotesCatalog(env) {
  if (!env.DB || !env.R2_CDN) return 0;
  const [{ results: nRows }, { results: cRows }, { results: pPublicRows }, { results: pFullRows }] =
    await Promise.all([
      env.DB.prepare(
        'SELECT id, title, summary, course_id, language, grade_level, is_official, author_id, created_at, updated_at, substr(content, 1, 512) AS content_head FROM study_notes ORDER BY is_official DESC, created_at DESC',
      ).all(),
      env.DB.prepare('SELECT * FROM courses').all(),
      env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles_public').all(),
      env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles')
        .all()
        .catch(() => ({ results: [] })),
    ]);

  const cMap = new Map();
  for (const c of cRows ?? []) cMap.set(c.id, parseRowFields(c));
  const pMap = mergeProfileCatalogRows(pFullRows, pPublicRows);

  const catalog = (nRows ?? []).map((raw) => {
    const { content_head, ...restRaw } = raw;
    const n = parseRowFields(restRaw);
    const videoMeta = extractVideoMetaFromNoteHead(content_head);
    return {
      ...n,
      is_video: Boolean(videoMeta),
      ...(videoMeta ? { video_meta: videoMeta } : {}),
      course: n.course_id ? (cMap.get(n.course_id) ?? null) : null,
      author: n.author_id ? (pMap.get(n.author_id) ?? null) : null,
    };
  });

  await putR2Json(env, 'catalog/study_notes.json', catalog);
  return catalog.length;
}

export async function syncSingleNoteR2(env, noteId) {
  if (!env.DB || !env.R2_CDN) return;
  const row = await env.DB.prepare('SELECT id, content, updated_at FROM study_notes WHERE id = ?')
    .bind(noteId)
    .first();
  if (!row) {
    await env.R2_CDN.delete(`notes/${noteId}.json`);
    return;
  }
  await putR2Json(env, `notes/${noteId}.json`, {
    id: row.id,
    content: row.content || '',
    updated_at: row.updated_at,
  });
}

export async function rebuildR2CollectionsCatalog(env) {
  if (!env.DB || !env.R2_CDN) return 0;
  const [
    { results: colRows },
    { results: itemRows },
    { results: qzRows },
    { results: cRows },
    { results: pPublicRows },
    { results: pFullRows },
  ] = await Promise.all([
    env.DB.prepare("SELECT * FROM quiz_collections WHERE visibility = 'public' ORDER BY is_official DESC, updated_at DESC").all(),
    env.DB.prepare('SELECT * FROM quiz_collection_items ORDER BY sort_order ASC, added_at ASC').all(),
    env.DB.prepare('SELECT * FROM quizzes').all(),
    env.DB.prepare('SELECT id, code, name, category, icon, color, school FROM courses').all(),
    env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles_public').all(),
    env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles')
      .all()
      .catch(() => ({ results: [] })),
  ]);

  const referencedQuizIds = Array.from(
    new Set((itemRows ?? []).map((it) => it?.quiz_id).filter(Boolean)),
  );
  const d1MetaMap = new Map();
  if (referencedQuizIds.length > 0) {
    try {
      for (let i = 0; i < referencedQuizIds.length; i += 80) {
        const chunk = referencedQuizIds.slice(i, i + 80);
        const { results: qTypeRows } = await env.DB.prepare(
          `SELECT quiz_id, question_type FROM questions WHERE quiz_id IN (${chunk.map(() => '?').join(',')})`,
        )
          .bind(...chunk)
          .all();
        for (const row of qTypeRows ?? []) {
          if (!row?.quiz_id) continue;
          let entry = d1MetaMap.get(row.quiz_id);
          if (!entry) {
            entry = { questionCount: 0, qTypesSummary: {} };
            d1MetaMap.set(row.quiz_id, entry);
          }
          entry.questionCount += 1;
          const t = row.question_type || 'mcq';
          entry.qTypesSummary[t] = (entry.qTypesSummary[t] ?? 0) + 1;
        }
      }
    } catch {
      // Fallback to D1 stored question_count / question_types_summary
    }
  }

  const cMap = new Map();
  for (const c of cRows ?? []) cMap.set(c.id, parseRowFields(c));
  const pMap = mergeProfileCatalogRows(pFullRows, pPublicRows);
  const qzMap = new Map();
  for (const raw of qzRows ?? []) {
    const qz = parseRowFields(raw);
    const d1Meta = d1MetaMap.get(qz.id);
    if (d1Meta && d1Meta.questionCount > 0) {
      if (Number(qz.question_count ?? 0) !== d1Meta.questionCount) {
        qz.question_count = d1Meta.questionCount;
        qz.question_types_summary = d1Meta.qTypesSummary;
        await env.DB.prepare(
          'UPDATE quizzes SET question_count = ?, question_types_summary = ? WHERE id = ?',
        )
          .bind(d1Meta.questionCount, JSON.stringify(d1Meta.qTypesSummary), qz.id)
          .run();
      } else if (
        !qz.question_types_summary ||
        typeof qz.question_types_summary !== 'object' ||
        Object.keys(qz.question_types_summary).length === 0
      ) {
        qz.question_types_summary = d1Meta.qTypesSummary;
      }
    }
    qz.course = qz.course_id ? (cMap.get(qz.course_id) ?? null) : null;
    qz.author = qz.author_id ? (pMap.get(qz.author_id) ?? null) : null;
    qz.questions = expandQuestionTypesSummary(qz.question_types_summary, Number(qz.question_count ?? 0));
    qz.attempts = [{ count: Number(qz.attempt_count ?? 0) }];
    qzMap.set(qz.id, qz);
  }

  const itemsByCol = new Map();
  for (const it of itemRows ?? []) {
    const qz = qzMap.get(it.quiz_id) ?? null;
    if (!qz) continue;
    const list = itemsByCol.get(it.collection_id) ?? [];
    list.push({
      collection_id: it.collection_id,
      quiz_id: it.quiz_id,
      sort_order: Number(it.sort_order ?? 0),
      added_at: it.added_at,
      quiz: qz,
    });
    itemsByCol.set(it.collection_id, list);
  }

  const catalog = (colRows ?? []).map((raw) => {
    const col = parseRowFields(raw);
    const items = itemsByCol.get(col.id) ?? [];
    const directAuthor = col.author_id ? (pMap.get(col.author_id) ?? null) : null;
    const fallbackQuizAuthor =
      items.find((it) => it.quiz?.author?.full_name?.trim())?.quiz?.author ?? null;
    const resolvedAuthor = directAuthor?.full_name?.trim()
      ? directAuthor
      : fallbackQuizAuthor || directAuthor;
    return {
      ...col,
      course: col.course_id ? (cMap.get(col.course_id) ?? null) : null,
      author: resolvedAuthor,
      items,
    };
  });

  await putR2Json(env, 'catalog/collections.json', catalog);
  return catalog.length;
}

async function syncQuizBundlesInBatches(env, quizIds, precomputedLockedIds = null, chunkSize = 10) {
  if (!Array.isArray(quizIds) || quizIds.length === 0) return 0;
  const lockedIds = precomputedLockedIds ?? (await getPaidLockedQuizIdsFromD1(env));
  let processed = 0;
  for (let i = 0; i < quizIds.length; i += chunkSize) {
    const chunk = quizIds.slice(i, i + chunkSize);
    await Promise.all(chunk.map((qid) => syncSingleQuizR2(env, qid, lockedIds)));
    processed += chunk.length;
  }
  return processed;
}

export async function runR2QuizBundlesSync(
  env,
  { offset = 0, limit = 50, courseId = '', shareCode = '' } = {},
) {
  if (!env.DB || !env.R2_CDN) {
    return { ok: false, error: 'Missing DB or R2_CDN binding', processed: 0 };
  }
  const safeOffset = Math.max(0, Math.trunc(Number(offset) || 0));
  const safeLimit = Math.min(200, Math.max(1, Math.trunc(Number(limit) || 50)));
  const cleanCourseId = typeof courseId === 'string' ? courseId.trim() : '';
  const cleanShareCode = typeof shareCode === 'string' ? shareCode.trim().toUpperCase() : '';

  const whereClauses = ["visibility = 'public'"];
  const binds = [];
  if (cleanCourseId) {
    whereClauses.push('course_id = ?');
    binds.push(cleanCourseId);
  }
  if (cleanShareCode) {
    whereClauses.push('UPPER(share_code) = ?');
    binds.push(cleanShareCode);
  }

  const sql = `SELECT id FROM quizzes WHERE ${whereClauses.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  const { results: qzRows } = await env.DB.prepare(sql)
    .bind(...binds, safeLimit, safeOffset)
    .all();

  const ids = (qzRows ?? []).map((r) => r.id).filter(Boolean);
  const processed = await syncQuizBundlesInBatches(env, ids, null, 10);
  const nextOffset = processed === safeLimit ? safeOffset + safeLimit : null;
  return {
    ok: true,
    scope: 'quizzes',
    offset: safeOffset,
    limit: safeLimit,
    processed,
    hasMore: nextOffset !== null,
    nextOffset,
  };
}

export async function syncR2AfterMutation(env, table, id) {
  if (!env.R2_CDN || !env.DB) return;
  if (table === 'courses') {
    const syncTasks = [
      rebuildR2CoursesCatalog(env),
      rebuildR2QuizzesCatalog(env),
      rebuildR2CollectionsCatalog(env),
    ];
    if (id) {
      syncTasks.push(
        (async () => {
          const { results: courseQuizRows } = await env.DB.prepare(
            "SELECT id FROM quizzes WHERE course_id = ? AND visibility = 'public'",
          )
            .bind(id)
            .all();
          const courseQuizIds = (courseQuizRows ?? []).map((r) => r.id).filter(Boolean);
          await syncQuizBundlesInBatches(env, courseQuizIds, null, 10);
        })(),
      );
    }
    await Promise.all(syncTasks);
  } else if (table === 'quizzes') {
    await Promise.all([
      syncSingleQuizR2(env, id),
      rebuildR2QuizzesCatalog(env),
      rebuildR2CollectionsCatalog(env),
    ]);
  } else if (table === 'study_notes') {
    await Promise.all([
      syncSingleNoteR2(env, id),
      rebuildR2StudyNotesCatalog(env),
    ]);
  } else if (table === 'quiz_collections') {
    await rebuildR2CollectionsCatalog(env);
  }
}

async function syncProfilePublicToD1(env, supabaseOrigin, headers, userId) {
  if (!userId || !env.DB) return { skipped: true };
  const res = await fetch(
    `${supabaseOrigin}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=id,full_name,student_class,school,avatar_url`,
    { headers },
  );
  if (!res.ok) throw new Error(`Supabase ${res.status} for profiles`);
  const profs = await res.json();
  if (!Array.isArray(profs) || profs.length === 0) {
    await env.DB.prepare('DELETE FROM profiles_public WHERE id = ?').bind(userId).run();
    return { deleted: true, table: 'profiles_public', id: userId };
  }
  const p = profs[0];
  await env.DB.prepare(
    `INSERT OR REPLACE INTO profiles_public (id, full_name, student_class, school, avatar_url, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      p.id,
      p.full_name || '',
      p.student_class || '',
      p.school || '',
      p.avatar_url || '',
      new Date().toISOString(),
    )
    .run();
  return { synced: 'profiles_public', id: p.id };
}

export async function upsertRowToD1(env, table, id, supabaseOrigin) {
  const supaKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
  if (!supaKey || !env.DB) return { skipped: true };

  const headers = buildSupabaseHeaders(supaKey);

  const fetchSupa = async (path) => {
    const res = await fetch(`${supabaseOrigin}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`Supabase ${res.status} for ${path}`);
    return await res.json();
  };

  if (table === 'courses') {
    const rows = await fetchSupa(`courses?id=eq.${encodeURIComponent(id)}&select=*`);
    if (!rows.length) {
      await env.DB.prepare('DELETE FROM courses WHERE id = ?').bind(id).run();
      return { deleted: true };
    }
    const r = rows[0];
    await env.DB.prepare(
      `INSERT OR REPLACE INTO courses (id, code, name, category, description, icon, color, is_official, school, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        r.id,
        r.code,
        r.name,
        r.category || '',
        r.description || '',
        r.icon || '',
        r.color || '',
        r.is_official ? 1 : 0,
        r.school || null,
        r.created_by || null,
        r.created_at || new Date().toISOString(),
      )
      .run();
    return { synced: 'course', id };
  }

  if (table === 'quizzes') {
    const rows = await fetchSupa(`quizzes?id=eq.${encodeURIComponent(id)}&select=*,attempts(count)`);
    if (!rows.length) {
      await env.DB.prepare('DELETE FROM questions WHERE quiz_id = ?').bind(id).run();
      await env.DB.prepare('DELETE FROM quizzes WHERE id = ?').bind(id).run();
      return { deleted: true };
    }
    const r = rows[0];
    const inPublicCollection = await env.DB.prepare(
      `SELECT 1 AS ok
       FROM quiz_collection_items qci
       JOIN quiz_collections c ON c.id = qci.collection_id
       WHERE qci.quiz_id = ? AND c.visibility = 'public'
       LIMIT 1`,
    )
      .bind(id)
      .first();

    if (r.visibility !== 'public' && !inPublicCollection) {
      await env.DB.prepare('DELETE FROM questions WHERE quiz_id = ?').bind(id).run();
      await env.DB.prepare('DELETE FROM quizzes WHERE id = ?').bind(id).run();
      return { deleted: true };
    }

    const lockedIds = await getPaidLockedQuizIdsFromD1(env);
    const isPaidLocked = lockedIds.has(id);
    const attemptCount = Number(r.attempts?.[0]?.count ?? r.attempt_count ?? 0);
    const qRows = isPaidLocked
      ? []
      : await fetchSupa(
          `questions?quiz_id=eq.${encodeURIComponent(id)}&select=*&order=order_index.asc`,
        );
    // Keep question_count and question_types_summary accurate even when paid-locked
    // without storing any question body/answers in D1 or R2.
    const qMetaRows = isPaidLocked
      ? await fetchSupa(
          `questions?quiz_id=eq.${encodeURIComponent(id)}&select=question_type`,
        ).catch(() => [])
      : qRows;

    if (r.author_id) {
      const profs = await fetchSupa(
        `profiles?id=eq.${encodeURIComponent(r.author_id)}&select=id,full_name,student_class,school,avatar_url`,
      );
      if (profs[0]) {
        const p = profs[0];
        await env.DB.prepare(
          `INSERT OR REPLACE INTO profiles_public (id, full_name, student_class, school, avatar_url, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
          .bind(p.id, p.full_name || '', p.student_class || '', p.school || '', p.avatar_url || '', new Date().toISOString())
          .run();
      }
    }

    const qTypesSummary = {};
    for (const q of qMetaRows) {
      const t = q.question_type || 'mcq';
      qTypesSummary[t] = (qTypesSummary[t] ?? 0) + 1;
    }

    await env.DB.prepare(
      `INSERT OR REPLACE INTO quizzes (id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, grade_level, is_official, is_archived, is_author_featured, question_count, attempt_count, question_types_summary, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        r.id,
        r.course_id || null,
        r.title,
        r.description || '',
        r.author_id || null,
        r.visibility,
        r.share_code || '',
        Number(r.time_limit_minutes ?? 15),
        r.shuffle_questions ? 1 : 0,
        r.shuffle_options ? 1 : 0,
        r.source_type || 'manual',
        r.difficulty || 'medium',
        r.language || 'vi',
        r.purpose || 'exam',
        normalizeGradeLevelWorker(r.grade_level),
        r.is_official ? 1 : 0,
        r.is_archived ? 1 : 0,
        r.is_author_featured ? 1 : 0,
        qMetaRows.length,
        attemptCount,
        JSON.stringify(qTypesSummary),
        r.created_at || new Date().toISOString(),
        r.updated_at || new Date().toISOString(),
      )
      .run();

    await env.DB.prepare('DELETE FROM questions WHERE quiz_id = ?').bind(id).run();
    for (const q of qRows) {
      await env.DB.prepare(
        `INSERT OR REPLACE INTO questions (id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          q.id,
          q.quiz_id,
          q.question_type || 'mcq',
          q.passage || '',
          q.content || '',
          JSON.stringify(q.options ?? []),
          Number(q.correct_index ?? 0),
          q.correct_indices ? JSON.stringify(q.correct_indices) : null,
          q.tf_answers ? JSON.stringify(q.tf_answers) : null,
          q.short_answers ? JSON.stringify(q.short_answers) : null,
          q.match_items ? JSON.stringify(q.match_items) : null,
          q.explanation || '',
          q.difficulty || 'medium',
          q.image_url || null,
          Number(q.order_index ?? 0),
          q.created_at || new Date().toISOString(),
        )
        .run();
    }
    if (isPaidLocked && env.R2_CDN) {
      await env.R2_CDN.delete(`quizzes/${id}.json`);
    }
    return { synced: 'quiz', id, questions: qRows.length, paidLocked: isPaidLocked };
  }

  if (table === 'study_notes') {
    const rows = await fetchSupa(`study_notes?id=eq.${encodeURIComponent(id)}&select=*`);
    if (!rows.length) {
      await env.DB.prepare('DELETE FROM study_notes WHERE id = ?').bind(id).run();
      return { deleted: true };
    }
    const r = rows[0];
    await env.DB.prepare(
      `INSERT OR REPLACE INTO study_notes (id, course_id, title, summary, content, author_id, is_official, language, grade_level, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        r.id,
        r.course_id,
        r.title,
        r.summary || '',
        r.content || '',
        r.author_id || null,
        r.is_official ? 1 : 0,
        r.language || 'vi',
        normalizeGradeLevelWorker(r.grade_level),
        r.created_at || new Date().toISOString(),
        r.updated_at || new Date().toISOString(),
      )
      .run();
    return { synced: 'study_note', id };
  }

  if (table === 'quiz_collections') {
    const rows = await fetchSupa(`quiz_collections?id=eq.${encodeURIComponent(id)}&select=*`);
    if (!rows.length || rows[0].visibility !== 'public') {
      await env.DB.prepare('DELETE FROM quiz_collection_items WHERE collection_id = ?').bind(id).run();
      await env.DB.prepare('DELETE FROM quiz_collections WHERE id = ?').bind(id).run();
      return { deleted: true };
    }
    const r = rows[0];
    const items = await fetchSupa(
      `quiz_collection_items?collection_id=eq.${encodeURIComponent(id)}&select=*&order=sort_order.asc,added_at.asc`,
    );
    const priceVnd = Math.max(0, Number(r.price_vnd ?? 0));
    const previewCount = Math.max(0, Number(r.preview_quiz_count ?? 1));
    await env.DB.prepare(
      `INSERT OR REPLACE INTO quiz_collections (id, title, description, course_id, author_id, visibility, is_official, price_vnd, preview_quiz_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        r.id,
        r.title,
        r.description || '',
        r.course_id || null,
        r.author_id,
        r.visibility,
        r.is_official ? 1 : 0,
        priceVnd,
        previewCount,
        r.created_at || new Date().toISOString(),
        r.updated_at || new Date().toISOString(),
      )
      .run();
    await env.DB.prepare('DELETE FROM quiz_collection_items WHERE collection_id = ?').bind(id).run();
    for (const it of items) {
      await env.DB.prepare(
        `INSERT OR REPLACE INTO quiz_collection_items (collection_id, quiz_id, sort_order, added_at)
         VALUES (?, ?, ?, ?)`,
      )
        .bind(it.collection_id, it.quiz_id, Number(it.sort_order ?? 0), it.added_at || new Date().toISOString())
        .run();
    }
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      await upsertRowToD1(env, 'quizzes', it.quiz_id, supabaseOrigin);
      if (priceVnd > 0 && idx >= previewCount) {
        await env.DB.prepare('DELETE FROM questions WHERE quiz_id = ?').bind(it.quiz_id).run();
        if (env.R2_CDN) {
          await env.R2_CDN.delete(`quizzes/${it.quiz_id}.json`);
        }
      }
    }
    return { synced: 'quiz_collection', id, items: items.length };
  }

  if (table === 'profiles_public') {
    return await syncProfilePublicToD1(env, supabaseOrigin, headers, id);
  }

  if (table === 'donations') {
    const rows = await fetchSupa(`donations?id=eq.${encodeURIComponent(id)}&select=*`);
    if (!rows.length || rows[0].status !== 'paid') {
      await env.DB.prepare('DELETE FROM donations WHERE id = ?').bind(id).run();
      return { deleted: true };
    }
    const r = rows[0];
    if (r.user_id) {
      await syncProfilePublicToD1(env, supabaseOrigin, headers, r.user_id);
    }
    await env.DB.prepare(
      `INSERT OR REPLACE INTO donations (id, user_id, donor_name, is_anonymous, amount, package_code, transfer_code, sepay_tx_id, status, source, note, created_at, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        r.id,
        r.user_id || null,
        r.donor_name || '',
        r.is_anonymous ? 1 : 0,
        Number(r.amount ?? 0),
        r.package_code || 'mi_tre_em',
        r.transfer_code || '',
        r.sepay_tx_id || null,
        r.status || 'paid',
        r.source || 'sepay',
        r.note || '',
        r.created_at || new Date().toISOString(),
        r.paid_at || null,
      )
      .run();
    await pushRealtimeEvent(
      env,
      { userIds: r.user_id ? [r.user_id] : [], broadcastDonations: true },
      {
        type: 'donation_update',
        event: 'UPDATE',
        donation: {
          id: r.id,
          user_id: r.user_id || null,
          donor_name: r.donor_name || '',
          is_anonymous: Boolean(r.is_anonymous),
          amount: Number(r.amount ?? 0),
          package_code: r.package_code || 'mi_tre_em',
          transfer_code: r.transfer_code || '',
          status: r.status || 'paid',
          source: r.source || 'sepay',
          created_at: r.created_at || null,
          paid_at: r.paid_at || null,
        },
      },
    );
    return { synced: 'donation', id: r.id };
  }

  if (table === 'quiz_ratings') {
    const quizId = String(id).split(':')[0].trim();
    const rows = await fetchSupa(
      `quiz_ratings?quiz_id=eq.${encodeURIComponent(quizId)}&select=*&order=updated_at.desc`,
    );
    await env.DB.prepare('DELETE FROM quiz_ratings WHERE quiz_id = ?').bind(quizId).run();
    let sum = 0;
    for (const r of rows) {
      sum += Number(r.rating ?? 0);
      await env.DB.prepare(
        `INSERT OR REPLACE INTO quiz_ratings (quiz_id, user_id, rating, comment, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          r.quiz_id,
          r.user_id,
          Number(r.rating ?? 5),
          r.comment || '',
          r.created_at || new Date().toISOString(),
          r.updated_at || new Date().toISOString(),
        )
        .run();
    }
    const count = rows.length;
    const avg = count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
    await env.DB.prepare('UPDATE quizzes SET rating_avg = ?, rating_count = ? WHERE id = ?')
      .bind(avg, count, quizId)
      .run();
    const userIds = Array.from(new Set(rows.map((r) => r.user_id).filter(Boolean))).slice(0, 10);
    for (const uid of userIds) {
      await syncProfilePublicToD1(env, supabaseOrigin, headers, uid);
    }
    return { synced: 'quiz_ratings', quiz_id: quizId, count };
  }

  if (table === 'app_reviews') {
    const rows = await fetchSupa(
      `app_reviews?or=(id.eq.${encodeURIComponent(id)},user_id.eq.${encodeURIComponent(id)})&select=*`,
    );
    if (!rows.length) {
      await env.DB.prepare('DELETE FROM app_reviews WHERE id = ? OR user_id = ?')
        .bind(id, id)
        .run();
      return { deleted: true };
    }
    const r = rows[0];
    if (r.user_id) {
      await syncProfilePublicToD1(env, supabaseOrigin, headers, r.user_id);
    }
    await env.DB.prepare(
      `INSERT OR REPLACE INTO app_reviews (id, user_id, rating, tags, comment, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        r.id,
        r.user_id,
        Number(r.rating ?? 5),
        JSON.stringify(Array.isArray(r.tags) ? r.tags : []),
        r.comment || '',
        r.created_at || new Date().toISOString(),
        r.updated_at || new Date().toISOString(),
      )
      .run();
    return { synced: 'app_review', id: r.id };
  }

  return { skipped: true };
}

export async function appendAttemptToR2Leaderboard(env, attemptRow, quizMeta, userId) {
  if (!env.R2_CDN || !quizMeta || quizMeta.visibility !== 'public') return;
  if (attemptRow.mode !== 'exam' && attemptRow.mode !== 'study') return;
  try {
    const obj = await env.R2_CDN.get('catalog/leaderboard-attempts.json');
    if (!obj) return;
    const data = await obj.json();
    if (!Array.isArray(data?.attempts)) return;
    const entry = {
      id: attemptRow.id,
      quiz_id: attemptRow.quiz_id,
      user_id: userId,
      mode: attemptRow.mode,
      score: Number(attemptRow.score ?? 0),
      correct_count: Number(attemptRow.correct_count ?? 0),
      total_questions: Number(attemptRow.total_questions ?? 0),
      duration_seconds: Number(attemptRow.duration_seconds ?? 0),
      completed_at: attemptRow.completed_at,
      quiz: {
        id: quizMeta.id,
        course_id: quizMeta.course_id || null,
        visibility: quizMeta.visibility,
        author_id: quizMeta.author_id || null,
      },
    };
    const filtered = data.attempts.filter((a) => a?.id !== entry.id);
    const profiles = data.profiles && typeof data.profiles === 'object' ? { ...data.profiles } : {};
    if (!profiles[userId] && env.DB) {
      const pRow = await env.DB.prepare(
        'SELECT id, full_name, student_class, faculty, school, avatar_url, equipped_badge_id, last_seen_at, show_active_status FROM profiles WHERE id = ?',
      )
        .bind(userId)
        .first()
        .catch(() => null);
      if (pRow) {
        profiles[userId] = parseUserRowFields(pRow);
      }
    }
    const useShortCache = String(env.CF_D1_LEADERBOARD_SOURCE || '').trim().toLowerCase() === 'true';
    await env.R2_CDN.put(
      'catalog/leaderboard-attempts.json',
      JSON.stringify({
        generatedAt: data.generatedAt || new Date().toISOString(),
        attempts: [entry, ...filtered],
        profiles,
      }),
      {
        httpMetadata: {
          contentType: 'application/json; charset=utf-8',
          cacheControl: useShortCache ? 'public, max-age=5, s-maxage=15' : 'public, max-age=15, s-maxage=60',
        },
      },
    );
  } catch {
    // Cron rebuild remains the authoritative fallback
  }
}
