import { isAdminUser, verifySupabaseJwt } from '../lib/auth.js';
import { CORS_HEADERS } from '../lib/constants.js';
import { isThptWorkerCourseRow } from '../lib/d1Helpers.js';
import { jsonResponse, readJsonBodySafe, withCors } from '../lib/http.js';
import { getPaidLockedQuizIdsFromD1 } from '../lib/r2Catalog.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

// ============================================================================
// 7. AI SEMANTIC SEARCH & VECTORIZE INDEXING (@cf/baai/bge-m3 + Vectorize V2)
// ============================================================================

const VECTORIZE_EMBEDDING_MODEL = '@cf/baai/bge-m3';

function stripVectorText(input, maxLen = 1400) {
  if (typeof input !== 'string' || !input) return '';
  const wellFormed =
    typeof input.toWellFormed === 'function'
      ? input.toWellFormed()
      : input.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  const cleaned = wellFormed
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_>#~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (!maxLen) return cleaned;
  const codePoints = Array.from(cleaned);
  if (codePoints.length <= maxLen) return cleaned;
  return codePoints.slice(0, maxLen).join('').trim();
}

function normalizeQuestionDedupKey(raw) {
  return stripVectorText(raw, 600)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function embedTextsWithWorkersAI(env, texts) {
  if (!env?.AI) {
    throw new Error('Workers AI binding (AI) chưa được cấu hình');
  }
  const cleanTexts = (Array.isArray(texts) ? texts : []).map(
    (t) => stripVectorText(String(t ?? ''), 1800) || ' ',
  );
  if (cleanTexts.length === 0) return [];

  const allVectors = [];
  for (let i = 0; i < cleanTexts.length; i += 25) {
    const chunk = cleanTexts.slice(i, i + 25);
    const res = await env.AI.run(VECTORIZE_EMBEDDING_MODEL, { text: chunk });
    const vectors = Array.isArray(res?.data) ? res.data : [];
    if (vectors.length !== chunk.length) {
      throw new Error('Workers AI bge-m3 trả về thiếu vector embedding');
    }
    for (const v of vectors) {
      allVectors.push(v);
    }
  }
  return allVectors;
}

export async function deleteVectorsByIds(env, ids) {
  if (!env?.VECTORIZE || !Array.isArray(ids) || ids.length === 0) return;
  const uniqueIds = Array.from(new Set(ids.filter((x) => typeof x === 'string' && x.trim())));
  for (let i = 0; i < uniqueIds.length; i += 100) {
    try {
      await env.VECTORIZE.deleteByIds(uniqueIds.slice(i, i + 100));
    } catch {
      // ignore non-fatal Vectorize delete errors
    }
  }
}

function buildQuizVectorItem(quizRow, sampleQuestions = []) {
  const courseLabel = [quizRow.c_code, quizRow.c_name].filter(Boolean).join(' ');
  const qSummaries = sampleQuestions
    .slice(0, 8)
    .map((q) => stripVectorText(q.content || '', 120))
    .filter((s) => s.length >= 10)
    .join(' ; ');
  const text = stripVectorText(
    [courseLabel, quizRow.title, quizRow.description, qSummaries].filter(Boolean).join(' | '),
    1600,
  );
  if (!text) return null;
  return {
    id: `quiz:${quizRow.id}`,
    text,
    metadata: {
      kind: 'quiz',
      id: String(quizRow.id),
      courseId: String(quizRow.course_id || ''),
      title: stripVectorText(quizRow.title || '', 200),
    },
  };
}

function buildNoteVectorItem(noteRow) {
  const courseLabel = [noteRow.c_code, noteRow.c_name].filter(Boolean).join(' ');
  const text = stripVectorText(
    [courseLabel, noteRow.title, noteRow.summary, stripVectorText(noteRow.content || '', 750)]
      .filter(Boolean)
      .join(' | '),
    1600,
  );
  if (!text) return null;
  return {
    id: `note:${noteRow.id}`,
    text,
    metadata: {
      kind: 'note',
      id: String(noteRow.id),
      courseId: String(noteRow.course_id || ''),
      title: stripVectorText(noteRow.title || '', 200),
    },
  };
}

function buildQuestionVectorItem(qRow, dedupSet = null) {
  const cleanContent = stripVectorText(qRow.content || '', 900);
  if (cleanContent.length < 25) return null;
  const dedupKey = normalizeQuestionDedupKey(cleanContent);
  if (dedupKey.length < 18) return null;
  if (dedupSet) {
    if (dedupSet.has(dedupKey)) return null;
    dedupSet.add(dedupKey);
  }
  let optionsText = '';
  try {
    const parsedOpts =
      typeof qRow.options === 'string' ? JSON.parse(qRow.options) : qRow.options;
    if (Array.isArray(parsedOpts)) {
      optionsText = parsedOpts
        .slice(0, 4)
        .map((o) => stripVectorText(String(o ?? ''), 70))
        .filter(Boolean)
        .join(' / ');
    }
  } catch {
    optionsText = '';
  }
  const passageSnippet = stripVectorText(qRow.passage || '', 220);
  const text = stripVectorText(
    [passageSnippet, cleanContent, optionsText].filter(Boolean).join(' | '),
    1200,
  );
  return {
    id: `q:${qRow.id}`,
    text,
    metadata: {
      kind: 'question',
      id: String(qRow.id),
      quizId: String(qRow.quiz_id || ''),
      courseId: String(qRow.course_id || ''),
      preview: stripVectorText(cleanContent, 240),
    },
  };
}

function sanitizeVectorMetadata(meta) {
  if (!meta || typeof meta !== 'object') return {};
  const clean = {};
  for (const [k, v] of Object.entries(meta)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string') {
      clean[k] = stripVectorText(v, 240);
    } else if (typeof v === 'number') {
      if (Number.isFinite(v)) clean[k] = v;
    } else if (typeof v === 'boolean') {
      clean[k] = v;
    }
  }
  return clean;
}

function isValidVectorId(id) {
  if (typeof id !== 'string' || !id.trim()) return false;
  if (/[\u0000-\u001F\u007F]/.test(id)) return false;
  return new TextEncoder().encode(id).length <= 64;
}

async function upsertVectorItems(env, items) {
  if (!env?.VECTORIZE || !env?.AI || !Array.isArray(items) || items.length === 0) return 0;
  const validItems = items.filter((item) => item && isValidVectorId(item.id) && stripVectorText(item.text, 10).length > 0);
  if (validItems.length === 0) return 0;

  const embeddings = await embedTextsWithWorkersAI(
    env,
    validItems.map((item) => item.text),
  );

  const vectors = [];
  for (let i = 0; i < validItems.length; i++) {
    const rawValues = embeddings[i];
    if (
      !Array.isArray(rawValues) ||
      rawValues.length !== 1024 ||
      !rawValues.every((v) => typeof v === 'number' && Number.isFinite(v))
    ) {
      continue;
    }
    vectors.push({
      id: validItems[i].id,
      values: rawValues,
      metadata: sanitizeVectorMetadata(validItems[i].metadata),
    });
  }

  let upsertedCount = 0;
  for (let i = 0; i < vectors.length; i += 25) {
    const chunk = vectors.slice(i, i + 25);
    try {
      await env.VECTORIZE.upsert(chunk);
      upsertedCount += chunk.length;
    } catch (chunkErr) {
      console.warn('Vectorize chunk upsert failed, retrying per vector:', chunkErr);
      for (const vec of chunk) {
        try {
          await env.VECTORIZE.upsert([vec]);
          upsertedCount += 1;
        } catch (singleErr) {
          console.warn(`Vectorize single vector skipped (${vec.id}):`, singleErr);
        }
      }
    }
  }
  return upsertedCount;
}

export async function syncVectorForQuiz(env, quizId, removedQuestionIds = []) {
  if (!env?.DB || !env?.VECTORIZE || !env?.AI || !quizId) return;
  try {
    const quizRow = await env.DB.prepare(
      `SELECT q.id, q.course_id, q.title, q.description, q.visibility, q.is_archived,
              c.code AS c_code, c.name AS c_name
       FROM quizzes q
       LEFT JOIN courses c ON c.id = q.course_id
       WHERE q.id = ?`,
    )
      .bind(quizId)
      .first();

    const { results: qRows } = await env.DB.prepare(
      'SELECT id, quiz_id, content, passage, options FROM questions WHERE quiz_id = ? ORDER BY order_index ASC',
    )
      .bind(quizId)
      .all();

    if (!quizRow || quizRow.visibility !== 'public' || Boolean(quizRow.is_archived)) {
      await deleteVectorsByIds(env, [
        `quiz:${quizId}`,
        ...(qRows ?? []).map((r) => `q:${r.id}`),
        ...removedQuestionIds.map((id) => `q:${id}`),
      ]);
      return;
    }

    const lockedIds = await getPaidLockedQuizIdsFromD1(env);
    const items = [];
    const quizItem = buildQuizVectorItem(quizRow, qRows ?? []);
    if (quizItem) items.push(quizItem);

    const deleteIds = removedQuestionIds.map((id) => `q:${id}`);
    if (lockedIds.has(quizId)) {
      for (const qr of qRows ?? []) {
        deleteIds.push(`q:${qr.id}`);
      }
    } else {
      const dedupSet = new Set();
      for (const qr of qRows ?? []) {
        const qItem = buildQuestionVectorItem({ ...qr, course_id: quizRow.course_id }, dedupSet);
        if (qItem) items.push(qItem);
        else deleteIds.push(`q:${qr.id}`);
      }
    }

    if (deleteIds.length > 0) {
      await deleteVectorsByIds(env, deleteIds);
    }
    for (let i = 0; i < items.length; i += 35) {
      await upsertVectorItems(env, items.slice(i, i + 35));
    }
  } catch {
    // non-fatal Vectorize background sync error
  }
}

export async function syncVectorForStudyNote(env, noteId) {
  if (!env?.DB || !env?.VECTORIZE || !env?.AI || !noteId) return;
  try {
    const noteRow = await env.DB.prepare(
      `SELECT n.id, n.course_id, n.title, n.summary, n.content,
              c.code AS c_code, c.name AS c_name
       FROM study_notes n
       LEFT JOIN courses c ON c.id = n.course_id
       WHERE n.id = ?`,
    )
      .bind(noteId)
      .first();
    if (!noteRow) {
      await deleteVectorsByIds(env, [`note:${noteId}`]);
      return;
    }
    const item = buildNoteVectorItem(noteRow);
    if (item) {
      await upsertVectorItems(env, [item]);
    }
  } catch {
    // non-fatal Vectorize background sync error
  }
}

export async function handleAdminVectorizeSync(request, env) {
  if (!env?.DB) return jsonResponse({ error: 'D1 database binding missing' }, 500);
  if (!env?.AI || !env?.VECTORIZE) {
    return jsonResponse(
      { error: 'Chưa cấu hình binding AI hoặc VECTORIZE (hnue-quiz-vec) trên Worker.' },
      500,
    );
  }

  const body = await readJsonBodySafe(request);
  const scope = String(body?.scope || 'quizzes').trim().toLowerCase();
  const offset = Math.max(0, Math.floor(Number(body?.offset ?? 0) || 0));
  const limit = Math.min(50, Math.max(1, Math.floor(Number(body?.limit ?? 25) || 25)));

  try {
    if (scope === 'quizzes') {
      const countRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM quizzes WHERE visibility = 'public' AND is_archived = 0",
      ).first();
      const total = Number(countRow?.cnt ?? 0);
      const { results: quizRows } = await env.DB.prepare(
        `SELECT q.id, q.course_id, q.title, q.description, c.code AS c_code, c.name AS c_name
         FROM quizzes q
         LEFT JOIN courses c ON c.id = q.course_id
         WHERE q.visibility = 'public' AND q.is_archived = 0
         ORDER BY q.created_at ASC, q.id ASC
         LIMIT ? OFFSET ?`,
      )
        .bind(limit, offset)
        .all();

      const rows = quizRows ?? [];
      const items = [];
      if (rows.length > 0) {
        const qIds = rows.map((r) => r.id);
        const placeholders = qIds.map(() => '?').join(',');
        const { results: sampleRows } = await env.DB.prepare(
          `SELECT quiz_id, content, order_index FROM questions WHERE quiz_id IN (${placeholders}) AND order_index < 8 ORDER BY order_index ASC`,
        )
          .bind(...qIds)
          .all();
        const byQuiz = new Map();
        for (const sr of sampleRows ?? []) {
          const arr = byQuiz.get(sr.quiz_id) ?? [];
          arr.push(sr);
          byQuiz.set(sr.quiz_id, arr);
        }
        for (const r of rows) {
          const built = buildQuizVectorItem(r, byQuiz.get(r.id) ?? []);
          if (built) items.push(built);
        }
      }

      const processed = await upsertVectorItems(env, items);
      const nextOffset = rows.length === limit && offset + rows.length < total ? offset + rows.length : null;
      return jsonResponse({
        ok: true,
        scope: 'quizzes',
        offset,
        limit,
        fetched: rows.length,
        processed,
        nextOffset,
        hasMore: nextOffset !== null,
        total,
      });
    }

    if (scope === 'notes') {
      const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM study_notes').first();
      const total = Number(countRow?.cnt ?? 0);
      const { results: noteRows } = await env.DB.prepare(
        `SELECT n.id, n.course_id, n.title, n.summary, n.content, c.code AS c_code, c.name AS c_name
         FROM study_notes n
         LEFT JOIN courses c ON c.id = n.course_id
         ORDER BY n.created_at ASC, n.id ASC
         LIMIT ? OFFSET ?`,
      )
        .bind(limit, offset)
        .all();

      const rows = noteRows ?? [];
      const items = rows.map((r) => buildNoteVectorItem(r)).filter(Boolean);
      const processed = await upsertVectorItems(env, items);
      const nextOffset = rows.length === limit && offset + rows.length < total ? offset + rows.length : null;
      return jsonResponse({
        ok: true,
        scope: 'notes',
        offset,
        limit,
        fetched: rows.length,
        processed,
        nextOffset,
        hasMore: nextOffset !== null,
        total,
      });
    }

    if (scope === 'questions') {
      const countRow = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM (
           SELECT 1
           FROM questions q
           JOIN quizzes qz ON qz.id = q.quiz_id
           WHERE qz.visibility = 'public' AND qz.is_archived = 0
             AND LENGTH(TRIM(q.content)) >= 25
           GROUP BY LOWER(TRIM(q.content))
         )`,
      ).first();
      const total = Number(countRow?.cnt ?? 0);

      const { results: qRows } = await env.DB.prepare(
        `SELECT MIN(q.id) AS id, q.quiz_id, q.content, q.passage, q.options, qz.course_id, MIN(q.created_at) AS created_at
         FROM questions q
         JOIN quizzes qz ON qz.id = q.quiz_id
         WHERE qz.visibility = 'public' AND qz.is_archived = 0
           AND LENGTH(TRIM(q.content)) >= 25
         GROUP BY LOWER(TRIM(q.content))
         ORDER BY created_at ASC, id ASC
         LIMIT ? OFFSET ?`,
      )
        .bind(limit, offset)
        .all();

      const rows = qRows ?? [];
      const lockedIds = await getPaidLockedQuizIdsFromD1(env);
      const dedupSet = new Set();
      const items = [];
      for (const r of rows) {
        if (lockedIds.has(r.quiz_id)) continue;
        const built = buildQuestionVectorItem(r, dedupSet);
        if (built) items.push(built);
      }

      const processed = await upsertVectorItems(env, items);
      const nextOffset = rows.length === limit && offset + rows.length < total ? offset + rows.length : null;
      return jsonResponse({
        ok: true,
        scope: 'questions',
        offset,
        limit,
        fetched: rows.length,
        processed,
        nextOffset,
        hasMore: nextOffset !== null,
        total,
      });
    }

    return jsonResponse({ error: 'Invalid scope (expected quizzes, notes, or questions)' }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
}

function formatSnippetKeepLatex(raw, maxLen = 240) {
  if (typeof raw !== 'string' || !raw) return '';
  const wellFormed =
    typeof raw.toWellFormed === 'function'
      ? raw.toWellFormed()
      : raw.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  const cleaned = wellFormed
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return '';
  if (!maxLen) return cleaned;

  const cps = Array.from(cleaned);
  if (cps.length <= maxLen) return cleaned;

  // Locate $...$ and $$...$$ spans so we never slice inside a LaTeX math block
  const spans = [];
  let idx = 0;
  while (idx < cps.length) {
    if (cps[idx] === '\\') {
      idx += 2;
      continue;
    }
    if (cps[idx] === '$') {
      const isDisplay = idx + 1 < cps.length && cps[idx + 1] === '$';
      const delimLen = isDisplay ? 2 : 1;
      let j = idx + delimLen;
      let foundClose = -1;
      while (j < cps.length) {
        if (cps[j] === '\\') {
          j += 2;
          continue;
        }
        if (isDisplay) {
          if (cps[j] === '$' && j + 1 < cps.length && cps[j + 1] === '$') {
            foundClose = j + 2;
            break;
          }
        } else if (cps[j] === '$') {
          foundClose = j + 1;
          break;
        }
        j += 1;
      }
      if (foundClose !== -1) {
        spans.push([idx, foundClose]);
        idx = foundClose;
        continue;
      }
    }
    idx += 1;
  }

  let cut = maxLen;
  for (const [start, end] of spans) {
    if (cut > start && cut < end) {
      if (end <= maxLen + 70) {
        cut = end;
      } else if (start >= Math.floor(maxLen * 0.35)) {
        cut = start;
      } else {
        cut = end;
      }
      break;
    }
  }

  return `${cps.slice(0, cut).join('').trim()}…`;
}

export async function handleSemanticSearch(request, env, ctx, url) {
  if (!env?.DB) return jsonResponse({ error: 'D1 database binding missing' }, 500);
  if (!env?.AI || !env?.VECTORIZE) {
    return jsonResponse({ ok: true, results: [], unavailable: true });
  }

  const rawQ = (url.searchParams.get('q') || '').trim();
  const cleanQ = rawQ.replace(/\s+/g, ' ');
  if (cleanQ.length < 3) {
    return jsonResponse({ error: 'Từ khóa tìm kiếm AI cần ít nhất 3 ký tự' }, 400);
  }

  const rawType = (url.searchParams.get('type') || 'all').trim().toLowerCase();
  const type = ['all', 'quiz', 'note', 'question'].includes(rawType) ? rawType : 'all';
  const rawTrack = (url.searchParams.get('track') || '').trim().toLowerCase();
  const track = rawTrack === 'thpt' || rawTrack === 'university' ? rawTrack : '';
  const topK = Math.min(20, Math.max(1, Math.floor(Number(url.searchParams.get('topK') || 12) || 12)));

  const normalizedCacheKeyUrl = new URL(url.origin);
  normalizedCacheKeyUrl.pathname = '/api/cf/semantic-search';
  normalizedCacheKeyUrl.searchParams.set('q', cleanQ.toLowerCase());
  normalizedCacheKeyUrl.searchParams.set('type', type);
  normalizedCacheKeyUrl.searchParams.set('topK', String(topK));
  if (track) normalizedCacheKeyUrl.searchParams.set('track', track);
  const cache = caches.default;
  const cacheKey = new Request(normalizedCacheKeyUrl.toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) {
    return withCors(cached, { 'X-Cache': 'HIT' });
  }

  const rlKey =
    (request.headers.get('cf-connecting-ip') || '').trim() ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'anon';
  const rl = await checkKvRateLimit(env, {
    scope: 'semantic_search',
    key: rlKey,
    limit: 30,
    windowSeconds: 60,
    message: 'Bạn đang tìm kiếm AI quá nhanh. Vui lòng đợi 1 phút rồi thử lại.',
  });
  if (!rl.allowed) return rateLimitResponse(rl);

  try {
    const [queryVector] = await embedTextsWithWorkersAI(env, [cleanQ.slice(0, 500)]);
    if (!queryVector) {
      return jsonResponse({ ok: true, query: cleanQ, type, results: [] });
    }

    // Vectorize V2 caps topK at 20 when returnMetadata is 'all'
    const vecQueryTopK = 20;
    const vecRes = await env.VECTORIZE.query(queryVector, {
      topK: vecQueryTopK,
      returnMetadata: 'all',
    });
    const rawMatches = Array.isArray(vecRes?.matches) ? vecRes.matches : [];
    const filteredMatches = rawMatches.filter((m) => {
      const kind = m?.metadata?.kind || (String(m?.id || '').startsWith('note:') ? 'note' : String(m?.id || '').startsWith('q:') ? 'question' : 'quiz');
      if (type !== 'all' && kind !== type) return false;
      return Number(m?.score ?? 0) >= 0.25;
    });

    const quizIds = [];
    const noteIds = [];
    const questionIds = [];
    for (const m of filteredMatches) {
      const metaKind = m?.metadata?.kind;
      const metaId = m?.metadata?.id;
      const rawId = String(m?.id || '');
      if (metaKind === 'quiz' || rawId.startsWith('quiz:')) {
        quizIds.push(metaId || rawId.replace(/^quiz:/, ''));
      } else if (metaKind === 'note' || rawId.startsWith('note:')) {
        noteIds.push(metaId || rawId.replace(/^note:/, ''));
      } else if (metaKind === 'question' || rawId.startsWith('q:')) {
        questionIds.push(metaId || rawId.replace(/^q:/, ''));
      }
    }

    const lockedQuizIds = await getPaidLockedQuizIdsFromD1(env);

    const [quizMap, noteMap, questionMap] = await Promise.all([
      (async () => {
        const map = new Map();
        const unique = Array.from(new Set(quizIds.filter(Boolean)));
        if (unique.length === 0) return map;
        const ph = unique.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
          `SELECT q.id, q.title, q.description, q.share_code, q.course_id, q.author_id,
                  q.difficulty, q.purpose, q.language, q.grade_level, q.question_count, q.time_limit_minutes,
                  q.attempt_count, q.rating_avg, q.rating_count, q.is_official,
                  c.code AS c_code, c.name AS c_name, c.category AS c_category, c.school AS c_school,
                  COALESCE(pr.full_name, pp.full_name, '') AS author_name
           FROM quizzes q
           LEFT JOIN courses c ON c.id = q.course_id
           LEFT JOIN profiles pr ON pr.id = q.author_id
           LEFT JOIN profiles_public pp ON pp.id = q.author_id
           WHERE q.id IN (${ph}) AND q.visibility = 'public' AND q.is_archived = 0`,
        )
          .bind(...unique)
          .all();
        for (const row of results ?? []) map.set(row.id, row);
        return map;
      })(),
      (async () => {
        const map = new Map();
        const unique = Array.from(new Set(noteIds.filter(Boolean)));
        if (unique.length === 0) return map;
        const ph = unique.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
          `SELECT n.id, n.title, n.summary, n.course_id, n.author_id, n.language, n.grade_level, n.is_official,
                  c.code AS c_code, c.name AS c_name, c.category AS c_category, c.school AS c_school,
                  COALESCE(pr.full_name, pp.full_name, '') AS author_name
           FROM study_notes n
           LEFT JOIN courses c ON c.id = n.course_id
           LEFT JOIN profiles pr ON pr.id = n.author_id
           LEFT JOIN profiles_public pp ON pp.id = n.author_id
           WHERE n.id IN (${ph})`,
        )
          .bind(...unique)
          .all();
        for (const row of results ?? []) map.set(row.id, row);
        return map;
      })(),
      (async () => {
        const map = new Map();
        const unique = Array.from(new Set(questionIds.filter(Boolean)));
        if (unique.length === 0) return map;
        const ph = unique.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
          `SELECT qs.id, qs.quiz_id, qs.content, qs.passage, qs.options, qs.question_type,
                  qz.title AS qz_title, qz.description AS qz_description,
                  qz.share_code AS qz_share_code, qz.course_id AS qz_course_id,
                  qz.author_id AS qz_author_id, qz.difficulty AS qz_difficulty,
                  qz.purpose AS qz_purpose, qz.language AS qz_language, qz.grade_level AS qz_grade_level,
                  qz.question_count AS qz_question_count, qz.time_limit_minutes AS qz_time_limit_minutes,
                  qz.attempt_count AS qz_attempt_count, qz.rating_avg AS qz_rating_avg,
                  qz.rating_count AS qz_rating_count, qz.is_official AS qz_is_official,
                  c.code AS c_code, c.name AS c_name, c.category AS c_category, c.school AS c_school,
                  COALESCE(pr.full_name, pp.full_name, '') AS author_name
           FROM questions qs
           JOIN quizzes qz ON qz.id = qs.quiz_id
           LEFT JOIN courses c ON c.id = qz.course_id
           LEFT JOIN profiles pr ON pr.id = qz.author_id
           LEFT JOIN profiles_public pp ON pp.id = qz.author_id
           WHERE qs.id IN (${ph}) AND qz.visibility = 'public' AND qz.is_archived = 0`,
        )
          .bind(...unique)
          .all();
        for (const row of results ?? []) map.set(row.id, row);
        return map;
      })(),
    ]);

    const items = [];
    for (const m of filteredMatches) {
      if (items.length >= topK) break;
      const metaKind = m?.metadata?.kind;
      const rawId = String(m?.id || '');
      const id = String(m?.metadata?.id || rawId.replace(/^(quiz:|note:|q:)/, ''));
      const score = Number(m?.score ?? 0);

      if (metaKind === 'quiz' || rawId.startsWith('quiz:')) {
        const q = quizMap.get(id);
        if (!q) continue;
        if (track) {
          const itemIsThpt = isThptWorkerCourseRow({ code: q.c_code, school: q.c_school });
          if (track === 'thpt' ? !itemIsThpt : itemIsThpt) continue;
        }
        items.push({
          kind: 'quiz',
          id: q.id,
          quizId: q.id,
          score,
          title: q.title,
          snippet: formatSnippetKeepLatex(q.description || '', 220),
          description: formatSnippetKeepLatex(q.description || '', 800),
          courseId: q.course_id || null,
          courseCode: q.c_code || null,
          courseName: q.c_name || null,
          courseCategory: q.c_category || null,
          authorId: q.author_id || null,
          authorName: q.author_name || null,
          difficulty: q.difficulty || 'medium',
          purpose: q.purpose || 'exam',
          language: q.language || 'vi',
          gradeLevel: q.grade_level || null,
          questionCount: Number(q.question_count ?? 0),
          timeLimitMinutes: Number(q.time_limit_minutes ?? 0),
          attemptCount: Number(q.attempt_count ?? 0),
          ratingAvg: Number(q.rating_avg ?? 0),
          ratingCount: Number(q.rating_count ?? 0),
          shareCode: q.share_code || null,
          isOfficial: Boolean(q.is_official),
        });
      } else if (metaKind === 'note' || rawId.startsWith('note:')) {
        const n = noteMap.get(id);
        if (!n) continue;
        if (track) {
          const itemIsThpt = isThptWorkerCourseRow({ code: n.c_code, school: n.c_school });
          if (track === 'thpt' ? !itemIsThpt : itemIsThpt) continue;
        }
        items.push({
          kind: 'note',
          id: n.id,
          noteId: n.id,
          score,
          title: n.title,
          snippet: formatSnippetKeepLatex(n.summary || '', 240),
          fullContent: formatSnippetKeepLatex(n.summary || '', 1000),
          courseId: n.course_id || null,
          courseCode: n.c_code || null,
          courseName: n.c_name || null,
          courseCategory: n.c_category || null,
          authorId: n.author_id || null,
          authorName: n.author_name || null,
          language: n.language || 'vi',
          gradeLevel: n.grade_level || null,
          isOfficial: Boolean(n.is_official),
        });
      } else if (metaKind === 'question' || rawId.startsWith('q:')) {
        const qr = questionMap.get(id);
        if (!qr || lockedQuizIds.has(qr.quiz_id)) continue;
        if (track) {
          const itemIsThpt = isThptWorkerCourseRow({ code: qr.c_code, school: qr.c_school });
          if (track === 'thpt' ? !itemIsThpt : itemIsThpt) continue;
        }
        let parsedOptions = [];
        try {
          const rawOpts = typeof qr.options === 'string' ? JSON.parse(qr.options) : qr.options;
          if (Array.isArray(rawOpts)) {
            parsedOptions = rawOpts.slice(0, 6).map((opt) => formatSnippetKeepLatex(String(opt ?? ''), 160));
          }
        } catch {
          parsedOptions = [];
        }
        items.push({
          kind: 'question',
          id: qr.id,
          quizId: qr.quiz_id,
          score,
          title: qr.qz_title,
          snippet: formatSnippetKeepLatex(qr.content || '', 240),
          fullContent: formatSnippetKeepLatex(qr.content || '', 1800),
          description: formatSnippetKeepLatex(qr.qz_description || '', 600),
          options: parsedOptions,
          courseId: qr.qz_course_id || null,
          courseCode: qr.c_code || null,
          courseName: qr.c_name || null,
          courseCategory: qr.c_category || null,
          authorId: qr.qz_author_id || null,
          authorName: qr.author_name || null,
          difficulty: qr.qz_difficulty || 'medium',
          purpose: qr.qz_purpose || 'exam',
          language: qr.qz_language || 'vi',
          gradeLevel: qr.qz_grade_level || null,
          questionCount: Number(qr.qz_question_count ?? 0),
          timeLimitMinutes: Number(qr.qz_time_limit_minutes ?? 0),
          attemptCount: Number(qr.qz_attempt_count ?? 0),
          ratingAvg: Number(qr.qz_rating_avg ?? 0),
          ratingCount: Number(qr.qz_rating_count ?? 0),
          shareCode: qr.qz_share_code || null,
          isOfficial: Boolean(qr.qz_is_official),
        });
      }
    }

    const res = new Response(
      JSON.stringify({ ok: true, query: cleanQ, type, results: items }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=60',
          'X-Cache': 'MISS',
        },
      },
    );
    ctx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => {}));
    return res;
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
}

export async function handleSemanticRecommend(request, env) {
  if (!env?.DB) return jsonResponse({ error: 'D1 database binding missing' }, 500);
  if (!env?.AI || !env?.VECTORIZE) {
    return jsonResponse({ ok: true, recommendations: [], unavailable: true });
  }

  const body = await readJsonBodySafe(request);
  const rawTexts = Array.isArray(body?.texts)
    ? body.texts.filter((x) => typeof x === 'string' && x.trim()).slice(0, 12)
    : [];
  const questionIds = Array.isArray(body?.questionIds)
    ? body.questionIds.filter((x) => typeof x === 'string' && x.trim()).slice(0, 15)
    : [];
  const excludeQuizIds = new Set(
    Array.isArray(body?.excludeQuizIds)
      ? body.excludeQuizIds.filter((x) => typeof x === 'string' && x.trim())
      : [],
  );
  const limit = Math.min(5, Math.max(1, Math.floor(Number(body?.limit ?? 3) || 3)));

  try {
    const snippets = rawTexts.map((t) => stripVectorText(t, 220)).filter((t) => t.length >= 10);
    if (snippets.length < 4 && questionIds.length > 0) {
      const ph = questionIds.map(() => '?').join(',');
      const { results: qRows } = await env.DB.prepare(
        `SELECT content FROM questions WHERE id IN (${ph})`,
      )
        .bind(...questionIds)
        .all();
      for (const qr of qRows ?? []) {
        const clean = stripVectorText(qr.content || '', 220);
        if (clean.length >= 10) snippets.push(clean);
      }
    }

    const gapText = stripVectorText(snippets.join(' | '), 1500);
    if (gapText.length < 10) {
      return jsonResponse({ ok: true, recommendations: [] });
    }

    const [queryVector] = await embedTextsWithWorkersAI(env, [gapText]);
    if (!queryVector) {
      return jsonResponse({ ok: true, recommendations: [] });
    }

    const vecRes = await env.VECTORIZE.query(queryVector, {
      topK: 20,
      returnMetadata: 'all',
    });
    const matches = Array.isArray(vecRes?.matches) ? vecRes.matches : [];

    // Aggregate best matching score & snippet per candidate quizId
    const quizCandidates = new Map();
    for (const m of matches) {
      const kind = m?.metadata?.kind;
      let qid = null;
      let matchedSnippet = '';
      if (kind === 'quiz') {
        qid = m?.metadata?.id || String(m?.id || '').replace(/^quiz:/, '');
      } else if (kind === 'question') {
        qid = m?.metadata?.quizId || null;
        matchedSnippet = String(m?.metadata?.preview || '');
      }
      if (!qid || excludeQuizIds.has(qid)) continue;
      const score = Number(m?.score ?? 0);
      if (score < 0.25) continue;
      const prev = quizCandidates.get(qid);
      if (!prev || score > prev.score) {
        quizCandidates.set(qid, {
          quizId: qid,
          score,
          matchedSnippet: matchedSnippet || prev?.matchedSnippet || '',
        });
      }
    }

    const candidateIds = Array.from(quizCandidates.keys());
    if (candidateIds.length === 0) {
      return jsonResponse({ ok: true, recommendations: [] });
    }

    const ph = candidateIds.map(() => '?').join(',');
    const { results: qzRows } = await env.DB.prepare(
      `SELECT q.id, q.title, q.description, q.share_code, q.course_id, q.question_count, q.time_limit_minutes, q.difficulty, q.is_official,
              c.code AS c_code, c.name AS c_name
       FROM quizzes q
       LEFT JOIN courses c ON c.id = q.course_id
       WHERE q.id IN (${ph}) AND q.visibility = 'public' AND q.is_archived = 0`,
    )
      .bind(...candidateIds)
      .all();

    const preferredCourseId = typeof body?.courseId === 'string' && body.courseId.trim() ? body.courseId.trim() : null;
    const lockedIds = await getPaidLockedQuizIdsFromD1(env);

    const recommendations = (qzRows ?? [])
      .filter((r) => !lockedIds.has(r.id))
      .map((r) => {
        const cand = quizCandidates.get(r.id);
        const rawScore = cand?.score ?? 0;
        const boost = preferredCourseId && r.course_id === preferredCourseId ? 0.04 : 0;
        return {
          id: r.id,
          title: r.title,
          description: stripVectorText(r.description || '', 160),
          share_code: r.share_code || null,
          course_id: r.course_id || null,
          course_code: r.c_code || null,
          course_name: r.c_name || null,
          question_count: Number(r.question_count ?? 0),
          time_limit_minutes: Number(r.time_limit_minutes ?? 0),
          difficulty: r.difficulty || 'medium',
          is_official: Boolean(r.is_official),
          score: rawScore,
          _rank: rawScore + boost,
          matchedSnippet: cand?.matchedSnippet || '',
        };
      })
      .sort((a, b) => b._rank - a._rank)
      .slice(0, limit)
      .map(({ _rank, ...rest }) => rest);

    return jsonResponse({ ok: true, recommendations });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
}

export async function handleAdminVectorizeSyncRoute(request, env, url) {
  // 3c-5. Admin Vectorize Batch Sync (supports x-sync-secret OR Admin JWT)
  if (url.pathname === '/api/cf/admin/vectorize-sync' && request.method === 'POST') {
    const secretHeader = request.headers.get('x-sync-secret');
    const hasSecret = Boolean(
      (env.SYNC_SECRET && secretHeader === env.SYNC_SECRET) ||
        (env.SUPABASE_SERVICE_ROLE_KEY && secretHeader === env.SUPABASE_SERVICE_ROLE_KEY),
    );
    if (!hasSecret) {
      const authUser = await verifySupabaseJwt(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Unauthorized: invalid or missing Supabase JWT' }, 401);
      }
      if (!isAdminUser(authUser)) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }
    }
    return await handleAdminVectorizeSync(request, env);
  }
  return null;
}
