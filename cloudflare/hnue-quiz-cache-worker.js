import { DurableObject } from 'cloudflare:workers';

/**
 * Cloudflare Worker: hnue-quiz-cache (D1 Read-Replica + R2 JSON CDN Sync + PostgREST Edge Cache + Edge TTS + Site Notice + RealtimeHub DO)
 * Bindings expected in Cloudflare Dashboard:
 *   - D1 Database binding: DB (pointing to `hnue-quiz-public`)
 *   - R2 Bucket binding: R2_CDN (pointing to `hnue-quiz-cdn`, custom domain: https://cdn.iamjulies.id.vn)
 *   - Optional Secrets / Env Vars:
 *       SUPABASE_ORIGIN (default: https://tmkhcachbvsrzfvisrub.supabase.co)
 *       SUPABASE_SERVICE_ROLE_KEY (for /d1/sync & /r2/rebuild)
 *       SUPABASE_ANON_KEY (for verifying user JWT on /d1/sync)
 *       SYNC_SECRET (for webhook / admin /r2/rebuild calls)
 *       USE_D1_READ (default: 'true'; set 'false' for instant rollback to SUPABASE_ORIGIN)
 */

const DEFAULT_SUPABASE_ORIGIN = 'https://tmkhcachbvsrzfvisrub.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_81MENZ627nEvwKbhHls68Q_sHbs1WZj';
const R2_CACHE_CONTROL = 'public, max-age=30, s-maxage=120';

function buildSupabaseHeaders(supaKey) {
  const headers = { apikey: supaKey };
  if (typeof supaKey === 'string' && supaKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${supaKey}`;
  }
  return headers;
}

const ALLOWED_PUBLIC_TABLES = new Set([
  'courses',
  'quizzes',
  'questions',
  'study_notes',
  'quiz_collections',
  'quiz_collection_items',
  'preset_messages',
  'donations',
  'quiz_ratings',
  'app_reviews',
  'profiles_public',
]);

const D1_TABLES = new Set([
  'courses',
  'quizzes',
  'questions',
  'study_notes',
  'quiz_collections',
  'quiz_collection_items',
  'preset_messages',
  'donations',
  'quiz_ratings',
  'app_reviews',
  'profiles_public',
]);

const PROFILES_PUBLIC_COLS = [
  'id',
  'full_name',
  'student_class',
  'school',
  'avatar_url',
  'updated_at',
];
const PROFILES_PUBLIC_COL_SET = new Set(PROFILES_PUBLIC_COLS);

const TABLE_CACHE_CONTROL = {
  courses: 'public, s-maxage=300, stale-while-revalidate=60',
  quizzes: 'public, s-maxage=120, stale-while-revalidate=30',
  questions: 'public, s-maxage=120, stale-while-revalidate=30',
  study_notes: 'public, s-maxage=300, stale-while-revalidate=60',
  quiz_collections: 'public, s-maxage=120, stale-while-revalidate=30',
  quiz_collection_items: 'public, s-maxage=120, stale-while-revalidate=30',
  preset_messages: 'public, s-maxage=300, stale-while-revalidate=60',
  donations: 'public, s-maxage=60, stale-while-revalidate=30',
  quiz_ratings: 'public, s-maxage=60, stale-while-revalidate=30',
  app_reviews: 'public, s-maxage=60, stale-while-revalidate=30',
  profiles_public: 'public, s-maxage=120, stale-while-revalidate=30',
};

// Tracks recent Edge cache URLs per table in this Worker isolate so /d1/sync can purge them immediately
const recentCacheUrlsByTable = new Map();

function rememberCacheUrl(table, urlString) {
  let set = recentCacheUrlsByTable.get(table);
  if (!set) {
    set = new Set();
    recentCacheUrlsByTable.set(table, set);
  }
  set.add(urlString);
  if (set.size > 200) {
    const first = set.values().next().value;
    set.delete(first);
  }
}

async function purgeEdgeCacheForTable(table) {
  const cache = caches.default;
  const targets = new Set([table]);
  if (table === 'quizzes') {
    targets.add('questions');
    targets.add('quiz_collections');
    targets.add('quiz_collection_items');
  } else if (table === 'quiz_collections') {
    targets.add('quiz_collection_items');
  } else if (table === 'quiz_ratings') {
    targets.add('quizzes');
  } else if (table === 'profiles_public') {
    targets.add('donations');
    targets.add('quiz_ratings');
    targets.add('app_reviews');
    targets.add('quizzes');
    targets.add('study_notes');
    targets.add('quiz_collections');
  }
  let deleted = 0;
  for (const t of targets) {
    const urls = recentCacheUrlsByTable.get(t);
    if (!urls) continue;
    for (const u of urls) {
      const ok = await cache.delete(new Request(u, { method: 'GET' }));
      if (ok) deleted++;
    }
    urls.clear();
  }
  return deleted;
}

const JSON_COLUMNS = new Set([
  'options',
  'correct_indices',
  'tf_answers',
  'short_answers',
  'match_items',
  'question_types_summary',
  'tags',
]);

const BOOLEAN_COLUMNS = new Set([
  'is_official',
  'is_archived',
  'is_author_featured',
  'shuffle_questions',
  'shuffle_options',
  'is_active',
  'is_anonymous',
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'apikey, authorization, content-type, x-client-info, prefer, range, accept-profile, x-d1-bypass, x-sync-secret, x-gemini-api-key',
  'Access-Control-Expose-Headers': 'content-range, x-cache, x-data-source, x-tts-provider',
};

const APP_ADMIN_EMAILS = new Set([
  'duwchao@gmail.com',
  'stu765211004@hnue.edu.vn',
]);

const USER_JSON_COLUMNS = new Set([
  'streak_freeze_dates',
  'social_links',
  'selected_indices',
  'tf_selected',
  'match_answers',
  'draft_payload',
  'metadata',
  'answers_json',
]);

const USER_BOOLEAN_COLUMNS = new Set([
  'show_active_status',
  'is_correct',
  'is_mastered',
  'is_read',
]);

function withCors(response, extraHeaders = {}) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function parseValueLiteral(raw) {
  if (raw === 'true') return 1;
  if (raw === 'false') return 0;
  if (raw === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
}

function splitTopLevelCommas(str) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseRowFields(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (JSON_COLUMNS.has(k)) {
      if (typeof v === 'string') {
        try {
          out[k] = JSON.parse(v);
        } catch {
          out[k] = v;
        }
      } else {
        out[k] = v;
      }
    } else if (BOOLEAN_COLUMNS.has(k)) {
      out[k] = Boolean(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function pickColumns(obj, colList) {
  if (!obj || typeof obj !== 'object') return obj;
  if (!colList || colList.includes('*')) return obj;
  const out = {};
  for (const c of colList) {
    if (c in obj) out[c] = obj[c];
  }
  return out;
}

const VALID_COL_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function buildWhereClause(searchParams, table) {
  const clauses = [];
  const bindings = [];

  for (const [key, value] of searchParams.entries()) {
    if (
      key === 'select' ||
      key === 'order' ||
      key === 'limit' ||
      key === 'offset' ||
      key === 'on_conflict' ||
      key === '_cb' ||
      key === 'fresh'
    ) {
      continue;
    }

    if (key === 'or') {
      const inner = value.replace(/^\(/, '').replace(/\)$/, '');
      const parts = splitTopLevelCommas(inner);
      const orClauses = [];
      for (const p of parts) {
        const firstDot = p.indexOf('.');
        const secondDot = p.indexOf('.', firstDot + 1);
        if (firstDot === -1 || secondDot === -1) return null;
        const col = p.slice(0, firstDot);
        const op = p.slice(firstDot + 1, secondDot);
        const rhs = p.slice(secondDot + 1);
        if (!VALID_COL_RE.test(col)) return null;
        if (table === 'profiles_public' && !PROFILES_PUBLIC_COL_SET.has(col)) return null;
        if (op === 'eq') {
          orClauses.push(`${col} = ?`);
          bindings.push(parseValueLiteral(rhs));
        } else if (op === 'ilike') {
          orClauses.push(`LOWER(${col}) LIKE LOWER(?)`);
          bindings.push(rhs.replace(/\*/g, '%'));
        } else {
          return null;
        }
      }
      if (orClauses.length > 0) clauses.push(`(${orClauses.join(' OR ')})`);
      continue;
    }

    if (!VALID_COL_RE.test(key)) return null;
    if (table === 'profiles_public' && !PROFILES_PUBLIC_COL_SET.has(key)) return null;

    if (value.startsWith('eq.')) {
      const rhs = parseValueLiteral(value.slice(3));
      clauses.push(`${key} = ?`);
      bindings.push(rhs);
    } else if (value.startsWith('neq.')) {
      const rhs = parseValueLiteral(value.slice(4));
      clauses.push(`${key} != ?`);
      bindings.push(rhs);
    } else if (value.startsWith('is.')) {
      const rhs = value.slice(3).toLowerCase();
      if (rhs === 'null') clauses.push(`${key} IS NULL`);
      else if (rhs === 'true') clauses.push(`${key} = 1`);
      else if (rhs === 'false') clauses.push(`${key} = 0`);
      else return null;
    } else if (value.startsWith('not.is.')) {
      const rhs = value.slice(7).toLowerCase();
      if (rhs === 'null') clauses.push(`${key} IS NOT NULL`);
      else return null;
    } else if (value.startsWith('ilike.')) {
      clauses.push(`LOWER(${key}) LIKE LOWER(?)`);
      bindings.push(value.slice(6).replace(/\*/g, '%'));
    } else if (value.startsWith('in.(') && value.endsWith(')')) {
      const items = value
        .slice(4, -1)
        .split(',')
        .map((s) => s.trim().replace(/^"(.*)"$/, '$1'))
        .filter(Boolean);
      if (items.length === 0) {
        clauses.push('1 = 0');
      } else {
        clauses.push(`${key} IN (${items.map(() => '?').join(', ')})`);
        bindings.push(...items.map(parseValueLiteral));
      }
    } else if (value.startsWith('gte.')) {
      clauses.push(`${key} >= ?`);
      bindings.push(parseValueLiteral(value.slice(4)));
    } else if (value.startsWith('lte.')) {
      clauses.push(`${key} <= ?`);
      bindings.push(parseValueLiteral(value.slice(4)));
    } else {
      return null;
    }
  }

  if (table === 'quizzes' && !searchParams.has('visibility')) {
    clauses.push(`visibility = 'public'`);
  }
  if (table === 'quiz_collections' && !searchParams.has('visibility')) {
    clauses.push(`visibility = 'public'`);
  }
  if (table === 'donations') {
    clauses.push(`status = 'paid'`);
  }

  return {
    sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    bindings,
  };
}

function parseSelectSpec(selectParam) {
  const tokens = splitTopLevelCommas(selectParam || '*');
  const baseCols = [];
  const embeds = [];

  for (const tok of tokens) {
    const parenIdx = tok.indexOf('(');
    if (parenIdx === -1) {
      baseCols.push(tok);
      continue;
    }
    const prefix = tok.slice(0, parenIdx).trim();
    const inner = tok.slice(parenIdx + 1, tok.lastIndexOf(')')).trim();
    const colonIdx = prefix.indexOf(':');
    const alias = colonIdx >= 0 ? prefix.slice(0, colonIdx).trim() : prefix;
    const targetRaw = colonIdx >= 0 ? prefix.slice(colonIdx + 1).trim() : prefix;
    const targetTable = targetRaw.split('!')[0].trim();
    const cols = splitTopLevelCommas(inner);
    embeds.push({ alias, targetTable, cols });
  }

  return { baseCols, embeds };
}

function expandQuestionTypesSummary(summary, fallbackCount = 0) {
  const expanded = [];
  if (summary && typeof summary === 'object') {
    for (const [qType, cnt] of Object.entries(summary)) {
      const n = Number(cnt) || 0;
      for (let i = 0; i < n; i++) expanded.push({ question_type: qType });
    }
  }
  if (expanded.length === 0 && fallbackCount > 0) {
    for (let i = 0; i < fallbackCount; i++) expanded.push({ question_type: 'mcq' });
  }
  return expanded;
}

async function handleD1PostgrestGet(request, env, table, url) {
  if (!env.DB || !D1_TABLES.has(table)) return null;

  const where = buildWhereClause(url.searchParams, table);
  if (!where || where.bindings.length > 90) return null;

  const selectSpec = parseSelectSpec(url.searchParams.get('select') || '*');
  if (table === 'profiles_public' && selectSpec.embeds.length > 0) return null;

  let orderSql = '';
  const orderParam = url.searchParams.get('order');
  if (orderParam) {
    const orderParts = [];
    for (const part of orderParam.split(',')) {
      const segs = part.trim().split('.');
      const col = segs[0];
      if (!VALID_COL_RE.test(col)) return null;
      if (table === 'profiles_public' && !PROFILES_PUBLIC_COL_SET.has(col)) return null;
      const dir = segs[1]?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
      orderParts.push(`${col} ${dir}`);
    }
    if (orderParts.length > 0) orderSql = `ORDER BY ${orderParts.join(', ')}`;
  }

  const limitParam = url.searchParams.get('limit');
  const offsetParam = url.searchParams.get('offset');
  const limitNum = limitParam && /^\d+$/.test(limitParam) ? Math.min(Number(limitParam), 1000) : null;
  const offsetNum = offsetParam && /^\d+$/.test(offsetParam) ? Number(offsetParam) : null;
  const limitSql = limitNum !== null ? `LIMIT ${limitNum}` : '';
  const offsetSql = offsetNum !== null ? `OFFSET ${offsetNum}` : '';

  const baseSelectColsSql =
    table === 'profiles_public' ? PROFILES_PUBLIC_COLS.join(', ') : '*';
  const sql = `SELECT ${baseSelectColsSql} FROM ${table} ${where.sql} ${orderSql} ${limitSql} ${offsetSql}`;
  const { results } = await env.DB.prepare(sql).bind(...where.bindings).all();

  if (!results) return null;

  const parsedRows = results.map(parseRowFields);
  if (table === 'profiles_public') {
    const filteredBaseCols = selectSpec.baseCols.includes('*')
      ? PROFILES_PUBLIC_COLS
      : selectSpec.baseCols.filter((c) => PROFILES_PUBLIC_COL_SET.has(c));
    selectSpec.baseCols =
      filteredBaseCols.length > 0 ? filteredBaseCols : ['id'];
  }

  let lockedQuizIdsCache = null;
  const getLockedSet = async () => {
    if (!lockedQuizIdsCache) {
      lockedQuizIdsCache = await getPaidLockedQuizIdsFromD1(env);
    }
    return lockedQuizIdsCache;
  };

  if (table === 'questions' && parsedRows.length > 0) {
    const lockedSet = await getLockedSet();
    if (lockedSet.size > 0) {
      for (let i = parsedRows.length - 1; i >= 0; i--) {
        if (lockedSet.has(parsedRows[i].quiz_id)) {
          parsedRows.splice(i, 1);
        }
      }
    }
  }

  for (const embed of selectSpec.embeds) {
    if (embed.targetTable === 'courses') {
      const courseIds = Array.from(new Set(parsedRows.map((r) => r.course_id).filter(Boolean)));
      const courseMap = new Map();
      if (courseIds.length > 0) {
        const { results: cRows } = await env.DB.prepare(
          `SELECT * FROM courses WHERE id IN (${courseIds.map(() => '?').join(',')})`,
        )
          .bind(...courseIds)
          .all();
        for (const c of cRows ?? []) {
          const parsedC = parseRowFields(c);
          courseMap.set(parsedC.id, pickColumns(parsedC, embed.cols));
        }
      }
      for (const r of parsedRows) {
        r[embed.alias] = r.course_id ? (courseMap.get(r.course_id) ?? null) : null;
      }
    } else if (embed.targetTable === 'profiles' || embed.targetTable === 'profiles_public') {
      const fkCol =
        table === 'donations' || table === 'quiz_ratings' || table === 'app_reviews'
          ? 'user_id'
          : 'author_id';
      const profileIds = Array.from(new Set(parsedRows.map((r) => r[fkCol]).filter(Boolean)));
      const profMap = new Map();
      for (let i = 0; i < profileIds.length; i += 80) {
        const chunk = profileIds.slice(i, i + 80);
        const { results: pRows } = await env.DB.prepare(
          `SELECT id, full_name, student_class, school, avatar_url, updated_at FROM profiles_public WHERE id IN (${chunk.map(() => '?').join(',')})`,
        )
          .bind(...chunk)
          .all();
        for (const p of pRows ?? []) {
          profMap.set(p.id, pickColumns(p, embed.cols));
        }
      }
      for (const r of parsedRows) {
        r[embed.alias] = r[fkCol] ? (profMap.get(r[fkCol]) ?? null) : null;
      }
    } else if (embed.targetTable === 'questions' && table === 'quizzes') {
      const quizIds = parsedRows.map((r) => r.id).filter(Boolean);
      const isCountOnly = embed.cols.length === 1 && embed.cols[0] === 'count';
      const isTypesOnly =
        embed.cols.length > 0 &&
        embed.cols.every((c) => c === 'question_type' || c === 'id');

      if (isCountOnly) {
        for (const r of parsedRows) {
          r[embed.alias] = [{ count: Number(r.question_count ?? 0) }];
        }
      } else if (isTypesOnly) {
        for (const r of parsedRows) {
          r[embed.alias] = expandQuestionTypesSummary(
            r.question_types_summary,
            Number(r.question_count ?? 0),
          );
        }
      } else if (quizIds.length > 0) {
        const lockedSet = await getLockedSet();
        const unlockedQuizIds = quizIds.filter((qid) => !lockedSet.has(qid));
        const qCols = embed.cols.filter((c) => VALID_COL_RE.test(c));
        const selectQCols = qCols.length > 0 ? Array.from(new Set(['quiz_id', ...qCols])).join(',') : '*';
        const qMap = new Map();
        for (let i = 0; i < unlockedQuizIds.length; i += 80) {
          const chunk = unlockedQuizIds.slice(i, i + 80);
          const { results: qRows } = await env.DB.prepare(
            `SELECT ${selectQCols} FROM questions WHERE quiz_id IN (${chunk.map(() => '?').join(',')}) ORDER BY order_index ASC`,
          )
            .bind(...chunk)
            .all();
          for (const q of qRows ?? []) {
            const parsedQ = parseRowFields(q);
            const list = qMap.get(parsedQ.quiz_id) ?? [];
            list.push(pickColumns(parsedQ, embed.cols));
            qMap.set(parsedQ.quiz_id, list);
          }
        }
        for (const r of parsedRows) {
          r[embed.alias] = lockedSet.has(r.id) ? [] : (qMap.get(r.id) ?? []);
        }
      }
    } else if (embed.targetTable === 'quizzes' && table === 'quiz_collection_items') {
      const quizIds = Array.from(new Set(parsedRows.map((r) => r.quiz_id).filter(Boolean)));
      if (quizIds.length > 0) {
        const { results: qzRows } = await env.DB.prepare(
          `SELECT * FROM quizzes WHERE id IN (${quizIds.map(() => '?').join(',')})`,
        )
          .bind(...quizIds)
          .all();
        const qzParsed = (qzRows ?? []).map(parseRowFields);
        const cIds = Array.from(new Set(qzParsed.map((q) => q.course_id).filter(Boolean)));
        const aIds = Array.from(new Set(qzParsed.map((q) => q.author_id).filter(Boolean)));
        const cMap = new Map();
        const aMap = new Map();
        if (cIds.length > 0) {
          const { results: cRows } = await env.DB.prepare(
            `SELECT id, code, name, category, icon, color FROM courses WHERE id IN (${cIds.map(() => '?').join(',')})`,
          )
            .bind(...cIds)
            .all();
          for (const c of cRows ?? []) cMap.set(c.id, c);
        }
        if (aIds.length > 0) {
          const { results: aRows } = await env.DB.prepare(
            `SELECT id, full_name, student_class, school, avatar_url FROM profiles_public WHERE id IN (${aIds.map(() => '?').join(',')})`,
          )
            .bind(...aIds)
            .all();
          for (const a of aRows ?? []) aMap.set(a.id, a);
        }
        const qzMap = new Map();
        for (const qz of qzParsed) {
          qz.course = qz.course_id ? (cMap.get(qz.course_id) ?? null) : null;
          qz.author = qz.author_id ? (aMap.get(qz.author_id) ?? null) : null;
          qzMap.set(qz.id, qz);
        }
        for (const r of parsedRows) {
          r[embed.alias] = qzMap.get(r.quiz_id) ?? null;
        }
      }
    } else if (embed.targetTable === 'attempts' && table === 'quizzes') {
      if (embed.cols.length === 1 && embed.cols[0] === 'count') {
        for (const r of parsedRows) {
          r[embed.alias] = [{ count: Number(r.attempt_count ?? 0) }];
        }
      } else {
        return null;
      }
    } else {
      return null;
    }
  }

  const finalRows = selectSpec.baseCols.includes('*')
    ? parsedRows
    : parsedRows.map((r) => {
        const picked = pickColumns(r, selectSpec.baseCols);
        for (const embed of selectSpec.embeds) {
          picked[embed.alias] = r[embed.alias];
        }
        return picked;
      });

  const acceptHeader = request.headers.get('accept') || '';
  const wantsSingle = acceptHeader.includes('application/vnd.pgrst.object+json');
  const preferHeader = request.headers.get('prefer') || '';
  const extraHeaders = {
    'X-Data-Source': 'cloudflare-d1',
    'Cache-Control': TABLE_CACHE_CONTROL[table] || 'public, s-maxage=180',
  };

  if (preferHeader.includes('count=exact')) {
    let total = finalRows.length;
    if (where.sql || limitNum !== null || offsetNum !== null) {
      const { cnt } = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM ${table} ${where.sql}`)
        .bind(...where.bindings)
        .first();
      total = Number(cnt ?? finalRows.length);
    }
    extraHeaders['Content-Range'] =
      finalRows.length > 0 ? `0-${finalRows.length - 1}/${total}` : `*/${total}`;
  }

  if (wantsSingle) {
    if (finalRows.length === 0) {
      return jsonResponse(
        { code: 'PGRST116', details: 'The result contains 0 rows', message: 'JSON object requested, multiple (or no) rows returned' },
        406,
        extraHeaders,
      );
    }
    return jsonResponse(finalRows[0], 200, extraHeaders);
  }

  return jsonResponse(finalRows, 200, extraHeaders);
}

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
  return track === 'thpt' ? 'catalog/daily-content-thpt.json' : 'catalog/daily-content.json';
}

function buildDailyContentPrompt(track, todayVN) {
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

async function ensureDailyContent(env, options = {}) {
  const [university, thpt] = await Promise.all([
    ensureSingleDailyContent(env, 'university', options),
    ensureSingleDailyContent(env, 'thpt', options),
  ]);
  return {
    ok: Boolean(university.ok || thpt.ok),
    university,
    thpt,
  };
}

async function rebuildR2CoursesCatalog(env) {
  if (!env.DB || !env.R2_CDN) return 0;
  const { results } = await env.DB.prepare(
    'SELECT * FROM courses ORDER BY is_official DESC, code ASC',
  ).all();
  const rows = (results ?? []).map(parseRowFields);
  await putR2Json(env, 'catalog/courses.json', rows);
  return rows.length;
}

async function isD1LeaderboardSourceEnabled(env) {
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

async function rebuildR2QuizzesCatalog(env) {
  if (!env.DB || !env.R2_CDN) {
    return { count: 0, statsSynced: false, quizzesWithAttempts: 0, quizzesWithRatings: 0 };
  }
  const useD1Stats = await isD1LeaderboardSourceEnabled(env);
  const [{ results: qzRows }, { results: cRows }, { results: pRows }, { results: d1RatingRows }] =
    await Promise.all([
      env.DB.prepare(
        "SELECT * FROM quizzes WHERE visibility = 'public' ORDER BY is_official DESC, created_at DESC",
      ).all(),
      env.DB.prepare('SELECT * FROM courses').all(),
      env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles_public').all(),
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
  const pMap = new Map();
  for (const p of pRows ?? []) pMap.set(p.id, p);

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

async function rebuildR2LeaderboardAttempts(env, options = {}) {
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

async function getPaidLockedQuizIdsFromD1(env) {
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

async function syncSingleQuizR2(env, quizId, precomputedLockedIds = null) {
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
  const [courseRow, authorRow, qRes, attemptCountRow] = await Promise.all([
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
    env.DB.prepare('SELECT * FROM questions WHERE quiz_id = ? ORDER BY order_index ASC')
      .bind(quizId)
      .all(),
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM attempts WHERE quiz_id = ?')
      .bind(quizId)
      .first()
      .catch(() => null),
  ]);

  quiz.course = courseRow ? parseRowFields(courseRow) : null;
  quiz.author = authorRow ?? null;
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

async function rebuildR2StudyNotesCatalog(env) {
  if (!env.DB || !env.R2_CDN) return 0;
  const [{ results: nRows }, { results: cRows }, { results: pRows }] = await Promise.all([
    env.DB.prepare('SELECT id, title, summary, course_id, language, grade_level, is_official, author_id, created_at, updated_at FROM study_notes ORDER BY is_official DESC, created_at DESC').all(),
    env.DB.prepare('SELECT * FROM courses').all(),
    env.DB.prepare('SELECT id, full_name, student_class, school FROM profiles_public').all(),
  ]);

  const cMap = new Map();
  for (const c of cRows ?? []) cMap.set(c.id, parseRowFields(c));
  const pMap = new Map();
  for (const p of pRows ?? []) pMap.set(p.id, p);

  const catalog = (nRows ?? []).map((raw) => {
    const n = parseRowFields(raw);
    return {
      ...n,
      course: n.course_id ? (cMap.get(n.course_id) ?? null) : null,
      author: n.author_id ? (pMap.get(n.author_id) ?? null) : null,
    };
  });

  await putR2Json(env, 'catalog/study_notes.json', catalog);
  return catalog.length;
}

async function syncSingleNoteR2(env, noteId) {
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

async function rebuildR2CollectionsCatalog(env) {
  if (!env.DB || !env.R2_CDN) return 0;
  const [
    { results: colRows },
    { results: itemRows },
    { results: qzRows },
    { results: cRows },
    { results: pRows },
  ] = await Promise.all([
    env.DB.prepare("SELECT * FROM quiz_collections WHERE visibility = 'public' ORDER BY is_official DESC, updated_at DESC").all(),
    env.DB.prepare('SELECT * FROM quiz_collection_items ORDER BY sort_order ASC, added_at ASC').all(),
    env.DB.prepare('SELECT * FROM quizzes').all(),
    env.DB.prepare('SELECT id, code, name, category, icon, color, school FROM courses').all(),
    env.DB.prepare('SELECT id, full_name, student_class, school, avatar_url FROM profiles_public').all(),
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
  const pMap = new Map();
  for (const p of pRows ?? []) pMap.set(p.id, p);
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
    return {
      ...col,
      course: col.course_id ? (cMap.get(col.course_id) ?? null) : null,
      author: col.author_id ? (pMap.get(col.author_id) ?? null) : null,
      items: itemsByCol.get(col.id) ?? [],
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

async function runR2QuizBundlesSync(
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

async function syncR2AfterMutation(env, table, id) {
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

async function upsertRowToD1(env, table, id, supabaseOrigin) {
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

// ============================================================================
// 5. AUTHENTICATED USER D1 API (/api/cf/*) — JWT-Verified Personal Data Layer
// ============================================================================

let jwksCache = { keys: null, origin: '', fetchedAt: 0 };

function base64UrlToUint8Array(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtJsonPart(segment) {
  const bytes = base64UrlToUint8Array(segment);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function getSupabaseJwksKeys(supabaseOrigin, forceRefresh = false) {
  const now = Date.now();
  if (
    !forceRefresh &&
    jwksCache.keys &&
    jwksCache.origin === supabaseOrigin &&
    now - jwksCache.fetchedAt < 15 * 60 * 1000
  ) {
    return jwksCache.keys;
  }
  const res = await fetch(`${supabaseOrigin}/auth/v1/.well-known/jwks.json`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const json = await res.json();
  const keys = Array.isArray(json?.keys) ? json.keys : [];
  jwksCache = { keys, origin: supabaseOrigin, fetchedAt: now };
  return keys;
}

async function verifySupabaseJwtToken(token, env) {
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = decodeJwtJsonPart(parts[0]);
    payload = decodeJwtJsonPart(parts[1]);
  } catch {
    return null;
  }

  if (!payload || typeof payload.sub !== 'string' || !payload.sub) {
    return null;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && nowSec > payload.exp + 30) {
    return null;
  }
  if (typeof payload.nbf === 'number' && nowSec + 30 < payload.nbf) {
    return null;
  }

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  let sigBytes;
  try {
    sigBytes = base64UrlToUint8Array(parts[2]);
  } catch {
    return null;
  }

  const alg = String(header?.alg || '').toUpperCase();
  let verified = false;

  if (alg === 'HS256') {
    const secret = typeof env.SUPABASE_JWT_SECRET === 'string' ? env.SUPABASE_JWT_SECRET : '';
    if (!secret) return null;
    try {
      const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      verified = await crypto.subtle.verify('HMAC', key, sigBytes, signingInput);
    } catch {
      return null;
    }
  } else if (alg === 'ES256' || alg === 'RS256') {
    const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');
    let keys = await getSupabaseJwksKeys(supabaseOrigin, false);
    const pickKey = (list) => {
      if (!Array.isArray(list) || list.length === 0) return null;
      if (header?.kid) {
        const byKid = list.find((k) => k.kid === header.kid);
        if (byKid) return byKid;
      }
      const wantedKty = alg === 'ES256' ? 'EC' : 'RSA';
      return list.find((k) => k.kty === wantedKty) ?? null;
    };

    let jwk = pickKey(keys);
    if (!jwk) {
      keys = await getSupabaseJwksKeys(supabaseOrigin, true);
      jwk = pickKey(keys);
    }
    if (!jwk) return null;

    try {
      if (alg === 'ES256') {
        const key = await crypto.subtle.importKey(
          'jwk',
          jwk,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify'],
        );
        verified = await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          key,
          sigBytes,
          signingInput,
        );
      } else {
        const key = await crypto.subtle.importKey(
          'jwk',
          jwk,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify'],
        );
        verified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sigBytes, signingInput);
      }
    } catch {
      return null;
    }
  } else {
    return null;
  }

  if (!verified) return null;

  return {
    userId: String(payload.sub),
    email: typeof payload.email === 'string' ? payload.email : '',
    role: typeof payload.role === 'string' ? payload.role : '',
  };
}

async function verifySupabaseJwt(request, env) {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return await verifySupabaseJwtToken(token, env);
}

function isAdminUser(authUser) {
  return Boolean(authUser?.email && APP_ADMIN_EMAILS.has(authUser.email.trim().toLowerCase()));
}

function parseUserRowFields(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (USER_JSON_COLUMNS.has(k)) {
      if (typeof v === 'string') {
        try {
          out[k] = JSON.parse(v);
        } catch {
          out[k] = v;
        }
      } else {
        out[k] = v;
      }
    } else if (USER_BOOLEAN_COLUMNS.has(k)) {
      out[k] = Boolean(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function normalizeJsonSubfield(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

function normalizeCompactAttemptAnswers(rawAnswers, attemptId, fallbackCreatedAt) {
  if (!Array.isArray(rawAnswers) || rawAnswers.length === 0) return [];
  const out = [];
  for (const ans of rawAnswers) {
    if (!ans?.question_id) continue;
    const ansId =
      typeof ans.id === 'string' && ans.id.trim() ? ans.id.trim() : crypto.randomUUID();
    const selectedIndex =
      ans.selected_index === null || ans.selected_index === undefined
        ? null
        : Number(ans.selected_index);
    const selectedIndices = Array.isArray(ans.selected_indices)
      ? ans.selected_indices
      : typeof ans.selected_indices === 'string'
        ? normalizeJsonSubfield(ans.selected_indices)
        : null;
    const tfSelected =
      ans.tf_selected !== null && ans.tf_selected !== undefined
        ? Array.isArray(ans.tf_selected)
          ? ans.tf_selected
          : normalizeJsonSubfield(ans.tf_selected)
        : null;
    const shortAnswerText =
      typeof ans.short_answer_text === 'string' ? ans.short_answer_text : null;
    const matchAnswers =
      ans.match_answers !== null && ans.match_answers !== undefined
        ? typeof ans.match_answers === 'object'
          ? ans.match_answers
          : normalizeJsonSubfield(ans.match_answers)
        : null;
    const earnedRatio = Number(ans.earned_ratio ?? (ans.is_correct ? 1 : 0)) || 0;
    const isCorrect = Boolean(ans.is_correct);
    const createdAt =
      typeof ans.created_at === 'string' && ans.created_at.trim()
        ? ans.created_at.trim()
        : fallbackCreatedAt;

    out.push({
      id: ansId,
      attempt_id: attemptId,
      question_id: String(ans.question_id),
      selected_index: Number.isFinite(selectedIndex) ? selectedIndex : null,
      selected_indices: Array.isArray(selectedIndices) ? selectedIndices : null,
      tf_selected: Array.isArray(tfSelected) ? tfSelected : null,
      short_answer_text: shortAnswerText,
      match_answers: matchAnswers && typeof matchAnswers === 'object' ? matchAnswers : null,
      earned_ratio: earnedRatio,
      is_correct: isCorrect,
      created_at: createdAt,
    });
  }
  return out;
}

function parseAttemptAnswersJson(rawAnswersJson, fallbackAttemptId = '') {
  const parsed =
    typeof rawAnswersJson === 'string' ? normalizeJsonSubfield(rawAnswersJson) : rawAnswersJson;
  if (!Array.isArray(parsed) || parsed.length === 0) return [];
  return parsed
    .filter((ans) => ans && ans.question_id)
    .map((ans) => ({
      id: ans.id || '',
      attempt_id: ans.attempt_id || fallbackAttemptId,
      question_id: String(ans.question_id),
      selected_index:
        ans.selected_index === null || ans.selected_index === undefined
          ? null
          : Number(ans.selected_index),
      selected_indices: normalizeJsonSubfield(ans.selected_indices),
      tf_selected: normalizeJsonSubfield(ans.tf_selected),
      short_answer_text:
        typeof ans.short_answer_text === 'string' ? ans.short_answer_text : null,
      match_answers: normalizeJsonSubfield(ans.match_answers),
      earned_ratio: Number(ans.earned_ratio ?? (ans.is_correct ? 1 : 0)) || 0,
      is_correct: Boolean(ans.is_correct),
      created_at: ans.created_at || '',
    }));
}

async function readJsonBodySafe(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function appendAttemptToR2Leaderboard(env, attemptRow, quizMeta, userId) {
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

async function handleCfUserApi(request, env, ctx, url, authUser) {
  if (!env.DB) {
    return jsonResponse({ error: 'D1 database binding missing' }, 500);
  }

  const subPath = url.pathname.replace(/^\/api\/cf/, '').replace(/\/+$/, '') || '/';
  const userId = authUser.userId;
  const method = request.method.toUpperCase();

  // --- 0. /api/cf/admin/active-drafts (Admin-only D1 active drafts summary) ---
  if (subPath === '/admin/active-drafts') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    const thirtyMinAgoIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const [{ results }, countRow] = await Promise.all([
      env.DB.prepare(
        'SELECT user_id, updated_at FROM quiz_drafts WHERE updated_at >= ? ORDER BY updated_at DESC LIMIT 500',
      )
        .bind(thirtyMinAgoIso)
        .all(),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM quiz_drafts WHERE updated_at >= ?')
        .bind(thirtyMinAgoIso)
        .first(),
    ]);
    return jsonResponse({
      count: Number(countRow?.cnt ?? (results ?? []).length),
      drafts: results ?? [],
    });
  }

  // --- 0b. /api/cf/admin/metrics-summary (Admin-only R2 pre-built cache or fresh D1 summary) ---
  if (subPath === '/admin/metrics-summary') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    const fresh = url.searchParams.get('fresh') === '1';
    if (!fresh && env.R2_CDN) {
      try {
        const cachedObj = await env.R2_CDN.get('catalog/admin-metrics-summary.json');
        if (cachedObj) {
          const cachedData = await cachedObj.json();
          if (cachedData && Array.isArray(cachedData.profiles)) {
            return jsonResponse({ ...cachedData, source: 'r2-cache' });
          }
        }
      } catch {
        // Fallback to live D1 computation
      }
    }
    const summary = await computeAdminMetricsSummaryFromD1(env);
    if (env.R2_CDN && ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(
        env.R2_CDN.put('catalog/admin-metrics-summary.json', JSON.stringify(summary), {
          httpMetadata: {
            contentType: 'application/json; charset=utf-8',
            cacheControl: 'public, max-age=60, s-maxage=300',
          },
        }).catch(() => {}),
      );
    }
    return jsonResponse({ ...summary, source: 'd1-live' });
  }

  // --- 0c. /api/cf/admin/vectorize-sync (Admin / x-sync-secret batch indexer) ---
  if (subPath === '/admin/vectorize-sync') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    return await handleAdminVectorizeSync(request, env);
  }

  // --- 0d. /api/cf/admin/weekly-snapshot (Admin-only manual capture/rebuild) ---
  if (subPath === '/admin/weekly-snapshot') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    const body = await readJsonBodySafe(request);
    const targetWeekOffset = Number.isFinite(Number(body?.targetWeekOffset))
      ? Math.trunc(Number(body.targetWeekOffset))
      : -1;
    const sendNotifications = body?.sendNotifications !== false;
    const result = await captureWeeklyLeaderboardSnapshot(
      env,
      { targetWeekOffset, sendNotifications },
      ctx,
    );
    return jsonResponse({ ok: true, ...result });
  }

  // --- 0e. /api/cf/admin/r2-sync (Admin-only R2 quizzes/catalog resync from D1) ---
  if (subPath === '/admin/r2-sync') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    if (!env.DB || !env.R2_CDN) {
      return jsonResponse({ error: 'Missing DB or R2_CDN binding' }, 500);
    }
    const body = await readJsonBodySafe(request);
    const scope = String(body?.scope || url.searchParams.get('scope') || 'quizzes').toLowerCase();
    const offset = Number(body?.offset ?? url.searchParams.get('offset') ?? 0) || 0;
    const limit = Number(body?.limit ?? url.searchParams.get('limit') ?? 50) || 50;
    const courseId = String(body?.courseId ?? url.searchParams.get('courseId') ?? '').trim();
    const shareCode = String(body?.shareCode ?? url.searchParams.get('shareCode') ?? '').trim();

    if (scope === 'quizzes') {
      const result = await runR2QuizBundlesSync(env, {
        offset,
        limit,
        courseId,
        shareCode,
      });
      return jsonResponse(result);
    }

    if (scope === 'notes') {
      const safeOffset = Math.max(0, Math.trunc(offset));
      const safeLimit = Math.min(200, Math.max(1, Math.trunc(limit)));
      const { results: nIds } = await env.DB.prepare(
        'SELECT id FROM study_notes ORDER BY created_at DESC LIMIT ? OFFSET ?',
      )
        .bind(safeLimit, safeOffset)
        .all();
      const ids = (nIds ?? []).map((r) => r.id).filter(Boolean);
      for (let i = 0; i < ids.length; i += 10) {
        await Promise.all(ids.slice(i, i + 10).map((nid) => syncSingleNoteR2(env, nid)));
      }
      const processed = ids.length;
      return jsonResponse({
        ok: true,
        scope: 'notes',
        offset: safeOffset,
        limit: safeLimit,
        processed,
        hasMore: processed === safeLimit,
        nextOffset: processed === safeLimit ? safeOffset + safeLimit : null,
      });
    }

    const forceFull = Boolean(body?.full) || url.searchParams.get('full') === '1';
    const [coursesCount, quizzesResult, notesCount, collectionsCount, lbResult] = await Promise.all([
      rebuildR2CoursesCatalog(env),
      rebuildR2QuizzesCatalog(env),
      rebuildR2StudyNotesCatalog(env),
      rebuildR2CollectionsCatalog(env),
      rebuildR2LeaderboardAttempts(env, { full: forceFull }),
    ]);
    await purgeEdgeCacheForTable('quizzes');
    return jsonResponse({
      ok: true,
      scope: 'catalog',
      coursesCount,
      quizzesCount: quizzesResult.count,
      notesCount,
      collectionsCount,
      leaderboardAttemptsCount: lbResult.count,
    });
  }

  // --- 0f. /api/cf/arena/create (Authenticated user creates live Arena room from public non-paid quiz) ---
  if (subPath === '/arena/create') {
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    if (!env.QUIZ_ROOM) {
      return jsonResponse({ error: 'QUIZ_ROOM Durable Object binding missing' }, 500);
    }

    const rl = await checkKvRateLimit(env, {
      scope: 'arena_create',
      key: userId,
      limit: 10,
      windowSeconds: 600,
      message: 'Bạn đã tạo quá nhiều phòng Đấu Trường trong 10 phút. Vui lòng thử lại sau.',
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl);
    }

    const body = await readJsonBodySafe(request);
    const quizId = typeof body?.quizId === 'string' ? body.quizId.trim() : '';
    if (!quizId) {
      return jsonResponse({ error: 'Thiếu quizId' }, 400);
    }

    const mode = body?.mode === 'race' ? 'race' : 'kahoot';
    const visibility = body?.visibility === 'public' ? 'public' : 'private';
    const timePerQuestionSec = Math.min(
      180,
      Math.max(5, Math.trunc(Number(body?.timePerQuestionSec) || 20)),
    );
    const guestAllowed = body?.guestAllowed !== false;
    const allowLateJoin = body?.allowLateJoin !== false;
    const enablePowerUps = body?.enablePowerUps !== false;
    const rawQuestionLimit = Math.trunc(Number(body?.questionLimit ?? body?.maxQuestions ?? 0) || 0);

    const quizRow = await env.DB.prepare(
      `SELECT q.id, q.title, q.visibility, q.is_archived, q.time_limit_minutes, q.course_id,
              c.code AS course_code, c.name AS course_name, c.school AS course_school
       FROM quizzes q
       LEFT JOIN courses c ON c.id = q.course_id
       WHERE q.id = ?`,
    )
      .bind(quizId)
      .first();

    if (!quizRow || quizRow.visibility !== 'public' || Boolean(quizRow.is_archived)) {
      return jsonResponse({ error: 'Chỉ hỗ trợ mở Đấu Trường cho bộ đề công khai đang hoạt động.' }, 400);
    }

    const lockedIds = await getPaidLockedQuizIdsFromD1(env);
    if (lockedIds.has(quizId)) {
      return jsonResponse(
        { error: 'Bộ đề thuộc Tuyển tập trả phí, chưa hỗ trợ mở Đấu Trường Live.' },
        403,
      );
    }

    const { results: qRows } = await env.DB.prepare(
      `SELECT id, question_type, passage, content, options, correct_index, correct_indices,
              tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index
       FROM questions
       WHERE quiz_id = ?
       ORDER BY order_index ASC`,
    )
      .bind(quizId)
      .all();

    const rawQuestions = Array.isArray(qRows) ? qRows : [];
    if (rawQuestions.length < 3) {
      return jsonResponse(
        { error: `Bộ đề cần có ít nhất 3 câu hỏi để mở Đấu Trường (hiện có ${rawQuestions.length} câu).` },
        400,
      );
    }
    const questionLimit =
      rawQuestionLimit >= 3 ? Math.min(rawQuestionLimit, rawQuestions.length) : 0;

    const parsedQuestions = rawQuestions.map((q, idx) => {
      const parseJson = (val, fallback) => {
        if (typeof val !== 'string') return val ?? fallback;
        try {
          return JSON.parse(val);
        } catch {
          return fallback;
        }
      };
      return {
        index: idx,
        id: String(q.id),
        question_type: String(q.question_type || 'mcq'),
        passage: String(q.passage || ''),
        content: String(q.content || ''),
        options: Array.isArray(parseJson(q.options, [])) ? parseJson(q.options, []) : [],
        correct_index: Number(q.correct_index ?? 0),
        correct_indices: parseJson(q.correct_indices, null),
        tf_answers: parseJson(q.tf_answers, null),
        short_answers: parseJson(q.short_answers, null),
        match_items: parseJson(q.match_items, null),
        explanation: String(q.explanation || ''),
        difficulty: String(q.difficulty || 'medium'),
        image_url: q.image_url ? String(q.image_url) : null,
      };
    });

    const hostProf = await env.DB.prepare(
      'SELECT full_name, avatar_url FROM profiles WHERE id = ?',
    )
      .bind(userId)
      .first()
      .catch(() => null);

    const fallbackName = authUser.email ? authUser.email.split('@')[0] : 'Chủ phòng';
    const hostName = String(hostProf?.full_name || '').trim() || fallbackName;
    const hostAvatar = hostProf?.avatar_url ? String(hostProf.avatar_url) : null;
    const defaultRaceMin = Math.max(1, Math.min(180, Number(quizRow.time_limit_minutes) || 15));
    const raceMinutes = Math.min(
      180,
      Math.max(1, Math.trunc(Number(body?.raceMinutes) || defaultRaceMin)),
    );

    const isThptArenaCourse =
      String(quizRow.course_school || '').trim() === 'Ôn thi THPT Quốc gia' ||
      String(quizRow.course_code || '').trim().toUpperCase().startsWith('THPT-');
    const arenaStudyTrack = isThptArenaCourse ? 'thpt' : 'university';

    const roomPayloadBase = {
      mode,
      visibility,
      studyTrack: arenaStudyTrack,
      quizId: String(quizRow.id),
      quizTitle: String(quizRow.title || (isThptArenaCourse ? 'Đấu Trường THPT Quiz' : 'Đấu Trường HNUE Quiz')),
      courseCode: quizRow.course_code ? String(quizRow.course_code) : '',
      courseName: quizRow.course_name ? String(quizRow.course_name) : '',
      hostId: userId,
      hostName,
      hostAvatar,
      guestAllowed,
      allowLateJoin,
      enablePowerUps,
      timePerQuestionSec,
      raceMinutes,
      questionLimit,
      questions: parsedQuestions,
    };

    const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let createdCode = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const rand = new Uint8Array(6);
      crypto.getRandomValues(rand);
      let code = '';
      for (let i = 0; i < 6; i += 1) {
        code += ALPHABET[rand[i] % ALPHABET.length];
      }
      const stub = env.QUIZ_ROOM.get(env.QUIZ_ROOM.idFromName(code));
      const initRes = await stub.fetch(
        new Request('https://do.internal/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...roomPayloadBase, roomCode: code }),
        }),
      );
      if (initRes.ok) {
        createdCode = code;
        break;
      }
    }

    if (!createdCode) {
      return jsonResponse({ error: 'Không thể khởi tạo mã phòng lúc này, vui lòng thử lại.' }, 500);
    }

    return jsonResponse({
      ok: true,
      roomCode: createdCode,
      mode,
      quizId: roomPayloadBase.quizId,
      quizTitle: roomPayloadBase.quizTitle,
      questionCount: questionLimit >= 3 ? questionLimit : parsedQuestions.length,
    });
  }

  // --- 0e. /api/cf/admin/realtime-pulse (Admin-only 5s live pulse: DO sockets + today/24h D1) ---
  if (subPath === '/admin/realtime-pulse') {
    if (!isAdminUser(authUser)) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    const nowMs = Date.now();
    const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
    const ONE_HOUR_MS = 60 * 60 * 1000;
    const vnNow = new Date(nowMs + VN_OFFSET_MS);
    const todayStartUtcMs =
      Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate()) - VN_OFFSET_MS;
    const currentHourStartVnMs = Math.floor((nowMs + VN_OFFSET_MS) / ONE_HOUR_MS) * ONE_HOUR_MS;
    const rolling24hStartMs = currentHourStartVnMs - 23 * ONE_HOUR_MS - VN_OFFSET_MS;
    const minLookbackIso = new Date(Math.min(todayStartUtcMs, rolling24hStartMs)).toISOString();
    const todayStartIso = new Date(todayStartUtcMs).toISOString();
    const iso5m = new Date(nowMs - 5 * 60 * 1000).toISOString();
    const iso15m = new Date(nowMs - 15 * 60 * 1000).toISOString();
    const iso1h = new Date(nowMs - 60 * 60 * 1000).toISOString();
    const iso24h = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const iso30m = new Date(nowMs - 30 * 60 * 1000).toISOString();

    const fetchLiveHub = async () => {
      if (!env.REALTIME_HUB) {
        return { counts: {}, totalOnline: 0, inExamCount: 0, updatedAt: new Date(nowMs).toISOString() };
      }
      try {
        const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
        const doRes = await stub.fetch(
          new Request('https://do.internal/live-counts', {
            headers: { 'x-public-origin': url.origin },
          }),
        );
        if (doRes.ok) {
          const doJson = await doRes.json();
          if (doJson && typeof doJson === 'object') {
            const counts = doJson.counts && typeof doJson.counts === 'object' ? doJson.counts : {};
            const inExamCount = Number.isFinite(Number(doJson.inExamCount))
              ? Number(doJson.inExamCount)
              : Object.values(counts).reduce((s, n) => s + Number(n || 0), 0);
            return {
              counts,
              totalOnline: Number(doJson.totalOnline ?? 0),
              inExamCount,
              updatedAt: doJson.updatedAt || new Date(nowMs).toISOString(),
            };
          }
        }
      } catch {
        // non-fatal DO lookup error
      }
      return { counts: {}, totalOnline: 0, inExamCount: 0, updatedAt: new Date(nowMs).toISOString() };
    };

    const [liveHub, recentAttemptsRes, activeDraftsRow, newUsersRow, onlineRow] = await Promise.all([
      fetchLiveHub(),
      env.DB.prepare(
        `SELECT a.user_id, a.score, a.correct_count, a.completed_at
         FROM attempts a
         INNER JOIN quizzes q ON q.id = a.quiz_id
         WHERE q.visibility = 'public'
           AND a.mode IN ('exam', 'study')
           AND a.completed_at >= ?`,
      )
        .bind(minLookbackIso)
        .all(),
      env.DB.prepare('SELECT COUNT(DISTINCT user_id) AS cnt FROM quiz_drafts WHERE updated_at >= ?')
        .bind(iso30m)
        .first(),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM profiles WHERE created_at >= ?')
        .bind(todayStartIso)
        .first(),
      env.DB.prepare(
        `SELECT
           SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS online5m,
           SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS online15m,
           SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS online1h,
           COUNT(*) AS online24h
         FROM profiles
         WHERE last_seen_at >= ?`,
      )
        .bind(iso5m, iso15m, iso1h, iso24h)
        .first(),
    ]);

    const hourlyBuckets = Array.from({ length: 24 }, (_, idx) => {
      const slotUtcMs = rolling24hStartMs + idx * ONE_HOUR_MS;
      const vnSlot = new Date(slotUtcMs + VN_OFFSET_MS);
      const h = vnSlot.getUTCHours();
      const dd = String(vnSlot.getUTCDate()).padStart(2, '0');
      const mm = String(vnSlot.getUTCMonth() + 1).padStart(2, '0');
      return {
        idx,
        hour: h,
        nextHour: (h + 1) % 24,
        dateLabel: `${dd}/${mm}`,
        attempts: 0,
        xp: 0,
        userIds: new Set(),
      };
    });

    let todayAttemptsCount = 0;
    let todayXp = 0;
    for (const row of recentAttemptsRes?.results ?? []) {
      const ts = row?.completed_at ? new Date(row.completed_at).getTime() : NaN;
      if (!Number.isFinite(ts)) continue;
      const xp = Math.round((Number(row.score) || 0) * (Number(row.correct_count) || 0) * 10);
      if (ts >= todayStartUtcMs) {
        todayAttemptsCount += 1;
        todayXp += xp;
      }
      if (ts >= rolling24hStartMs && ts <= nowMs) {
        const slotIdx = Math.min(23, Math.max(0, Math.floor((ts - rolling24hStartMs) / ONE_HOUR_MS)));
        hourlyBuckets[slotIdx].attempts += 1;
        hourlyBuckets[slotIdx].xp += xp;
        if (row.user_id) hourlyBuckets[slotIdx].userIds.add(String(row.user_id));
      }
    }

    return jsonResponse(
      {
        generatedAt: new Date(nowMs).toISOString(),
        liveOnlineNow: Number(liveHub.totalOnline ?? 0),
        liveInExamNow: Number(liveHub.inExamCount ?? 0),
        countsByQuiz: liveHub.counts ?? {},
        todayAttemptsCount,
        todayXp,
        todayNewUsers: Number(newUsersRow?.cnt ?? 0),
        activeDrafts30m: Number(activeDraftsRow?.cnt ?? 0),
        online5m: Number(onlineRow?.online5m ?? 0),
        online15m: Number(onlineRow?.online15m ?? 0),
        online1h: Number(onlineRow?.online1h ?? 0),
        online24h: Number(onlineRow?.online24h ?? 0),
        hourlyAttempts24h: hourlyBuckets.map((b) => ({
          idx: b.idx,
          hour: b.hour,
          nextHour: b.nextHour,
          dateLabel: b.dateLabel,
          attempts: b.attempts,
          xp: b.xp,
          users: b.userIds.size,
        })),
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  // --- 1. /api/cf/drafts (GET, PUT/POST, DELETE) ---
  if (subPath === '/drafts') {
    if (method === 'GET') {
      const quizId = url.searchParams.get('quiz_id');
      if (quizId) {
        const row = await env.DB.prepare(
          'SELECT * FROM quiz_drafts WHERE user_id = ? AND quiz_id = ?',
        )
          .bind(userId, quizId)
          .first();
        return jsonResponse({ draft: row ? parseUserRowFields(row) : null });
      }
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20) || 20));
      const { results } = await env.DB.prepare(
        `SELECT d.*, q.title AS quiz_title, c.name AS course_name, c.code AS course_code
         FROM quiz_drafts d
         LEFT JOIN quizzes q ON q.id = d.quiz_id
         LEFT JOIN courses c ON c.id = q.course_id
         WHERE d.user_id = ?
         ORDER BY d.updated_at DESC
         LIMIT ?`,
      )
        .bind(userId, limit)
        .all();
      const drafts = (results ?? []).map((row) => {
        const { quiz_title, course_name, course_code, ...rest } = row;
        const parsed = parseUserRowFields(rest);
        parsed.quiz = quiz_title
          ? {
              id: parsed.quiz_id,
              title: quiz_title,
              course: course_name || course_code ? { name: course_name || '', code: course_code || '' } : null,
            }
          : null;
        return parsed;
      });
      return jsonResponse({ drafts });
    }

    if (method === 'PUT' || method === 'POST') {
      const body = await readJsonBodySafe(request);
      const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
      if (!quizId || !body?.draft_payload) {
        return jsonResponse({ error: 'Missing quiz_id or draft_payload' }, 400);
      }
      const mode = typeof body.mode === 'string' && body.mode.trim() ? body.mode.trim() : 'study';
      const updatedAt =
        typeof body.updated_at === 'string' && body.updated_at.trim()
          ? body.updated_at.trim()
          : new Date().toISOString();
      const payloadStr =
        typeof body.draft_payload === 'string'
          ? body.draft_payload
          : JSON.stringify(body.draft_payload);
      const answeredCount = Math.max(0, Number(body.answered_count ?? 0) || 0);
      const totalQuestions = Math.max(0, Number(body.total_questions ?? 0) || 0);

      await env.DB.prepare(
        `INSERT OR REPLACE INTO quiz_drafts (user_id, quiz_id, mode, draft_payload, answered_count, total_questions, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(userId, quizId, mode, payloadStr, answeredCount, totalQuestions, updatedAt)
        .run();
      return jsonResponse({
        ok: true,
        draft: {
          user_id: userId,
          quiz_id: quizId,
          mode,
          answered_count: answeredCount,
          total_questions: totalQuestions,
          updated_at: updatedAt,
        },
      });
    }

    if (method === 'DELETE') {
      const body = await readJsonBodySafe(request);
      const quizId = (url.searchParams.get('quiz_id') || body?.quiz_id || '').trim();
      if (quizId) {
        await env.DB.prepare('DELETE FROM quiz_drafts WHERE user_id = ? AND quiz_id = ?')
          .bind(userId, quizId)
          .run();
        return jsonResponse({ ok: true, deleted: quizId });
      }
      if (url.searchParams.get('all') === '1') {
        await env.DB.prepare('DELETE FROM quiz_drafts WHERE user_id = ?').bind(userId).run();
        return jsonResponse({ ok: true, cleared: true });
      }
      return jsonResponse({ error: 'Missing quiz_id' }, 400);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 2. /api/cf/wrong-bank (GET, POST, DELETE) ---
  if (subPath === '/wrong-bank') {
    if (method === 'GET') {
      const quizId = (url.searchParams.get('quiz_id') || '').trim();
      const includeMastered = url.searchParams.get('include_mastered') === '1';
      const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit') || 500) || 500));
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);

      let sql = 'SELECT * FROM wrong_bank WHERE user_id = ?';
      const bindings = [userId];
      if (!includeMastered) {
        sql += ' AND is_mastered = 0';
      }
      if (quizId) {
        sql += ' AND quiz_id = ?';
        bindings.push(quizId);
      }
      sql += ' ORDER BY last_wrong_at DESC LIMIT ? OFFSET ?';
      bindings.push(limit, offset);

      const { results } = await env.DB.prepare(sql).bind(...bindings).all();
      return jsonResponse({ items: (results ?? []).map(parseUserRowFields) });
    }

    if (method === 'POST') {
      const body = await readJsonBodySafe(request);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      if (body.action === 'master' && typeof body.question_id === 'string' && body.question_id.trim()) {
        const qid = body.question_id.trim();
        const nowIso = new Date().toISOString();
        await env.DB.prepare(
          'UPDATE wrong_bank SET is_mastered = 1, last_practiced_at = ?, updated_at = ? WHERE user_id = ? AND question_id = ?',
        )
          .bind(nowIso, nowIso, userId, qid)
          .run();
        return jsonResponse({ ok: true, wrongAddedCount: 0, masteredCount: 1 });
      }

      const mode = typeof body.mode === 'string' ? body.mode : 'exam';
      const entries = Array.isArray(body.entries)
        ? body.entries
        : body.question_id && body.quiz_id
          ? [
              {
                questionId: body.question_id,
                quizId: body.quiz_id,
                isCorrect: body.action === 'master' || Boolean(body.is_correct),
                isAnswered: body.is_answered ?? true,
              },
            ]
          : [];

      const deduped = new Map();
      for (const e of entries) {
        const qid = e?.questionId || e?.question_id;
        const qzId = e?.quizId || e?.quiz_id;
        if (qid && qzId) {
          deduped.set(String(qid), {
            questionId: String(qid),
            quizId: String(qzId),
            isCorrect: Boolean(e.isCorrect ?? e.is_correct),
            isAnswered: e.isAnswered ?? e.is_answered ?? true,
          });
        }
      }

      if (deduped.size === 0) {
        return jsonResponse({ ok: true, wrongAddedCount: 0, masteredCount: 0 });
      }

      const wrongEntries = [];
      const masterIds = [];
      for (const e of deduped.values()) {
        if (e.isCorrect) {
          masterIds.push(e.questionId);
        } else if (mode === 'exam' || mode === 'omr' || e.isAnswered) {
          wrongEntries.push(e);
        }
      }

      const allIds = Array.from(deduped.keys());
      const existingByQid = new Map();
      for (let i = 0; i < allIds.length; i += 80) {
        const chunk = allIds.slice(i, i + 80);
        const placeholders = chunk.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
          `SELECT id, question_id, wrong_count, is_mastered FROM wrong_bank WHERE user_id = ? AND question_id IN (${placeholders})`,
        )
          .bind(userId, ...chunk)
          .all();
        for (const r of results ?? []) {
          existingByQid.set(r.question_id, {
            id: r.id,
            wrong_count: Number(r.wrong_count) || 1,
            is_mastered: Boolean(r.is_mastered),
          });
        }
      }

      const nowIso = new Date().toISOString();
      const statements = [];

      for (const e of wrongEntries) {
        const prev = existingByQid.get(e.questionId);
        const rowId = prev?.id || crypto.randomUUID();
        const nextWrongCount = prev ? prev.wrong_count + 1 : 1;
        statements.push(
          env.DB.prepare(
            `INSERT INTO wrong_bank (id, user_id, question_id, quiz_id, wrong_count, is_mastered, last_wrong_at, last_practiced_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
             ON CONFLICT(user_id, question_id) DO UPDATE SET
               quiz_id = excluded.quiz_id,
               wrong_count = excluded.wrong_count,
               is_mastered = 0,
               last_wrong_at = excluded.last_wrong_at,
               last_practiced_at = excluded.last_practiced_at,
               updated_at = excluded.updated_at`,
          ).bind(rowId, userId, e.questionId, e.quizId, nextWrongCount, nowIso, nowIso, nowIso),
        );
      }

      const idsToMaster = masterIds.filter((qid) => {
        const prev = existingByQid.get(qid);
        return Boolean(prev && !prev.is_mastered);
      });
      for (const qid of idsToMaster) {
        statements.push(
          env.DB.prepare(
            'UPDATE wrong_bank SET is_mastered = 1, last_practiced_at = ?, updated_at = ? WHERE user_id = ? AND question_id = ?',
          ).bind(nowIso, nowIso, userId, qid),
        );
      }

      for (let i = 0; i < statements.length; i += 50) {
        await env.DB.batch(statements.slice(i, i + 50));
      }

      return jsonResponse({
        ok: true,
        wrongAddedCount: wrongEntries.length,
        masteredCount: idsToMaster.length,
      });
    }

    if (method === 'DELETE') {
      const body = await readJsonBodySafe(request);
      const questionId = (url.searchParams.get('question_id') || body?.question_id || '').trim();
      const quizId = (url.searchParams.get('quiz_id') || body?.quiz_id || '').trim();
      if (url.searchParams.get('all') === '1') {
        await env.DB.prepare('DELETE FROM wrong_bank WHERE user_id = ?').bind(userId).run();
        return jsonResponse({ ok: true, cleared: true });
      }
      if (questionId) {
        await env.DB.prepare('DELETE FROM wrong_bank WHERE user_id = ? AND question_id = ?')
          .bind(userId, questionId)
          .run();
        return jsonResponse({ ok: true, deletedQuestionId: questionId });
      }
      if (quizId) {
        await env.DB.prepare('DELETE FROM wrong_bank WHERE user_id = ? AND quiz_id = ?')
          .bind(userId, quizId)
          .run();
        return jsonResponse({ ok: true, deletedQuizId: quizId });
      }
      return jsonResponse({ error: 'Missing question_id or quiz_id' }, 400);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 3. /api/cf/notifications (GET, PATCH, DELETE) ---
  if (subPath === '/notifications') {
    if (method === 'GET') {
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30) || 30));
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
      const unreadOnly = url.searchParams.get('unread_only') === '1';

      const whereUnread = unreadOnly ? ' AND n.is_read = 0' : '';
      const [{ results }, unreadRow] = await Promise.all([
        env.DB.prepare(
          `SELECT n.*,
                  COALESCE(pr.full_name, pp.full_name) AS actor_full_name,
                  COALESCE(pr.avatar_url, pp.avatar_url) AS actor_avatar_url,
                  pr.last_seen_at AS actor_last_seen_at,
                  pr.show_active_status AS actor_show_active_status
           FROM notifications n
           LEFT JOIN profiles pr ON pr.id = n.actor_id
           LEFT JOIN profiles_public pp ON pp.id = n.actor_id
           WHERE n.user_id = ?${whereUnread}
           ORDER BY n.created_at DESC
           LIMIT ? OFFSET ?`,
        )
          .bind(userId, limit, offset)
          .all(),
        env.DB.prepare(
          'SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0',
        )
          .bind(userId)
          .first(),
      ]);

      const items = (results ?? []).map((row) => {
        const {
          actor_full_name,
          actor_avatar_url,
          actor_last_seen_at,
          actor_show_active_status,
          ...rest
        } = row;
        const parsed = parseUserRowFields(rest);
        parsed.actor = parsed.actor_id
          ? {
              id: parsed.actor_id,
              full_name: actor_full_name || '',
              avatar_url: actor_avatar_url || '',
              last_seen_at: actor_last_seen_at ?? null,
              show_active_status:
                actor_show_active_status === null || actor_show_active_status === undefined
                  ? true
                  : Boolean(actor_show_active_status),
            }
          : null;
        return parsed;
      });

      return jsonResponse({
        items,
        unreadCount: Number(unreadRow?.cnt ?? 0),
      });
    }

    if (method === 'PATCH' || method === 'POST') {
      const body = await readJsonBodySafe(request);
      const isReadVal = body?.is_read === false ? 0 : 1;
      if (body?.mark_all) {
        await env.DB.prepare('UPDATE notifications SET is_read = ? WHERE user_id = ? AND is_read != ?')
          .bind(isReadVal, userId, isReadVal)
          .run();
        pushRealtimeEvent(
          env,
          { userIds: [userId] },
          { type: 'notification', event: 'UPDATE', markAll: true, is_read: Boolean(isReadVal) },
          ctx,
        );
        return jsonResponse({ ok: true, markAll: true });
      }
      const ids = Array.isArray(body?.ids)
        ? body.ids.filter((x) => typeof x === 'string' && x.trim())
        : typeof body?.id === 'string' && body.id.trim()
          ? [body.id.trim()]
          : [];
      if (ids.length === 0) {
        return jsonResponse({ error: 'Missing ids or mark_all' }, 400);
      }
      for (let i = 0; i < ids.length; i += 80) {
        const chunk = ids.slice(i, i + 80);
        const placeholders = chunk.map(() => '?').join(',');
        await env.DB.prepare(
          `UPDATE notifications SET is_read = ? WHERE user_id = ? AND id IN (${placeholders})`,
        )
          .bind(isReadVal, userId, ...chunk)
          .run();
      }
      pushRealtimeEvent(
        env,
        { userIds: [userId] },
        { type: 'notification', event: 'UPDATE', ids, is_read: Boolean(isReadVal) },
        ctx,
      );
      return jsonResponse({ ok: true, updatedCount: ids.length });
    }

    if (method === 'DELETE') {
      const notifId = (url.searchParams.get('id') || '').trim();
      if (notifId) {
        await env.DB.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?')
          .bind(notifId, userId)
          .run();
        pushRealtimeEvent(
          env,
          { userIds: [userId] },
          { type: 'notification', event: 'DELETE', id: notifId },
          ctx,
        );
        return jsonResponse({ ok: true, deleted: notifId });
      }
      if (url.searchParams.get('all') === '1') {
        await env.DB.prepare('DELETE FROM notifications WHERE user_id = ?').bind(userId).run();
        pushRealtimeEvent(
          env,
          { userIds: [userId] },
          { type: 'notification', event: 'DELETE', all: true },
          ctx,
        );
        return jsonResponse({ ok: true, cleared: true });
      }
      return jsonResponse({ error: 'Missing id' }, 400);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 4. /api/cf/bookmarks (GET, POST, DELETE) — quiz_bookmarks & question_bookmarks ---
  if (subPath === '/bookmarks') {
    if (method === 'GET') {
      const kind = (url.searchParams.get('type') || 'all').toLowerCase();
      const quizIdFilter = (url.searchParams.get('quiz_id') || '').trim();

      if (kind === 'quiz') {
        const { results } = await env.DB.prepare(
          'SELECT * FROM quiz_bookmarks WHERE user_id = ? ORDER BY created_at DESC',
        )
          .bind(userId)
          .all();
        return jsonResponse({ quizBookmarks: results ?? [] });
      }

      if (kind === 'question') {
        const { results } = quizIdFilter
          ? await env.DB.prepare(
              'SELECT * FROM question_bookmarks WHERE user_id = ? AND quiz_id = ? ORDER BY created_at DESC',
            )
              .bind(userId, quizIdFilter)
              .all()
          : await env.DB.prepare(
              'SELECT * FROM question_bookmarks WHERE user_id = ? ORDER BY created_at DESC',
            )
              .bind(userId)
              .all();
        return jsonResponse({ questionBookmarks: results ?? [] });
      }

      const [qzRes, qsRes] = await Promise.all([
        env.DB.prepare(
          'SELECT * FROM quiz_bookmarks WHERE user_id = ? ORDER BY created_at DESC',
        )
          .bind(userId)
          .all(),
        env.DB.prepare(
          'SELECT * FROM question_bookmarks WHERE user_id = ? ORDER BY created_at DESC',
        )
          .bind(userId)
          .all(),
      ]);
      return jsonResponse({
        quizBookmarks: qzRes.results ?? [],
        questionBookmarks: qsRes.results ?? [],
      });
    }

    if (method === 'POST') {
      const body = await readJsonBodySafe(request);
      const kind = String(body?.type || (body?.question_id ? 'question' : 'quiz')).toLowerCase();
      const nowIso = new Date().toISOString();

      if (kind === 'question') {
        const questionId = typeof body?.question_id === 'string' ? body.question_id.trim() : '';
        const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
        if (!questionId || !quizId) {
          return jsonResponse({ error: 'Missing question_id or quiz_id' }, 400);
        }
        const rowId = typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO question_bookmarks (id, user_id, question_id, quiz_id, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, question_id) DO NOTHING`,
        )
          .bind(rowId, userId, questionId, quizId, nowIso)
          .run();
        return jsonResponse({ ok: true, type: 'question', question_id: questionId, quiz_id: quizId });
      }

      const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
      if (!quizId) {
        return jsonResponse({ error: 'Missing quiz_id' }, 400);
      }
      await env.DB.prepare(
        `INSERT INTO quiz_bookmarks (user_id, quiz_id, created_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id, quiz_id) DO NOTHING`,
      )
        .bind(userId, quizId, nowIso)
        .run();
      return jsonResponse({ ok: true, type: 'quiz', quiz_id: quizId });
    }

    if (method === 'DELETE') {
      const body = await readJsonBodySafe(request);
      const questionId = (url.searchParams.get('question_id') || body?.question_id || '').trim();
      const quizId = (url.searchParams.get('quiz_id') || body?.quiz_id || '').trim();
      const kind = (url.searchParams.get('type') || body?.type || (questionId ? 'question' : 'quiz')).toLowerCase();

      if (kind === 'question' || questionId) {
        if (!questionId) return jsonResponse({ error: 'Missing question_id' }, 400);
        await env.DB.prepare('DELETE FROM question_bookmarks WHERE user_id = ? AND question_id = ?')
          .bind(userId, questionId)
          .run();
        return jsonResponse({ ok: true, type: 'question', deleted: questionId });
      }

      if (!quizId) return jsonResponse({ error: 'Missing quiz_id' }, 400);
      await env.DB.prepare('DELETE FROM quiz_bookmarks WHERE user_id = ? AND quiz_id = ?')
        .bind(userId, quizId)
        .run();
      return jsonResponse({ ok: true, type: 'quiz', deleted: quizId });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 5. /api/cf/profile (GET, PATCH/PUT) ---
  if (subPath === '/profile') {
    if (method === 'GET') {
      const requestedId = (url.searchParams.get('id') || userId).trim();
      const isSelfOrAdmin = requestedId === userId || isAdminUser(authUser);

      const row = await env.DB.prepare('SELECT * FROM profiles WHERE id = ?')
        .bind(requestedId)
        .first();
      if (!row) {
        const pub = await env.DB.prepare('SELECT * FROM profiles_public WHERE id = ?')
          .bind(requestedId)
          .first();
        return jsonResponse({ profile: pub ?? null });
      }
      const parsed = parseUserRowFields(row);
      if (!isSelfOrAdmin) {
        const {
          weekly_goal: _wg,
          streak_freeze_dates: _sfd,
          study_note_code: _snc,
          ...publicSafe
        } = parsed;
        return jsonResponse({ profile: publicSafe });
      }
      return jsonResponse({ profile: parsed });
    }

    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJsonBodySafe(request);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }

      const existing = await env.DB.prepare('SELECT * FROM profiles WHERE id = ?')
        .bind(userId)
        .first();

      const ALLOWED_STRING_FIELDS = [
        'full_name',
        'student_class',
        'faculty',
        'school',
        'bio',
        'avatar_url',
        'equipped_badge_id',
        'last_seen_at',
      ];
      const next = {
        id: userId,
        full_name: existing?.full_name ?? '',
        student_class: existing?.student_class ?? '',
        faculty: existing?.faculty ?? '',
        school: existing?.school ?? 'Trường Đại học Sư phạm Hà Nội',
        bio: existing?.bio ?? '',
        avatar_url: existing?.avatar_url ?? '',
        equipped_badge_id: existing?.equipped_badge_id ?? null,
        weekly_goal: Number(existing?.weekly_goal ?? 7) || 7,
        streak_freeze_dates: existing?.streak_freeze_dates ?? '[]',
        study_note_code: existing?.study_note_code ?? null,
        last_seen_at: existing?.last_seen_at ?? null,
        show_active_status: existing ? Number(existing.show_active_status ?? 1) : 1,
        social_links: existing?.social_links ?? '{}',
        created_at: existing?.created_at ?? new Date().toISOString(),
      };

      for (const field of ALLOWED_STRING_FIELDS) {
        if (field in body) {
          if (body[field] === null && (field === 'equipped_badge_id' || field === 'last_seen_at')) {
            next[field] = null;
          } else if (typeof body[field] === 'string') {
            next[field] = body[field];
          }
        }
      }
      if ('weekly_goal' in body && body.weekly_goal !== undefined) {
        const wg = Number(body.weekly_goal);
        if (Number.isFinite(wg) && wg >= 1 && wg <= 100) {
          next.weekly_goal = Math.round(wg);
        }
      }
      if ('study_note_code' in body) {
        next.study_note_code =
          body.study_note_code === null ? null : Number(body.study_note_code) || null;
      }
      if ('show_active_status' in body) {
        next.show_active_status = body.show_active_status ? 1 : 0;
      }
      if ('streak_freeze_dates' in body) {
        next.streak_freeze_dates = Array.isArray(body.streak_freeze_dates)
          ? JSON.stringify(body.streak_freeze_dates)
          : typeof body.streak_freeze_dates === 'string'
            ? body.streak_freeze_dates
            : '[]';
      }
      if ('social_links' in body) {
        next.social_links =
          body.social_links && typeof body.social_links === 'object'
            ? JSON.stringify(body.social_links)
            : typeof body.social_links === 'string'
              ? body.social_links
              : '{}';
      }

      const nowIso = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT OR REPLACE INTO profiles (
             id, full_name, student_class, faculty, school, bio, avatar_url,
             equipped_badge_id, weekly_goal, streak_freeze_dates, study_note_code,
             last_seen_at, show_active_status, social_links, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          next.id,
          next.full_name,
          next.student_class,
          next.faculty,
          next.school,
          next.bio,
          next.avatar_url,
          next.equipped_badge_id,
          next.weekly_goal,
          next.streak_freeze_dates,
          next.study_note_code,
          next.last_seen_at,
          next.show_active_status,
          next.social_links,
          next.created_at,
        ),
        env.DB.prepare(
          `INSERT OR REPLACE INTO profiles_public (id, full_name, student_class, school, avatar_url, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).bind(userId, next.full_name, next.student_class, next.school, next.avatar_url, nowIso),
      ]);

      ctx.waitUntil(purgeEdgeCacheForTable('profiles_public').catch(() => {}));
      return jsonResponse({ ok: true, profile: parseUserRowFields(next) });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 6. /api/cf/attempts (GET, POST, PATCH, DELETE) ---
  if (subPath === '/attempts') {
    if (method === 'GET') {
      const attemptId = (url.searchParams.get('attempt_id') || '').trim();
      const quizId = (url.searchParams.get('quiz_id') || '').trim();
      const excludeMode = (url.searchParams.get('exclude_mode') || '').trim();
      const modesParam = (url.searchParams.get('modes') || '').trim();
      const hasOmrImage = url.searchParams.get('has_omr_image') === '1';
      const includeAnswers = url.searchParams.get('include_answers') === '1';

      if (attemptId) {
        const attempt = await env.DB.prepare('SELECT * FROM attempts WHERE id = ?')
          .bind(attemptId)
          .first();
        if (!attempt) return jsonResponse({ error: 'Attempt not found' }, 404);
        if (attempt.user_id !== userId && !isAdminUser(authUser)) {
          return jsonResponse({ error: 'Forbidden' }, 403);
        }
        const { answers_json: rawAnswersJson, ...cleanAttempt } = attempt;
        let resolvedAnswers = parseAttemptAnswersJson(rawAnswersJson, attemptId);
        if (resolvedAnswers.length === 0) {
          const { results: legacyAnswers } = await env.DB.prepare(
            'SELECT * FROM attempt_answers WHERE attempt_id = ? ORDER BY created_at ASC',
          )
            .bind(attemptId)
            .all();
          resolvedAnswers = (legacyAnswers ?? []).map(parseUserRowFields);
        }
        return jsonResponse({
          attempt: cleanAttempt,
          answers: resolvedAnswers,
        });
      }

      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);

      const attemptColumns = includeAnswers
        ? `a.id, a.quiz_id, a.user_id, a.mode, a.score, a.correct_count, a.total_questions,
           a.duration_seconds, a.tab_switch_count, a.omr_image_path, a.completed_at, a.answers_json`
        : `a.id, a.quiz_id, a.user_id, a.mode, a.score, a.correct_count, a.total_questions,
           a.duration_seconds, a.tab_switch_count, a.omr_image_path, a.completed_at`;

      let sql = `SELECT ${attemptColumns},
                        qz.title AS qz_title, qz.share_code AS qz_share_code,
                        qz.time_limit_minutes AS qz_time_limit_minutes, qz.visibility AS qz_visibility,
                        c.id AS c_id, c.code AS c_code, c.name AS c_name, c.category AS c_category
                 FROM attempts a
                 LEFT JOIN quizzes qz ON qz.id = a.quiz_id
                 LEFT JOIN courses c ON c.id = qz.course_id
                 WHERE a.user_id = ?`;
      const bindings = [userId];

      if (quizId) {
        sql += ' AND a.quiz_id = ?';
        bindings.push(quizId);
      }
      if (excludeMode) {
        sql += ' AND a.mode != ?';
        bindings.push(excludeMode);
      }
      if (modesParam) {
        const modeList = modesParam
          .split(',')
          .map((m) => m.trim())
          .filter((m) => m === 'exam' || m === 'study' || m === 'mistakes');
        if (modeList.length > 0) {
          sql += ` AND a.mode IN (${modeList.map(() => '?').join(',')})`;
          bindings.push(...modeList);
        }
      }
      if (hasOmrImage) {
        sql += ' AND a.omr_image_path IS NOT NULL';
      }
      sql += ' ORDER BY a.completed_at DESC LIMIT ? OFFSET ?';
      bindings.push(limit, offset);

      const { results } = await env.DB.prepare(sql).bind(...bindings).all();

      const attemptsList = (results ?? []).map((row) => {
        const {
          qz_title,
          qz_share_code,
          qz_time_limit_minutes,
          qz_visibility,
          c_id,
          c_code,
          c_name,
          c_category,
          ...rest
        } = row;
        return {
          ...rest,
          quiz: qz_title
            ? {
                id: rest.quiz_id,
                title: qz_title,
                share_code: qz_share_code || null,
                time_limit_minutes: Number(qz_time_limit_minutes ?? 15),
                visibility: qz_visibility || 'public',
                course: c_id
                  ? {
                      id: c_id,
                      code: c_code || '',
                      name: c_name || '',
                      category: c_category || '',
                    }
                  : null,
              }
            : null,
        };
      });

      if (includeAnswers && attemptsList.length > 0 && attemptsList.length <= 20) {
        const byAttempt = new Map();
        const missingIds = [];
        const cleanAttempts = attemptsList.map((a) => {
          const { answers_json: rawAnswersJson, ...cleanAttempt } = a;
          const inlineAnswers = parseAttemptAnswersJson(rawAnswersJson, a.id);
          if (inlineAnswers.length > 0) {
            byAttempt.set(a.id, inlineAnswers);
          } else {
            missingIds.push(a.id);
          }
          return cleanAttempt;
        });

        if (missingIds.length > 0) {
          const placeholders = missingIds.map(() => '?').join(',');
          const { results: ansRows } = await env.DB.prepare(
            `SELECT * FROM attempt_answers WHERE attempt_id IN (${placeholders})`,
          )
            .bind(...missingIds)
            .all();
          for (const row of ansRows ?? []) {
            const parsed = parseUserRowFields(row);
            const list = byAttempt.get(parsed.attempt_id) ?? [];
            list.push(parsed);
            byAttempt.set(parsed.attempt_id, list);
          }
        }

        return jsonResponse({
          attempts: cleanAttempts.map((a) => ({
            ...a,
            answers: byAttempt.get(a.id) ?? [],
          })),
        });
      }

      return jsonResponse({ attempts: attemptsList });
    }

    if (method === 'POST') {
      const body = await readJsonBodySafe(request);
      const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
      if (!quizId) {
        return jsonResponse({ error: 'Missing quiz_id' }, 400);
      }
      const attemptId =
        typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID();
      const mode =
        body.mode === 'study' || body.mode === 'mistakes' || body.mode === 'exam'
          ? body.mode
          : 'exam';
      const score = Number(body.score ?? 0) || 0;
      const correctCount = Math.max(0, Number(body.correct_count ?? 0) || 0);
      const totalQuestions = Math.max(0, Number(body.total_questions ?? 0) || 0);
      const durationSeconds = Math.max(0, Number(body.duration_seconds ?? 0) || 0);
      const tabSwitchCount = Math.max(0, Number(body.tab_switch_count ?? 0) || 0);
      const omrImagePath =
        typeof body.omr_image_path === 'string' && body.omr_image_path.trim()
          ? body.omr_image_path.trim()
          : null;
      const completedAt =
        typeof body.completed_at === 'string' && body.completed_at.trim()
          ? body.completed_at.trim()
          : new Date().toISOString();

      const compactAnswers = normalizeCompactAttemptAnswers(body.answers, attemptId, completedAt);
      const answersJson = compactAnswers.length > 0 ? JSON.stringify(compactAnswers) : null;

      await env.DB.prepare(
        `INSERT OR REPLACE INTO attempts (
           id, quiz_id, user_id, mode, score, correct_count,
           total_questions, duration_seconds, tab_switch_count, omr_image_path, completed_at, answers_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          attemptId,
          quizId,
          userId,
          mode,
          score,
          correctCount,
          totalQuestions,
          durationSeconds,
          tabSwitchCount,
          omrImagePath,
          completedAt,
          answersJson,
        )
        .run();

      // Fast D1 + R2 leaderboard update if attempt belongs to a public quiz in exam/study mode
      if (mode === 'exam' || mode === 'study') {
        const quizMeta = await env.DB.prepare(
          'SELECT id, course_id, visibility, author_id FROM quizzes WHERE id = ?',
        )
          .bind(quizId)
          .first()
          .catch(() => null);
        if (quizMeta && quizMeta.visibility === 'public') {
          await env.DB.prepare(
            'UPDATE quizzes SET attempt_count = COALESCE(attempt_count, 0) + 1 WHERE id = ?',
          )
            .bind(quizId)
            .run()
            .catch(() => {});
          ctx.waitUntil(
            caches.default
              .delete(
                new Request(
                  `${url.origin}/quiz-leaderboard?quiz_id=${encodeURIComponent(quizId)}`,
                  { method: 'GET' },
                ),
              )
              .catch(() => {}),
          );
          ctx.waitUntil(
            appendAttemptToR2Leaderboard(
              env,
              {
                id: attemptId,
                quiz_id: quizId,
                mode,
                score,
                correct_count: correctCount,
                total_questions: totalQuestions,
                duration_seconds: durationSeconds,
                completed_at: completedAt,
              },
              quizMeta,
              userId,
            ),
          );
        }
      }

      return jsonResponse({ ok: true, id: attemptId, answersSaved: compactAnswers.length }, 201);
    }

    if (method === 'PATCH') {
      const body = await readJsonBodySafe(request);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }

      if (Array.isArray(body.clear_omr_ids) && body.clear_omr_ids.length > 0) {
        const ids = body.clear_omr_ids
          .filter((x) => typeof x === 'string' && x.trim())
          .slice(0, 80);
        if (ids.length > 0) {
          const placeholders = ids.map(() => '?').join(',');
          await env.DB.prepare(
            `UPDATE attempts SET omr_image_path = NULL WHERE user_id = ? AND id IN (${placeholders})`,
          )
            .bind(userId, ...ids)
            .run();
        }
        return jsonResponse({ ok: true, cleared: ids.length });
      }

      const attemptId = typeof body.id === 'string' ? body.id.trim() : '';
      if (!attemptId) {
        return jsonResponse({ error: 'Missing attempt id' }, 400);
      }
      const existing = await env.DB.prepare('SELECT * FROM attempts WHERE id = ?')
        .bind(attemptId)
        .first();
      if (!existing) {
        return jsonResponse({ error: 'Attempt not found' }, 404);
      }
      if (existing.user_id !== userId && !isAdminUser(authUser)) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }

      const nextScore = 'score' in body ? Number(body.score ?? 0) || 0 : Number(existing.score ?? 0);
      const nextCorrect =
        'correct_count' in body
          ? Math.max(0, Number(body.correct_count ?? 0) || 0)
          : Number(existing.correct_count ?? 0);
      const nextTotal =
        'total_questions' in body
          ? Math.max(0, Number(body.total_questions ?? 0) || 0)
          : Number(existing.total_questions ?? 0);
      const nextCompletedAt =
        typeof body.completed_at === 'string' && body.completed_at.trim()
          ? body.completed_at.trim()
          : existing.completed_at;
      const nextOmrImagePath =
        'omr_image_path' in body
          ? typeof body.omr_image_path === 'string' && body.omr_image_path.trim()
            ? body.omr_image_path.trim()
            : null
          : existing.omr_image_path;

      const hasNewAnswers = Array.isArray(body.answers);
      const nextAnswersJson = hasNewAnswers
        ? JSON.stringify(normalizeCompactAttemptAnswers(body.answers, attemptId, nextCompletedAt))
        : existing.answers_json ?? null;

      await env.DB.prepare(
        `UPDATE attempts
         SET score = ?, correct_count = ?, total_questions = ?, completed_at = ?, omr_image_path = ?, answers_json = ?
         WHERE id = ?`,
      )
        .bind(
          nextScore,
          nextCorrect,
          nextTotal,
          nextCompletedAt,
          nextOmrImagePath,
          nextAnswersJson,
          attemptId,
        )
        .run();

      return jsonResponse({ ok: true, id: attemptId });
    }

    if (method === 'DELETE') {
      if (url.searchParams.get('all') === '1') {
        await env.DB.batch([
          env.DB.prepare(
            'DELETE FROM attempt_answers WHERE attempt_id IN (SELECT id FROM attempts WHERE user_id = ?)',
          ).bind(userId),
          env.DB.prepare('DELETE FROM attempts WHERE user_id = ?').bind(userId),
        ]);
        return jsonResponse({ ok: true, cleared: true });
      }
      const attemptId = (url.searchParams.get('id') || '').trim();
      if (!attemptId) return jsonResponse({ error: 'Missing id' }, 400);
      const existing = await env.DB.prepare('SELECT user_id FROM attempts WHERE id = ?')
        .bind(attemptId)
        .first();
      if (!existing) return jsonResponse({ ok: true, deleted: false });
      if (existing.user_id !== userId && !isAdminUser(authUser)) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM attempt_answers WHERE attempt_id = ?').bind(attemptId),
        env.DB.prepare('DELETE FROM attempts WHERE id = ?').bind(attemptId),
      ]);
      return jsonResponse({ ok: true, deleted: attemptId });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 7. /api/cf/follows (GET, POST, DELETE) ---
  if (subPath === '/follows') {
    return await handleCfFollows(request, env, url, userId, method);
  }

  // --- 8. /api/cf/reports (GET, POST, PATCH) ---
  if (subPath === '/reports') {
    return await handleCfReports(request, env, url, userId, authUser, method);
  }

  // --- 9. /api/cf/orders (GET, POST, PATCH) ---
  if (subPath === '/orders') {
    return await handleCfOrders(request, env, ctx, url, userId, authUser, method);
  }

  // --- 10. /api/cf/ai-settings (GET, PUT/POST) ---
  if (subPath === '/ai-settings') {
    if (method === 'GET') {
      const row = await env.DB.prepare(
        'SELECT gemini_api_key, updated_at FROM user_ai_settings WHERE user_id = ?',
      )
        .bind(userId)
        .first();
      return jsonResponse({
        gemini_api_key: row ? String(row.gemini_api_key ?? '') : null,
        updated_at: row?.updated_at ?? null,
      });
    }
    if (method === 'PUT' || method === 'POST') {
      const body = await readJsonBodySafe(request);
      const key = typeof body?.gemini_api_key === 'string' ? body.gemini_api_key.trim() : '';
      const updatedAt = new Date().toISOString();
      await env.DB.prepare(
        'INSERT OR REPLACE INTO user_ai_settings (user_id, gemini_api_key, updated_at) VALUES (?, ?, ?)',
      )
        .bind(userId, key, updatedAt)
        .run();
      return jsonResponse({ ok: true, updated_at: updatedAt });
    }
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- 11. /api/cf/friend-stats (GET) ---
  if (subPath === '/friend-stats') {
    if (method !== 'GET') return jsonResponse({ error: 'Method not allowed' }, 405);
    return await handleCfFriendStats(env, url, userId);
  }

  // --- 12. /api/cf/messages (GET, POST, PATCH) ---
  if (subPath === '/messages') {
    return await handleCfMessages(request, env, ctx, url, userId, method);
  }

  // --- 13. /api/cf/content (GET, POST, PATCH, DELETE) ---
  if (subPath === '/content') {
    return await handleCfContent(request, env, ctx, url, userId, authUser, method);
  }

  // --- 14. /api/cf/media/* (POST upload, GET view/signed-url, DELETE) ---
  if (subPath === '/media' || subPath.startsWith('/media/')) {
    return await handleCfMedia(request, env, url, subPath, userId, authUser, method);
  }

  // --- 15. /api/cf/ai/generate-quiz (POST) ---
  if (subPath === '/ai/generate-quiz') {
    return await handleCfGenerateQuiz(request, env, userId);
  }

  // --- 16. /api/cf/semantic-recommend (POST, JWT required) ---
  if (subPath === '/semantic-recommend') {
    if (method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
    return await handleSemanticRecommend(request, env);
  }

  return jsonResponse({ error: 'Unknown /api/cf route' }, 404);
}

async function resolveAdminUserIdsForD1(env) {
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

async function pushRealtimeEvent(env, { userIds = [], broadcastDonations = false } = {}, event, ctx = null) {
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

async function insertD1Notification(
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

async function handleCfFollows(request, env, url, userId, method) {
  if (method === 'GET') {
    const targetUserId = (url.searchParams.get('user_id') || userId).trim();
    const mode = (url.searchParams.get('mode') || 'full').toLowerCase();

    if (mode === 'ids') {
      const [{ results: followingRows }, { results: followerRows }] = await Promise.all([
        env.DB.prepare('SELECT following_id FROM user_follows WHERE follower_id = ?')
          .bind(targetUserId)
          .all(),
        env.DB.prepare('SELECT follower_id FROM user_follows WHERE following_id = ?')
          .bind(targetUserId)
          .all(),
      ]);
      return jsonResponse({
        followingIds: (followingRows ?? []).map((r) => r.following_id),
        followerIds: (followerRows ?? []).map((r) => r.follower_id),
      });
    }

    if (mode === 'counts') {
      const [fwersRow, fwingRow, isFwingRow, targetFwsRow] = await Promise.all([
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?')
          .bind(targetUserId)
          .first(),
        env.DB.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?')
          .bind(targetUserId)
          .first(),
        targetUserId !== userId
          ? env.DB.prepare(
              'SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
            )
              .bind(userId, targetUserId)
              .first()
          : Promise.resolve(null),
        targetUserId !== userId
          ? env.DB.prepare(
              'SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
            )
              .bind(targetUserId, userId)
              .first()
          : Promise.resolve(null),
      ]);
      return jsonResponse({
        followersCount: Number(fwersRow?.cnt ?? 0),
        followingCount: Number(fwingRow?.cnt ?? 0),
        isFollowing: Boolean(isFwingRow?.ok),
        targetFollowsMe: Boolean(targetFwsRow?.ok),
      });
    }

    const [{ results: fwersRows }, { results: fwingRows }, myFwingRes] = await Promise.all([
      env.DB.prepare(
        `SELECT uf.follower_id AS uid, uf.created_at,
                COALESCE(pr.full_name, pp.full_name, '') AS full_name,
                COALESCE(pr.avatar_url, pp.avatar_url, '') AS avatar_url,
                COALESCE(pr.school, pp.school, '') AS school,
                COALESCE(pr.faculty, '') AS faculty,
                COALESCE(pr.student_class, pp.student_class, '') AS student_class,
                pr.last_seen_at, pr.show_active_status
         FROM user_follows uf
         LEFT JOIN profiles pr ON pr.id = uf.follower_id
         LEFT JOIN profiles_public pp ON pp.id = uf.follower_id
         WHERE uf.following_id = ?
         ORDER BY uf.created_at DESC`,
      )
        .bind(targetUserId)
        .all(),
      env.DB.prepare(
        `SELECT uf.following_id AS uid, uf.created_at,
                COALESCE(pr.full_name, pp.full_name, '') AS full_name,
                COALESCE(pr.avatar_url, pp.avatar_url, '') AS avatar_url,
                COALESCE(pr.school, pp.school, '') AS school,
                COALESCE(pr.faculty, '') AS faculty,
                COALESCE(pr.student_class, pp.student_class, '') AS student_class,
                pr.last_seen_at, pr.show_active_status
         FROM user_follows uf
         LEFT JOIN profiles pr ON pr.id = uf.following_id
         LEFT JOIN profiles_public pp ON pp.id = uf.following_id
         WHERE uf.follower_id = ?
         ORDER BY uf.created_at DESC`,
      )
        .bind(targetUserId)
        .all(),
      targetUserId !== userId
        ? env.DB.prepare('SELECT following_id FROM user_follows WHERE follower_id = ?')
            .bind(userId)
            .all()
        : Promise.resolve({ results: null }),
    ]);

    const mapMember = (r) => ({
      id: r.uid,
      full_name: r.full_name || 'Thành viên',
      avatar_url: r.avatar_url || '',
      school: r.school || '',
      faculty: r.faculty || '',
      student_class: r.student_class || '',
      last_seen_at: r.last_seen_at ?? null,
      show_active_status: r.show_active_status === null || r.show_active_status === undefined ? true : Boolean(r.show_active_status),
    });

    const followers = (fwersRows ?? []).map(mapMember);
    const following = (fwingRows ?? []).map(mapMember);
    const myFollowingIds =
      targetUserId === userId
        ? following.map((m) => m.id)
        : (myFwingRes?.results ?? []).map((r) => r.following_id);

    return jsonResponse({ followers, following, myFollowingIds });
  }

  if (method === 'POST') {
    const body = await readJsonBodySafe(request);
    const followingId = typeof body?.following_id === 'string' ? body.following_id.trim() : '';
    if (!followingId || followingId === userId) {
      return jsonResponse({ error: 'Invalid following_id' }, 400);
    }
    const existing = await env.DB.prepare(
      'SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
    )
      .bind(userId, followingId)
      .first();

    if (!existing) {
      await env.DB.prepare(
        'INSERT OR IGNORE INTO user_follows (follower_id, following_id, created_at) VALUES (?, ?, ?)',
      )
        .bind(userId, followingId, new Date().toISOString())
        .run();

      const mutualRow = await env.DB.prepare(
        'SELECT 1 AS ok FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
      )
        .bind(followingId, userId)
        .first();
      await insertD1Notification(env, {
        targetUserId: followingId,
        actorId: userId,
        type: 'new_follower',
        metadata: { is_mutual: Boolean(mutualRow?.ok) },
      });
    }
    return jsonResponse({ ok: true, following_id: followingId });
  }

  if (method === 'DELETE') {
    const body = await readJsonBodySafe(request);
    const followingId = (url.searchParams.get('following_id') || body?.following_id || '').trim();
    if (!followingId) return jsonResponse({ error: 'Missing following_id' }, 400);
    await env.DB.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?')
      .bind(userId, followingId)
      .run();
    return jsonResponse({ ok: true, unfollowed: followingId });
  }

  return jsonResponse({ error: 'Method not allowed' }, 405);
}

function formatD1WrongAnswerLabel(question, ansRow) {
  if (!ansRow || ansRow.is_correct) return null;
  const qType = question.question_type || 'mcq';
  const options = Array.isArray(question.options) ? question.options : [];
  if (qType === 'short_answer') {
    const txt = String(ansRow.short_answer_text || '').trim();
    return txt ? `Trả lời: ${txt.slice(0, 60)}` : 'Chưa nhập đáp án';
  }
  if (qType === 'true_false') {
    const arr = Array.isArray(ansRow.tf_selected) ? ansRow.tf_selected : [];
    const labels = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const parts = arr
      .map((val, idx) =>
        val === true ? `${labels[idx] || idx + 1}:Đ` : val === false ? `${labels[idx] || idx + 1}:S` : null,
      )
      .filter(Boolean);
    return parts.length > 0 ? parts.join(' • ') : 'Chưa chọn đủ ý';
  }
  if (qType === 'multi_select') {
    const indices = Array.isArray(ansRow.selected_indices) ? ansRow.selected_indices : [];
    if (indices.length === 0) return 'Chưa chọn đáp án';
    const letters = indices.map((i) => String.fromCharCode(65 + Number(i)));
    return `Chọn ${letters.join(', ')}`;
  }
  if (qType === 'dropdown_match') {
    return 'Ghép đáp án chưa đúng';
  }
  const idx = ansRow.selected_index;
  if (idx === null || idx === undefined || !Number.isFinite(Number(idx))) {
    return 'Chưa chọn đáp án';
  }
  const n = Number(idx);
  const letter = String.fromCharCode(65 + n);
  const text = typeof options[n] === 'string' ? options[n].trim().slice(0, 48) : '';
  return text ? `${letter}. ${text}` : `Phương án ${letter}`;
}

async function handleCfReports(request, env, url, userId, authUser, method) {
  const isAdm = isAdminUser(authUser);

  if (method === 'GET') {
    const action = (url.searchParams.get('action') || '').trim();

    if (action === 'admin_list') {
      if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);
      const { results } = await env.DB.prepare(
        `SELECT qr.id, qr.status, qr.reason, qr.resolution_note, qr.created_at, qr.question_id, qr.reporter_id,
                q.content AS q_content, q.order_index AS q_order_index, q.quiz_id AS q_quiz_id,
                qz.title AS qz_title, qz.share_code AS qz_share_code,
                COALESCE(pr.full_name, pp.full_name, 'Thành viên') AS reporter_name
         FROM question_reports qr
         LEFT JOIN questions q ON q.id = qr.question_id
         LEFT JOIN quizzes qz ON qz.id = q.quiz_id
         LEFT JOIN profiles pr ON pr.id = qr.reporter_id
         LEFT JOIN profiles_public pp ON pp.id = qr.reporter_id
         ORDER BY qr.created_at DESC
         LIMIT 1000`,
      ).all();
      const reports = (results ?? []).map((r) => ({
        id: r.id,
        status: r.status,
        reason: r.reason,
        resolution_note: r.resolution_note ?? null,
        created_at: r.created_at,
        question: r.question_id
          ? {
              id: r.question_id,
              content: r.q_content || '',
              order_index: Number(r.q_order_index ?? 0),
              quiz_id: r.q_quiz_id || '',
              quiz: r.q_quiz_id
                ? {
                    id: r.q_quiz_id,
                    title: r.qz_title || '',
                    share_code: r.qz_share_code ?? null,
                  }
                : null,
            }
          : null,
        reporter: r.reporter_id
          ? { id: r.reporter_id, full_name: r.reporter_name || 'Thành viên' }
          : null,
      }));
      return jsonResponse({ reports });
    }

    if (action === 'my_open_counts') {
      const { results } = await env.DB.prepare(
        `SELECT q.quiz_id, COUNT(*) AS cnt
         FROM question_reports qr
         INNER JOIN questions q ON q.id = qr.question_id
         INNER JOIN quizzes qz ON qz.id = q.quiz_id
         WHERE qz.author_id = ? AND qr.status = 'open'
         GROUP BY q.quiz_id`,
      )
        .bind(userId)
        .all();
      const byQuizId = {};
      for (const r of results ?? []) {
        if (r?.quiz_id) byQuizId[r.quiz_id] = Number(r.cnt ?? 0);
      }
      return jsonResponse({ byQuizId });
    }

    if (action === 'error_stats') {
      const quizId = (url.searchParams.get('quiz_id') || '').trim();
      if (!quizId) return jsonResponse({ error: 'Missing quiz_id' }, 400);
      const quizRow = await env.DB.prepare('SELECT id, author_id FROM quizzes WHERE id = ?')
        .bind(quizId)
        .first();
      if (!quizRow) return jsonResponse({ error: 'Quiz not found' }, 404);
      if (quizRow.author_id !== userId && !isAdm) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }

      const [{ results: qRows }, { results: attemptInlineRows }, { results: ansRows }, { results: repRows }] = await Promise.all([
        env.DB.prepare(
          'SELECT id, order_index, question_type, content, options FROM questions WHERE quiz_id = ? ORDER BY order_index ASC',
        )
          .bind(quizId)
          .all(),
        env.DB.prepare(
          `SELECT id, answers_json FROM attempts
           WHERE quiz_id = ? AND mode != 'mistakes' AND answers_json IS NOT NULL AND answers_json != ''`,
        )
          .bind(quizId)
          .all(),
        env.DB.prepare(
          `SELECT aa.question_id, aa.selected_index, aa.selected_indices, aa.tf_selected,
                  aa.short_answer_text, aa.match_answers, aa.is_correct
           FROM attempt_answers aa
           INNER JOIN attempts a ON a.id = aa.attempt_id
           INNER JOIN questions q ON q.id = aa.question_id
           WHERE q.quiz_id = ? AND a.quiz_id = ? AND a.mode != 'mistakes'
             AND (a.answers_json IS NULL OR a.answers_json = '')`,
        )
          .bind(quizId, quizId)
          .all(),
        env.DB.prepare(
          `SELECT qr.question_id, COUNT(*) AS open_cnt
           FROM question_reports qr
           INNER JOIN questions q ON q.id = qr.question_id
           WHERE q.quiz_id = ? AND qr.status = 'open'
           GROUP BY qr.question_id`,
        )
          .bind(quizId)
          .all(),
      ]);

      const parsedQuestions = (qRows ?? []).map((raw) => parseRowFields(raw));
      const qMap = new Map(parsedQuestions.map((q) => [q.id, q]));
      const openRepMap = new Map((repRows ?? []).map((r) => [r.question_id, Number(r.open_cnt ?? 0)]));

      const statsByQ = new Map();
      for (const q of parsedQuestions) {
        statsByQ.set(q.id, { total: 0, wrong: 0, wrongFreq: new Map() });
      }

      const tallyAnswer = (ans) => {
        const st = statsByQ.get(ans.question_id);
        const q = qMap.get(ans.question_id);
        if (!st || !q) return;
        st.total += 1;
        if (!ans.is_correct) {
          st.wrong += 1;
          const lbl = formatD1WrongAnswerLabel(q, ans);
          if (lbl) {
            st.wrongFreq.set(lbl, (st.wrongFreq.get(lbl) ?? 0) + 1);
          }
        }
      };

      for (const attRow of attemptInlineRows ?? []) {
        const inlineList = parseAttemptAnswersJson(attRow.answers_json, attRow.id);
        for (const ans of inlineList) tallyAnswer(ans);
      }

      for (const rawAns of ansRows ?? []) {
        tallyAnswer(parseUserRowFields(rawAns));
      }

      const stats = parsedQuestions
        .map((q) => {
          const st = statsByQ.get(q.id);
          const total = st?.total ?? 0;
          const wrong = st?.wrong ?? 0;
          let topWrong = null;
          let topFreq = 0;
          for (const [lbl, freq] of (st?.wrongFreq ?? new Map()).entries()) {
            if (freq > topFreq || (freq === topFreq && topWrong && lbl < topWrong)) {
              topWrong = lbl;
              topFreq = freq;
            }
          }
          return {
            question_id: q.id,
            order_index: Number(q.order_index ?? 0),
            question_type: q.question_type || 'mcq',
            content: q.content || '',
            total_attempts: total,
            wrong_count: wrong,
            error_rate: total > 0 ? Math.round((wrong * 1000) / total) / 10 : 0,
            most_common_wrong_answer: topWrong,
            open_reports_count: openRepMap.get(q.id) ?? 0,
          };
        })
        .sort(
          (a, b) =>
            b.error_rate - a.error_rate ||
            b.wrong_count - a.wrong_count ||
            a.order_index - b.order_index,
        );

      return jsonResponse({ stats });
    }

    const quizId = (url.searchParams.get('quiz_id') || '').trim();
    if (!quizId) return jsonResponse({ error: 'Missing quiz_id' }, 400);
    const quizRow = await env.DB.prepare('SELECT id, author_id FROM quizzes WHERE id = ?')
      .bind(quizId)
      .first();
    if (!quizRow) return jsonResponse({ reports: [] });
    if (quizRow.author_id !== userId && !isAdm) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    const { results } = await env.DB.prepare(
      `SELECT qr.*,
              COALESCE(pr.full_name, pp.full_name, 'Thành viên') AS reporter_full_name,
              COALESCE(pr.student_class, pp.student_class, '') AS reporter_student_class
       FROM question_reports qr
       INNER JOIN questions q ON q.id = qr.question_id
       LEFT JOIN profiles pr ON pr.id = qr.reporter_id
       LEFT JOIN profiles_public pp ON pp.id = qr.reporter_id
       WHERE q.quiz_id = ?
       ORDER BY qr.created_at DESC`,
    )
      .bind(quizId)
      .all();

    const reports = (results ?? []).map((r) => {
      const { reporter_full_name, reporter_student_class, ...rest } = r;
      return {
        ...rest,
        reporter: r.reporter_id
          ? {
              id: r.reporter_id,
              full_name: reporter_full_name || 'Thành viên',
              student_class: reporter_student_class || '',
            }
          : null,
      };
    });
    return jsonResponse({ reports });
  }

  if (method === 'POST') {
    const rl = await checkKvRateLimit(env, {
      scope: 'reports',
      key: userId,
      limit: 15,
      windowSeconds: 600,
      message: 'Bạn gửi báo lỗi câu hỏi quá nhanh. Vui lòng thử lại sau ít phút.',
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const body = await readJsonBodySafe(request);
    const questionId = typeof body?.question_id === 'string' ? body.question_id.trim() : '';
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (!questionId || !reason) {
      return jsonResponse({ error: 'Missing question_id or reason' }, 400);
    }

    const qInfo = await env.DB.prepare(
      `SELECT q.id, q.order_index, q.quiz_id, qz.author_id, qz.title, qz.share_code
       FROM questions q
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE q.id = ?`,
    )
      .bind(questionId)
      .first();

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO question_reports (id, question_id, reporter_id, reason, status, resolution_note, created_at)
       VALUES (?, ?, ?, ?, 'open', NULL, ?)`,
    )
      .bind(id, questionId, userId, reason, nowIso)
      .run();

    if (qInfo?.author_id && qInfo.author_id !== userId) {
      await insertD1Notification(env, {
        targetUserId: qInfo.author_id,
        actorId: userId,
        type: 'question_reported',
        quizId: qInfo.quiz_id,
        metadata: {
          quiz_title: qInfo.title || '',
          share_code: qInfo.share_code || null,
          question_id: questionId,
          question_order: Number(qInfo.order_index ?? 0),
          report_reason: reason.slice(0, 280),
        },
      });
    }

    return jsonResponse({ ok: true, id }, 201);
  }

  if (method === 'PATCH') {
    const body = await readJsonBodySafe(request);
    const reportId = typeof body?.id === 'string' ? body.id.trim() : '';
    const nextStatus = body?.status === 'open' ? 'open' : 'resolved';
    const resolutionNote =
      typeof body?.resolution_note === 'string' && body.resolution_note.trim()
        ? body.resolution_note.trim().slice(0, 280)
        : null;
    if (!reportId) return jsonResponse({ error: 'Missing report id' }, 400);

    const existing = await env.DB.prepare(
      `SELECT qr.*, q.order_index, q.quiz_id, qz.author_id, qz.title, qz.share_code
       FROM question_reports qr
       INNER JOIN questions q ON q.id = qr.question_id
       INNER JOIN quizzes qz ON qz.id = q.quiz_id
       WHERE qr.id = ?`,
    )
      .bind(reportId)
      .first();

    if (!existing) return jsonResponse({ error: 'Report not found' }, 404);
    if (existing.author_id !== userId && !isAdm) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    await env.DB.prepare(
      'UPDATE question_reports SET status = ?, resolution_note = ? WHERE id = ?',
    )
      .bind(nextStatus, resolutionNote, reportId)
      .run();

    if (existing.status === 'open' && nextStatus === 'resolved' && existing.reporter_id && existing.reporter_id !== userId) {
      await insertD1Notification(env, {
        targetUserId: existing.reporter_id,
        actorId: userId,
        type: 'report_resolved',
        quizId: existing.quiz_id,
        metadata: {
          quiz_title: existing.title || '',
          share_code: existing.share_code || null,
          question_order: Number(existing.order_index ?? 0),
          ...(resolutionNote ? { resolution_note: resolutionNote } : {}),
        },
      });
    }

    return jsonResponse({ ok: true, id: reportId, status: nextStatus, resolution_note: resolutionNote });
  }

  return jsonResponse({ error: 'Method not allowed' }, 405);
}

function generateOrderCodeD1() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `MUA-${suffix}`;
}

async function handleCfOrders(request, env, ctx, url, userId, authUser, method) {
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

async function handleCfFriendStats(env, url, viewerId) {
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

async function handleCfMessages(request, env, ctx, url, userId, method) {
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

async function handleCfContent(request, env, ctx, url, userId, authUser, method) {
  const isAdm = isAdminUser(authUser);
  const body = method === 'GET' ? null : await readJsonBodySafe(request);
  const entity = String(url.searchParams.get('entity') || body?.entity || '').trim().toLowerCase();
  const action = String(url.searchParams.get('action') || body?.action || '').trim().toLowerCase();

  // --- QUIZ & QUESTIONS ---
  if (entity === 'quiz') {
    if (method === 'GET' && action === 'get_for_edit') {
      const quizId = (url.searchParams.get('id') || '').trim();
      if (!quizId) return jsonResponse({ error: 'Missing quiz id' }, 400);
      const quizRow = await env.DB.prepare('SELECT * FROM quizzes WHERE id = ?').bind(quizId).first();
      if (!quizRow) return jsonResponse({ error: 'Quiz not found' }, 404);
      if (quizRow.author_id !== userId && !isAdm) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }
      const { results: qRows } = await env.DB.prepare(
        'SELECT * FROM questions WHERE quiz_id = ? ORDER BY order_index ASC',
      )
        .bind(quizId)
        .all();
      return jsonResponse({
        quiz: parseRowFields(quizRow),
        questions: (qRows ?? []).map(parseRowFields),
      });
    }

    if (method === 'GET' && action === 'list_mine') {
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 200) || 200));
      const { results } = await env.DB.prepare(
        `SELECT q.*,
                c.id AS c_id, c.code AS c_code, c.name AS c_name, c.category AS c_category, c.icon AS c_icon, c.color AS c_color, c.school AS c_school,
                (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id) AS live_attempt_count
         FROM quizzes q
         LEFT JOIN courses c ON c.id = q.course_id
         WHERE q.author_id = ?
         ORDER BY q.created_at DESC
         LIMIT ?`,
      )
        .bind(userId, limit)
        .all();
      const quizzes = (results ?? []).map((raw) => {
        const { c_id, c_code, c_name, c_category, c_icon, c_color, c_school, live_attempt_count, ...rest } = raw;
        const parsed = parseRowFields(rest);
        return {
          ...parsed,
          attempt_count: Math.max(Number(parsed.attempt_count ?? 0), Number(live_attempt_count ?? 0)),
          course: c_id
            ? { id: c_id, code: c_code, name: c_name, category: c_category, icon: c_icon, color: c_color, school: c_school }
            : null,
        };
      });
      return jsonResponse({ quizzes });
    }

    if (method === 'POST' && action === 'save_with_questions') {
      const quizInput = body?.quiz;
      const questionsInput = Array.isArray(body?.questions) ? body.questions : [];
      if (!quizInput || !quizInput.title) {
        return jsonResponse({ error: 'Missing quiz payload or title' }, 400);
      }

      const nowIso = new Date().toISOString();
      const isEdit = Boolean(quizInput.id);
      const quizId = isEdit ? String(quizInput.id).trim() : crypto.randomUUID();

      if (isEdit) {
        const existing = await env.DB.prepare('SELECT * FROM quizzes WHERE id = ?').bind(quizId).first();
        if (!existing) return jsonResponse({ error: 'Quiz not found' }, 404);
        if (existing.author_id !== userId && !isAdm) {
          return jsonResponse({ error: 'Forbidden' }, 403);
        }
      }

      const qTypesSummary = {};
      for (const q of questionsInput) {
        const t = q.question_type || 'mcq';
        qTypesSummary[t] = (qTypesSummary[t] ?? 0) + 1;
      }

      const existingRow = isEdit
        ? await env.DB.prepare('SELECT * FROM quizzes WHERE id = ?').bind(quizId).first()
        : null;

      const resolvedGradeLevel =
        'grade_level' in quizInput
          ? normalizeGradeLevelWorker(quizInput.grade_level)
          : normalizeGradeLevelWorker(existingRow?.grade_level);

      await env.DB.prepare(
        `INSERT OR REPLACE INTO quizzes (
           id, course_id, title, description, author_id, visibility, share_code,
           time_limit_minutes, shuffle_questions, shuffle_options, source_type,
           difficulty, language, purpose, grade_level, is_official, is_archived, is_author_featured,
           question_count, question_types_summary, attempt_count, rating_avg, rating_count,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          quizId,
          quizInput.course_id || null,
          String(quizInput.title).trim(),
          String(quizInput.description || ''),
          existingRow?.author_id ?? userId,
          quizInput.visibility || existingRow?.visibility || 'public',
          quizInput.share_code || existingRow?.share_code || '',
          Math.max(1, Number(quizInput.time_limit_minutes ?? 15)),
          quizInput.shuffle_questions ? 1 : 0,
          quizInput.shuffle_options ? 1 : 0,
          quizInput.source_type || existingRow?.source_type || 'manual',
          quizInput.difficulty || existingRow?.difficulty || 'medium',
          quizInput.language || existingRow?.language || 'vi',
          quizInput.purpose || existingRow?.purpose || 'exam',
          resolvedGradeLevel,
          existingRow ? Number(existingRow.is_official ?? 0) : 0,
          quizInput.is_archived ? 1 : 0,
          existingRow ? Number(existingRow.is_author_featured ?? 0) : 0,
          questionsInput.length,
          JSON.stringify(qTypesSummary),
          Number(existingRow?.attempt_count ?? 0),
          Number(existingRow?.rating_avg ?? 0),
          Number(existingRow?.rating_count ?? 0),
          existingRow?.created_at ?? nowIso,
          nowIso,
        )
        .run();

      const retainedIds = [];
      const statements = [];
      for (let i = 0; i < questionsInput.length; i++) {
        const q = questionsInput[i];
        const qId =
          typeof q.id === 'string' && q.id.trim()
            ? q.id.trim()
            : typeof q.tempId === 'string' && /^[0-9a-f-]{36}$/i.test(q.tempId)
              ? q.tempId
              : crypto.randomUUID();
        retainedIds.push(qId);
        statements.push(
          env.DB.prepare(
            `INSERT OR REPLACE INTO questions (
               id, quiz_id, question_type, passage, content, options, correct_index,
               correct_indices, tf_answers, short_answers, match_items, explanation,
               difficulty, image_url, order_index, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            qId,
            quizId,
            q.question_type || 'mcq',
            q.passage || '',
            q.content || '',
            JSON.stringify(Array.isArray(q.options) ? q.options : []),
            Number(q.correct_index ?? 0) || 0,
            q.correct_indices ? JSON.stringify(q.correct_indices) : null,
            q.tf_answers ? JSON.stringify(q.tf_answers) : null,
            q.short_answers ? JSON.stringify(q.short_answers) : null,
            q.match_items ? JSON.stringify(q.match_items) : null,
            q.explanation || '',
            q.difficulty || 'medium',
            q.image_url || null,
            Number(q.order_index ?? i),
            q.created_at || nowIso,
          ),
        );
      }

      let previousQuestionIds = [];
      if (isEdit) {
        const { results: prevQRows } = await env.DB.prepare(
          'SELECT id FROM questions WHERE quiz_id = ?',
        )
          .bind(quizId)
          .all();
        previousQuestionIds = (prevQRows ?? []).map((r) => String(r.id));
        if (retainedIds.length > 0) {
          const placeholders = retainedIds.map(() => '?').join(',');
          await env.DB.prepare(
            `DELETE FROM questions WHERE quiz_id = ? AND id NOT IN (${placeholders})`,
          )
            .bind(quizId, ...retainedIds)
            .run();
        } else {
          await env.DB.prepare('DELETE FROM questions WHERE quiz_id = ?').bind(quizId).run();
        }
      }

      for (let i = 0; i < statements.length; i += 40) {
        await env.DB.batch(statements.slice(i, i + 40));
      }

      const retainedSet = new Set(retainedIds);
      const removedQuestionIds = previousQuestionIds.filter((id) => !retainedSet.has(id));

      ctx.waitUntil(
        Promise.all([
          syncR2AfterMutation(env, 'quizzes', quizId),
          purgeEdgeCacheForTable('quizzes'),
          purgeEdgeCacheForTable('questions'),
          syncVectorForQuiz(env, quizId, removedQuestionIds),
        ]).catch(() => {}),
      );

      return jsonResponse({ ok: true, id: quizId });
    }

    if (method === 'PATCH' && action === 'hype') {
      const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
      const nextFeatured = Boolean(body?.is_author_featured);
      if (!quizId) return jsonResponse({ error: 'Missing quiz_id' }, 400);
      const quiz = await env.DB.prepare('SELECT * FROM quizzes WHERE id = ?').bind(quizId).first();
      if (!quiz) return jsonResponse({ error: 'Quiz not found' }, 404);
      if (quiz.author_id !== userId && !isAdm) return jsonResponse({ error: 'Forbidden' }, 403);

      const nowIso = new Date().toISOString();
      const ops = [];
      if (nextFeatured && quiz.course_id) {
        ops.push(
          env.DB.prepare(
            'UPDATE quizzes SET is_author_featured = 0 WHERE author_id = ? AND course_id = ? AND is_author_featured = 1 AND id != ?',
          ).bind(quiz.author_id, quiz.course_id, quizId),
        );
      }
      ops.push(
        env.DB.prepare('UPDATE quizzes SET is_author_featured = ?, updated_at = ? WHERE id = ?').bind(
          nextFeatured ? 1 : 0,
          nowIso,
          quizId,
        ),
      );
      await env.DB.batch(ops);
      ctx.waitUntil(
        Promise.all([
          syncR2AfterMutation(env, 'quizzes', quizId),
          purgeEdgeCacheForTable('quizzes'),
        ]).catch(() => {}),
      );
      return jsonResponse({ ok: true, is_author_featured: nextFeatured });
    }

    if (method === 'PATCH' && action === 'bulk_update') {
      const quizIds = Array.isArray(body?.quiz_ids)
        ? body.quiz_ids.filter((x) => typeof x === 'string' && x.trim())
        : [];
      const patch = body?.patch && typeof body.patch === 'object' ? body.patch : {};
      if (quizIds.length === 0) return jsonResponse({ error: 'Missing quiz_ids' }, 400);

      const setCols = ['updated_at = ?'];
      const vals = [new Date().toISOString()];
      if ('visibility' in patch && typeof patch.visibility === 'string') {
        setCols.push('visibility = ?');
        vals.push(patch.visibility);
        if (patch.visibility !== 'public') {
          setCols.push('is_author_featured = 0');
        }
      }
      if ('is_archived' in patch) {
        setCols.push('is_archived = ?');
        vals.push(patch.is_archived ? 1 : 0);
        if (patch.is_archived) setCols.push('is_author_featured = 0');
      }
      if ('time_limit_minutes' in patch && Number.isFinite(Number(patch.time_limit_minutes))) {
        setCols.push('time_limit_minutes = ?');
        vals.push(Math.max(1, Math.round(Number(patch.time_limit_minutes))));
      }
      if ('course_id' in patch) {
        setCols.push('course_id = ?');
        vals.push(patch.course_id || null);
      }
      if ('difficulty' in patch && typeof patch.difficulty === 'string') {
        setCols.push('difficulty = ?');
        vals.push(patch.difficulty);
      }
      if ('purpose' in patch && typeof patch.purpose === 'string') {
        setCols.push('purpose = ?');
        vals.push(patch.purpose);
      }
      if ('grade_level' in patch) {
        setCols.push('grade_level = ?');
        vals.push(normalizeGradeLevelWorker(patch.grade_level));
      }
      if ('shuffle_questions' in patch) {
        setCols.push('shuffle_questions = ?');
        vals.push(patch.shuffle_questions ? 1 : 0);
      }
      if ('shuffle_options' in patch) {
        setCols.push('shuffle_options = ?');
        vals.push(patch.shuffle_options ? 1 : 0);
      }

      const placeholders = quizIds.map(() => '?').join(',');
      const ownerWhere = isAdm ? '' : ' AND author_id = ?';
      const bindings = [...vals, ...quizIds, ...(isAdm ? [] : [userId])];
      await env.DB.prepare(
        `UPDATE quizzes SET ${setCols.join(', ')} WHERE id IN (${placeholders})${ownerWhere}`,
      )
        .bind(...bindings)
        .run();

      ctx.waitUntil(
        Promise.all([
          rebuildR2QuizzesCatalog(env),
          rebuildR2CollectionsCatalog(env),
          purgeEdgeCacheForTable('quizzes'),
          ...quizIds.map((qid) => syncVectorForQuiz(env, qid)),
        ]).catch(() => {}),
      );
      return jsonResponse({ ok: true, count: quizIds.length });
    }

    if (method === 'DELETE') {
      const ids = Array.isArray(body?.quiz_ids)
        ? body.quiz_ids.filter((x) => typeof x === 'string' && x.trim())
        : (url.searchParams.get('id') || body?.id || '').trim()
          ? [(url.searchParams.get('id') || body?.id || '').trim()]
          : [];
      if (ids.length === 0) return jsonResponse({ error: 'Missing quiz id' }, 400);

      const placeholders = ids.map(() => '?').join(',');
      const { results: ownedRows } = await env.DB.prepare(
        `SELECT id, author_id FROM quizzes WHERE id IN (${placeholders})`,
      )
        .bind(...ids)
        .all();
      const allowedIds = (ownedRows ?? [])
        .filter((r) => isAdm || r.author_id === userId)
        .map((r) => r.id);
      if (allowedIds.length === 0) {
        return jsonResponse({ error: 'Forbidden or not found' }, 403);
      }

      const delPlaceholders = allowedIds.map(() => '?').join(',');
      const { results: doomedQRows } = await env.DB.prepare(
        `SELECT id FROM questions WHERE quiz_id IN (${delPlaceholders})`,
      )
        .bind(...allowedIds)
        .all();
      const doomedVectorIds = [
        ...allowedIds.map((qid) => `quiz:${qid}`),
        ...(doomedQRows ?? []).map((qr) => `q:${qr.id}`),
      ];

      await env.DB.batch([
        env.DB.prepare(`DELETE FROM questions WHERE quiz_id IN (${delPlaceholders})`).bind(...allowedIds),
        env.DB.prepare(`DELETE FROM quiz_collection_items WHERE quiz_id IN (${delPlaceholders})`).bind(...allowedIds),
        env.DB.prepare(`DELETE FROM quizzes WHERE id IN (${delPlaceholders})`).bind(...allowedIds),
      ]);

      ctx.waitUntil(
        Promise.all([
          ...(env.R2_CDN ? allowedIds.map((qid) => env.R2_CDN.delete(`quizzes/${qid}.json`)) : []),
          rebuildR2QuizzesCatalog(env),
          rebuildR2CollectionsCatalog(env),
          purgeEdgeCacheForTable('quizzes'),
          deleteVectorsByIds(env, doomedVectorIds),
        ]).catch(() => {}),
      );
      return jsonResponse({ ok: true, deleted: allowedIds });
    }
  }

  // --- STUDY NOTES ---
  if (entity === 'study_note') {
    if (method === 'POST' || method === 'PATCH') {
      const isEdit = Boolean(body?.id);
      const noteId = isEdit ? String(body.id).trim() : crypto.randomUUID();
      const existing = isEdit
        ? await env.DB.prepare('SELECT * FROM study_notes WHERE id = ?').bind(noteId).first()
        : null;
      if (isEdit && !existing) return jsonResponse({ error: 'Study note not found' }, 404);
      if (existing && existing.author_id !== userId && !isAdm) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }
      const nowIso = new Date().toISOString();
      const resolvedNoteGradeLevel =
        body && 'grade_level' in body
          ? normalizeGradeLevelWorker(body.grade_level)
          : normalizeGradeLevelWorker(existing?.grade_level);
      await env.DB.prepare(
        `INSERT OR REPLACE INTO study_notes (
           id, course_id, title, summary, content, author_id, is_official, language, grade_level, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          noteId,
          body?.course_id || null,
          String(body?.title || '').trim(),
          String(body?.summary || '').trim(),
          String(body?.content || '').trim(),
          existing?.author_id ?? userId,
          existing ? Number(existing.is_official ?? 0) : 0,
          body?.language === 'en' ? 'en' : 'vi',
          resolvedNoteGradeLevel,
          existing?.created_at ?? nowIso,
          nowIso,
        )
        .run();

      const savedRow = await env.DB.prepare(
        `SELECT n.*, c.id AS c_id, c.code AS c_code, c.name AS c_name, c.category AS c_category, c.icon AS c_icon, c.color AS c_color, c.school AS c_school,
                COALESCE(pr.full_name, pp.full_name, '') AS a_full_name,
                COALESCE(pr.student_class, pp.student_class, '') AS a_student_class,
                COALESCE(pr.school, pp.school, '') AS a_school
         FROM study_notes n
         LEFT JOIN courses c ON c.id = n.course_id
         LEFT JOIN profiles pr ON pr.id = n.author_id
         LEFT JOIN profiles_public pp ON pp.id = n.author_id
         WHERE n.id = ?`,
      )
        .bind(noteId)
        .first();

      ctx.waitUntil(
        Promise.all([
          syncR2AfterMutation(env, 'study_notes', noteId),
          purgeEdgeCacheForTable('study_notes'),
          syncVectorForStudyNote(env, noteId),
        ]).catch(() => {}),
      );

      const { c_id, c_code, c_name, c_category, c_icon, c_color, c_school, a_full_name, a_student_class, a_school, ...rest } = savedRow;
      return jsonResponse({
        ok: true,
        note: {
          ...parseRowFields(rest),
          course: c_id ? { id: c_id, code: c_code, name: c_name, category: c_category, icon: c_icon, color: c_color, school: c_school } : null,
          author: savedRow.author_id ? { id: savedRow.author_id, full_name: a_full_name, student_class: a_student_class, school: a_school } : null,
        },
      });
    }

    if (method === 'DELETE') {
      const noteId = (url.searchParams.get('id') || body?.id || '').trim();
      if (!noteId) return jsonResponse({ error: 'Missing note id' }, 400);
      const existing = await env.DB.prepare('SELECT author_id FROM study_notes WHERE id = ?').bind(noteId).first();
      if (!existing) return jsonResponse({ ok: true });
      if (existing.author_id !== userId && !isAdm) return jsonResponse({ error: 'Forbidden' }, 403);

      await env.DB.prepare('DELETE FROM study_notes WHERE id = ?').bind(noteId).run();
      ctx.waitUntil(
        Promise.all([
          ...(env.R2_CDN ? [env.R2_CDN.delete(`notes/${noteId}.json`)] : []),
          rebuildR2StudyNotesCatalog(env),
          purgeEdgeCacheForTable('study_notes'),
          deleteVectorsByIds(env, [`note:${noteId}`]),
        ]).catch(() => {}),
      );
      return jsonResponse({ ok: true, deleted: noteId });
    }
  }

  // --- COURSES ---
  if (entity === 'course') {
    if (method === 'POST' || method === 'PATCH') {
      const isEdit = Boolean(body?.id);
      const courseId = isEdit ? String(body.id).trim() : crypto.randomUUID();
      const existing = isEdit
        ? await env.DB.prepare('SELECT * FROM courses WHERE id = ?').bind(courseId).first()
        : null;
      if (isEdit && !existing) return jsonResponse({ error: 'Course not found' }, 404);
      if (existing && existing.created_by !== userId && !isAdm) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }

      const code = String(body?.code || '').trim().toUpperCase();
      const dup = await env.DB.prepare('SELECT id FROM courses WHERE UPPER(code) = ? AND id != ?')
        .bind(code, courseId)
        .first();
      if (dup) {
        return jsonResponse({ error: `Mã học phần "${code}" đã tồn tại trong hệ thống.`, code: '23505' }, 409);
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT OR REPLACE INTO courses (id, code, name, category, description, icon, color, is_official, school, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          courseId,
          code,
          String(body?.name || '').trim(),
          String(body?.category || ''),
          String(body?.description || '').trim(),
          String(body?.icon || existing?.icon || 'book-open'),
          String(body?.color || existing?.color || '#4f46e5'),
          existing ? Number(existing.is_official ?? 0) : 0,
          String(body?.school || '').trim() || 'Trường khác',
          existing?.created_by ?? userId,
          existing?.created_at ?? nowIso,
        )
        .run();

      const saved = await env.DB.prepare('SELECT * FROM courses WHERE id = ?').bind(courseId).first();
      ctx.waitUntil(
        Promise.all([
          syncR2AfterMutation(env, 'courses', courseId),
          purgeEdgeCacheForTable('courses'),
        ]).catch(() => {}),
      );
      return jsonResponse({ ok: true, course: parseRowFields(saved) });
    }

    if (method === 'DELETE') {
      const targetId = (url.searchParams.get('id') || body?.id || '').trim();
      if (!targetId) return jsonResponse({ error: 'Missing course id' }, 400);
      const existing = await env.DB.prepare('SELECT created_by FROM courses WHERE id = ?').bind(targetId).first();
      if (!existing) return jsonResponse({ ok: true });
      if (existing.created_by !== userId && !isAdm) return jsonResponse({ error: 'Forbidden' }, 403);

      await env.DB.batch([
        env.DB.prepare('UPDATE quizzes SET course_id = NULL WHERE course_id = ? AND author_id = ?').bind(targetId, userId),
        env.DB.prepare('UPDATE study_notes SET course_id = NULL WHERE course_id = ? AND author_id = ?').bind(targetId, userId),
        env.DB.prepare('DELETE FROM courses WHERE id = ?').bind(targetId),
      ]);
      ctx.waitUntil(
        Promise.all([
          syncR2AfterMutation(env, 'courses', targetId),
          purgeEdgeCacheForTable('courses'),
        ]).catch(() => {}),
      );
      return jsonResponse({ ok: true, deleted: targetId });
    }
  }

  // --- QUIZ COLLECTIONS ---
  if (entity === 'collection') {
    if (method === 'GET' && action === 'list_mine') {
      const { results: cols } = await env.DB.prepare(
        `SELECT * FROM quiz_collections WHERE author_id = ? ORDER BY is_official DESC, updated_at DESC`,
      )
        .bind(userId)
        .all();
      const colIds = (cols ?? []).map((c) => c.id);
      let itemsByCol = new Map();
      if (colIds.length > 0) {
        const placeholders = colIds.map(() => '?').join(',');
        const { results: itRows } = await env.DB.prepare(
          `SELECT ci.collection_id, ci.quiz_id, ci.sort_order, ci.added_at,
                  q.title AS q_title, q.description AS q_desc, q.course_id AS q_course_id, q.author_id AS q_author_id,
                  q.visibility AS q_visibility, q.share_code AS q_share_code, q.time_limit_minutes AS q_time_limit,
                  q.difficulty AS q_difficulty, q.language AS q_language, q.purpose AS q_purpose,
                  q.is_official AS q_is_official, q.is_archived AS q_is_archived,
                  q.question_count AS q_question_count, q.attempt_count AS q_attempt_count,
                  q.rating_avg AS q_rating_avg, q.rating_count AS q_rating_count,
                  q.created_at AS q_created_at, q.updated_at AS q_updated_at,
                  c.id AS c_id, c.code AS c_code, c.name AS c_name, c.category AS c_category, c.icon AS c_icon, c.color AS c_color
           FROM quiz_collection_items ci
           INNER JOIN quizzes q ON q.id = ci.quiz_id
           LEFT JOIN courses c ON c.id = q.course_id
           WHERE ci.collection_id IN (${placeholders})
           ORDER BY ci.sort_order ASC, ci.added_at ASC`,
        )
          .bind(...colIds)
          .all();
        for (const it of itRows ?? []) {
          const list = itemsByCol.get(it.collection_id) ?? [];
          list.push({
            collection_id: it.collection_id,
            quiz_id: it.quiz_id,
            sort_order: Number(it.sort_order ?? 0),
            added_at: it.added_at,
            quiz: {
              id: it.quiz_id,
              title: it.q_title,
              description: it.q_desc || '',
              course_id: it.q_course_id,
              author_id: it.q_author_id,
              visibility: it.q_visibility,
              share_code: it.q_share_code || '',
              time_limit_minutes: Number(it.q_time_limit ?? 15),
              difficulty: it.q_difficulty || 'medium',
              language: it.q_language || 'vi',
              purpose: it.q_purpose || 'exam',
              is_official: Boolean(it.q_is_official),
              is_archived: Boolean(it.q_is_archived),
              question_count: Number(it.q_question_count ?? 0),
              attempt_count: Number(it.q_attempt_count ?? 0),
              rating_avg: Number(it.q_rating_avg ?? 0),
              rating_count: Number(it.q_rating_count ?? 0),
              created_at: it.q_created_at,
              updated_at: it.q_updated_at,
              course: it.c_id
                ? { id: it.c_id, code: it.c_code, name: it.c_name, category: it.c_category, icon: it.c_icon, color: it.c_color }
                : null,
            },
          });
          itemsByCol.set(it.collection_id, list);
        }
      }
      const collections = (cols ?? []).map((raw) => {
        const parsed = parseRowFields(raw);
        return {
          ...parsed,
          price_vnd: Math.max(0, Number(parsed.price_vnd ?? 0)),
          preview_quiz_count: Math.max(0, Number(parsed.preview_quiz_count ?? 1)),
          items: itemsByCol.get(parsed.id) ?? [],
        };
      });
      return jsonResponse({ collections });
    }

    if (method === 'POST' || method === 'PATCH') {
      const isEdit = Boolean(body?.id);
      const colId = isEdit ? String(body.id).trim() : crypto.randomUUID();
      const existing = isEdit
        ? await env.DB.prepare('SELECT * FROM quiz_collections WHERE id = ?').bind(colId).first()
        : null;
      if (isEdit && !existing) return jsonResponse({ error: 'Collection not found' }, 404);
      if (existing && existing.author_id !== userId && !isAdm) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }

      const isOfficial = isAdm ? Boolean(body?.is_official) : false;
      const priceVnd = isAdm ? Math.max(0, Math.round(Number(body?.price_vnd ?? 0))) : 0;
      const previewCount = isAdm ? Math.max(0, Math.round(Number(body?.preview_quiz_count ?? 1))) : 1;
      const nowIso = new Date().toISOString();

      await env.DB.prepare(
        `INSERT OR REPLACE INTO quiz_collections (
           id, title, description, course_id, author_id, visibility, is_official,
           price_vnd, preview_quiz_count, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          colId,
          String(body?.title || '').trim(),
          String(body?.description || '').trim(),
          body?.course_id || null,
          existing?.author_id ?? userId,
          body?.visibility === 'private' ? 'private' : 'public',
          isOfficial ? 1 : 0,
          priceVnd,
          previewCount,
          existing?.created_at ?? nowIso,
          nowIso,
        )
        .run();

      const quizIds = Array.isArray(body?.quizIds)
        ? Array.from(new Set(body.quizIds.filter((x) => typeof x === 'string' && x.trim())))
        : [];
      const itemStmts = [env.DB.prepare('DELETE FROM quiz_collection_items WHERE collection_id = ?').bind(colId)];
      for (let i = 0; i < quizIds.length; i++) {
        itemStmts.push(
          env.DB.prepare(
            'INSERT OR REPLACE INTO quiz_collection_items (collection_id, quiz_id, sort_order, added_at) VALUES (?, ?, ?, ?)',
          ).bind(colId, quizIds[i], i, nowIso),
        );
      }
      for (let i = 0; i < itemStmts.length; i += 40) {
        await env.DB.batch(itemStmts.slice(i, i + 40));
      }

      if (priceVnd > 0 && env.R2_CDN) {
        for (let idx = previewCount; idx < quizIds.length; idx++) {
          await env.R2_CDN.delete(`quizzes/${quizIds[idx]}.json`).catch(() => {});
        }
      }

      await Promise.all([
        rebuildR2CollectionsCatalog(env),
        purgeEdgeCacheForTable('quiz_collections'),
      ]).catch(() => {});

      return jsonResponse({ ok: true, id: colId });
    }

    if (method === 'DELETE') {
      const colId = (url.searchParams.get('id') || body?.id || '').trim();
      if (!colId) return jsonResponse({ error: 'Missing collection id' }, 400);
      const existing = await env.DB.prepare('SELECT author_id FROM quiz_collections WHERE id = ?').bind(colId).first();
      if (!existing) return jsonResponse({ ok: true });
      if (existing.author_id !== userId && !isAdm) return jsonResponse({ error: 'Forbidden' }, 403);

      await env.DB.batch([
        env.DB.prepare('DELETE FROM quiz_collection_items WHERE collection_id = ?').bind(colId),
        env.DB.prepare('DELETE FROM quiz_collections WHERE id = ?').bind(colId),
      ]);
      await Promise.all([
        rebuildR2CollectionsCatalog(env),
        purgeEdgeCacheForTable('quiz_collections'),
      ]).catch(() => {});
      return jsonResponse({ ok: true, deleted: colId });
    }
  }

  // --- QUIZ RATINGS ---
  if (entity === 'quiz_rating') {
    if (method === 'POST' || method === 'PUT') {
      const quizId = typeof body?.quiz_id === 'string' ? body.quiz_id.trim() : '';
      const rating = Math.min(5, Math.max(1, Math.round(Number(body?.rating ?? 5))));
      const comment = typeof body?.comment === 'string' ? body.comment.trim() : '';
      if (!quizId) return jsonResponse({ error: 'Missing quiz_id' }, 400);

      const existing = await env.DB.prepare(
        'SELECT created_at FROM quiz_ratings WHERE quiz_id = ? AND user_id = ?',
      )
        .bind(quizId, userId)
        .first();
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT OR REPLACE INTO quiz_ratings (quiz_id, user_id, rating, comment, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
        .bind(quizId, userId, rating, comment, existing?.created_at ?? nowIso, nowIso)
        .run();

      const stats = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt, AVG(rating) AS avg_r FROM quiz_ratings WHERE quiz_id = ?',
      )
        .bind(quizId)
        .first();
      const count = Number(stats?.cnt ?? 0);
      const avg = count > 0 ? Math.round(Number(stats?.avg_r ?? 0) * 10) / 10 : 0;
      await env.DB.prepare('UPDATE quizzes SET rating_avg = ?, rating_count = ? WHERE id = ?')
        .bind(avg, count, quizId)
        .run();

      const quizRow = await env.DB.prepare('SELECT author_id, title FROM quizzes WHERE id = ?').bind(quizId).first();
      if (quizRow?.author_id && quizRow.author_id !== userId) {
        await insertD1Notification(env, {
          targetUserId: quizRow.author_id,
          actorId: userId,
          type: 'quiz_rated',
          quizId,
          metadata: {
            quiz_title: quizRow.title || '',
            rating,
            comment: comment.slice(0, 200),
            is_update: Boolean(existing),
          },
        });
      }

      const [savedRow, profRow] = await Promise.all([
        env.DB.prepare('SELECT * FROM quiz_ratings WHERE quiz_id = ? AND user_id = ?').bind(quizId, userId).first(),
        env.DB.prepare('SELECT id, full_name, student_class, avatar_url, last_seen_at, show_active_status FROM profiles WHERE id = ?').bind(userId).first(),
      ]);

      ctx.waitUntil(
        Promise.all([
          syncSingleQuizR2(env, quizId),
          rebuildR2QuizzesCatalog(env),
          purgeEdgeCacheForTable('quiz_ratings'),
        ]).catch(() => {}),
      );

      return jsonResponse({
        ok: true,
        rating: savedRow
          ? {
              ...savedRow,
              profile: profRow ? parseUserRowFields(profRow) : null,
            }
          : null,
      });
    }

    if (method === 'DELETE') {
      const quizId = (url.searchParams.get('quiz_id') || body?.quiz_id || '').trim();
      if (!quizId) return jsonResponse({ error: 'Missing quiz_id' }, 400);
      await env.DB.prepare('DELETE FROM quiz_ratings WHERE quiz_id = ? AND user_id = ?')
        .bind(quizId, userId)
        .run();
      const stats = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt, AVG(rating) AS avg_r FROM quiz_ratings WHERE quiz_id = ?',
      )
        .bind(quizId)
        .first();
      const count = Number(stats?.cnt ?? 0);
      const avg = count > 0 ? Math.round(Number(stats?.avg_r ?? 0) * 10) / 10 : 0;
      await env.DB.prepare('UPDATE quizzes SET rating_avg = ?, rating_count = ? WHERE id = ?')
        .bind(avg, count, quizId)
        .run();
      ctx.waitUntil(
        Promise.all([
          syncSingleQuizR2(env, quizId),
          rebuildR2QuizzesCatalog(env),
          purgeEdgeCacheForTable('quiz_ratings'),
        ]).catch(() => {}),
      );
      return jsonResponse({ ok: true });
    }
  }

  // --- APP REVIEWS ---
  if (entity === 'app_review') {
    if (method === 'POST' || method === 'PUT') {
      const rating = Math.min(5, Math.max(1, Math.round(Number(body?.rating ?? 5))));
      const tags = Array.isArray(body?.tags) ? body.tags : [];
      const comment = typeof body?.comment === 'string' ? body.comment.trim().slice(0, 800) : '';
      const existing = await env.DB.prepare('SELECT id, created_at FROM app_reviews WHERE user_id = ?')
        .bind(userId)
        .first();
      const reviewId = existing?.id || crypto.randomUUID();
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT OR REPLACE INTO app_reviews (id, user_id, rating, tags, comment, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(reviewId, userId, rating, JSON.stringify(tags), comment, existing?.created_at ?? nowIso, nowIso)
        .run();

      const adminIds = await resolveAdminUserIdsForD1(env);
      await Promise.all(
        adminIds
          .filter((aid) => aid !== userId)
          .map((aid) =>
            insertD1Notification(env, {
              targetUserId: aid,
              actorId: userId,
              type: 'app_review',
              metadata: { rating, comment: comment.slice(0, 200), is_update: Boolean(existing) },
            }),
          ),
      );

      ctx.waitUntil(purgeEdgeCacheForTable('app_reviews').catch(() => {}));
      return jsonResponse({ ok: true, id: reviewId });
    }
  }

  // --- DONATIONS ---
  if (entity === 'donation') {
    if (method === 'POST') {
      const isManualAdmin = action === 'manual_create' && isAdm;
      const id = typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID();
      const targetUid = isManualAdmin
        ? (typeof body?.user_id === 'string' && body.user_id.trim() ? body.user_id.trim() : null)
        : userId;
      const nowIso = new Date().toISOString();
      const status = isManualAdmin ? 'paid' : 'pending';
      const amountVal = Math.max(0, Math.round(Number(body?.amount ?? 0)));
      const donorNameVal = String(body?.donor_name || 'Bạn ẩn danh');
      const pkgVal = String(body?.package_code || 'mi_tre_em');
      const transferVal = String(body?.transfer_code || '');
      const sourceVal = isManualAdmin ? 'manual' : 'sepay';
      await env.DB.prepare(
        `INSERT INTO donations (
           id, user_id, donor_name, is_anonymous, amount, package_code,
           transfer_code, sepay_tx_id, status, source, note, created_at, paid_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          targetUid,
          donorNameVal,
          body?.is_anonymous ? 1 : 0,
          amountVal,
          pkgVal,
          transferVal,
          status,
          sourceVal,
          String(body?.note || ''),
          nowIso,
          isManualAdmin ? nowIso : null,
        )
        .run();
      ctx.waitUntil(purgeEdgeCacheForTable('donations').catch(() => {}));
      pushRealtimeEvent(
        env,
        { userIds: targetUid ? [targetUid] : [], broadcastDonations: true },
        {
          type: 'donation_update',
          event: 'INSERT',
          donation: {
            id,
            user_id: targetUid,
            donor_name: donorNameVal,
            is_anonymous: Boolean(body?.is_anonymous),
            amount: amountVal,
            package_code: pkgVal,
            transfer_code: transferVal,
            status,
            source: sourceVal,
            created_at: nowIso,
            paid_at: isManualAdmin ? nowIso : null,
          },
        },
        ctx,
      );
      return jsonResponse({ ok: true, id }, 201);
    }

    if (method === 'PATCH') {
      if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);
      const id = typeof body?.id === 'string' ? body.id.trim() : '';
      if (!id) return jsonResponse({ error: 'Missing donation id' }, 400);
      await env.DB.prepare(
        "UPDATE donations SET status = 'paid', source = 'manual', paid_at = ? WHERE id = ?",
      )
        .bind(new Date().toISOString(), id)
        .run();
      ctx.waitUntil(purgeEdgeCacheForTable('donations').catch(() => {}));
      const updated = await env.DB.prepare(
        'SELECT id, user_id, donor_name, is_anonymous, amount, package_code, transfer_code, status, source, created_at, paid_at FROM donations WHERE id = ?',
      )
        .bind(id)
        .first();
      if (updated) {
        pushRealtimeEvent(
          env,
          { userIds: updated.user_id ? [updated.user_id] : [], broadcastDonations: true },
          {
            type: 'donation_update',
            event: 'UPDATE',
            donation: {
              ...updated,
              is_anonymous: Boolean(updated.is_anonymous),
            },
          },
          ctx,
        );
      }
      return jsonResponse({ ok: true });
    }

    if (method === 'DELETE') {
      if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);
      const id = (url.searchParams.get('id') || body?.id || '').trim();
      if (!id) return jsonResponse({ error: 'Missing donation id' }, 400);
      await env.DB.prepare('DELETE FROM donations WHERE id = ?').bind(id).run();
      ctx.waitUntil(purgeEdgeCacheForTable('donations').catch(() => {}));
      pushRealtimeEvent(
        env,
        { broadcastDonations: true },
        {
          type: 'donation_update',
          event: 'DELETE',
          donation: { id },
        },
        ctx,
      );
      return jsonResponse({ ok: true });
    }
  }

  // --- ADMIN EDIT NOTIFICATION ---
  if (entity === 'admin_notification' && method === 'POST') {
    if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);
    await insertD1Notification(env, {
      targetUserId: body?.user_id,
      actorId: userId,
      type: 'admin_edited',
      quizId: body?.quiz_id || null,
      metadata: body?.metadata || {},
    });
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: 'Unsupported content operation' }, 400);
}

// ============================================================================
// 5b. R2 MEDIA STORAGE (/api/cf/media/* + signed /media/view)
// ============================================================================

const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MEDIA_BUCKETS = new Set(['question-images', 'omr-scans']);
const ALLOWED_MEDIA_MIME = new Map([
  ['image/webp', { contentType: 'image/webp', ext: 'webp' }],
  ['image/png', { contentType: 'image/png', ext: 'png' }],
  ['image/jpeg', { contentType: 'image/jpeg', ext: 'jpg' }],
  ['image/jpg', { contentType: 'image/jpeg', ext: 'jpg' }],
]);
const ALLOWED_MEDIA_EXT = new Map([
  ['webp', { contentType: 'image/webp', ext: 'webp' }],
  ['png', { contentType: 'image/png', ext: 'png' }],
  ['jpg', { contentType: 'image/jpeg', ext: 'jpg' }],
  ['jpeg', { contentType: 'image/jpeg', ext: 'jpg' }],
]);

function getMediaSigningSecret(env) {
  return String(
    env.MEDIA_SIGNING_SECRET ||
      env.SUPABASE_JWT_SECRET ||
      env.ADMIN_SYNC_SECRET ||
      env.SYNC_SECRET ||
      env.SUPABASE_SERVICE_ROLE_KEY ||
      '',
  ).trim();
}

async function importMediaHmacKey(secret, usage) {
  return await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  );
}

async function signMediaViewParams(env, key, expSec) {
  const secret = getMediaSigningSecret(env);
  if (!secret) throw new Error('Missing server signing secret for R2 media view');
  const cryptoKey = await importMediaHmacKey(secret, 'sign');
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(`${key}|${expSec}`),
  );
  return Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyMediaViewSignature(env, key, expStr, sigHex) {
  const secret = getMediaSigningSecret(env);
  if (!secret || !key || !expStr || !sigHex) return false;
  const expNum = Number(expStr);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  if (!/^[0-9a-f]{64}$/i.test(sigHex)) return false;
  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    sigBytes[i] = parseInt(sigHex.slice(i * 2, i * 2 + 2), 16);
  }
  const cryptoKey = await importMediaHmacKey(secret, 'verify');
  return await crypto.subtle.verify(
    'HMAC',
    cryptoKey,
    sigBytes,
    new TextEncoder().encode(`${key}|${Math.trunc(expNum)}`),
  );
}

function normalizeIncomingMediaKey(rawInput) {
  let s = String(rawInput || '').trim();
  if (!s) return '';
  if (s.startsWith('https://') || s.startsWith('http://')) {
    try {
      s = new URL(s).pathname;
    } catch {
      return '';
    }
  }
  s = s.replace(/^r2:/i, '').replace(/^\/+/, '');
  try {
    s = decodeURIComponent(s);
  } catch {
    // keep raw if malformed escape
  }
  return s;
}

function resolveMediaFormat(rawMime, rawExtOrFilename) {
  const cleanMime = String(rawMime || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_MEDIA_MIME.has(cleanMime)) {
    return ALLOWED_MEDIA_MIME.get(cleanMime);
  }
  const candidate = String(rawExtOrFilename || '').trim().toLowerCase();
  const dotIdx = candidate.lastIndexOf('.');
  const ext = (dotIdx !== -1 ? candidate.slice(dotIdx + 1) : candidate).replace(/[^a-z0-9]/g, '');
  if (ALLOWED_MEDIA_EXT.has(ext)) {
    return ALLOWED_MEDIA_EXT.get(ext);
  }
  return null;
}

async function handleCfMedia(request, env, url, subPath, userId, authUser, method) {
  if (!env.R2_CDN) {
    return jsonResponse({ error: 'R2_CDN binding missing' }, 500);
  }
  const isAdm = isAdminUser(authUser);

  if (subPath === '/media/upload' && (method === 'POST' || method === 'PUT')) {
    const rl = await checkKvRateLimit(env, {
      scope: 'media_upload',
      key: userId,
      limit: 25,
      windowSeconds: 300,
      message: 'Bạn tải ảnh lên quá nhiều lần trong thời gian ngắn. Vui lòng đợi vài phút.',
    });
    if (!rl.allowed) return rateLimitResponse(rl);

    const contentTypeHeader = (request.headers.get('content-type') || '').toLowerCase();
    let bucket = (url.searchParams.get('bucket') || '').trim();
    let attemptId = (url.searchParams.get('attempt_id') || url.searchParams.get('attemptId') || '').trim();
    let extHint = (url.searchParams.get('ext') || url.searchParams.get('filename') || '').trim();
    let mimeHint = '';
    let bytes = null;

    if (contentTypeHeader.includes('multipart/form-data')) {
      let formData;
      try {
        formData = await request.formData();
      } catch {
        return jsonResponse({ error: 'Invalid multipart/form-data payload' }, 400);
      }
      const file = formData.get('file');
      if (!file || typeof file.arrayBuffer !== 'function') {
        return jsonResponse({ error: 'Missing file field in FormData' }, 400);
      }
      if (!bucket) bucket = String(formData.get('bucket') || '').trim();
      if (!attemptId) {
        attemptId = String(formData.get('attempt_id') || formData.get('attemptId') || '').trim();
      }
      if (!extHint) {
        extHint = String(formData.get('ext') || formData.get('filename') || file.name || '').trim();
      }
      mimeHint = file.type || '';
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      mimeHint = contentTypeHeader;
      bytes = new Uint8Array(await request.arrayBuffer());
    }

    if (!ALLOWED_MEDIA_BUCKETS.has(bucket)) {
      return jsonResponse({ error: 'Invalid bucket (must be question-images or omr-scans)' }, 400);
    }

    const fmt = resolveMediaFormat(mimeHint, extHint);
    if (!fmt) {
      return jsonResponse({ error: 'Unsupported image format (only webp, png, jpeg allowed)' }, 400);
    }

    if (!bytes || bytes.byteLength === 0) {
      return jsonResponse({ error: 'Empty image payload' }, 400);
    }
    if (bytes.byteLength > MEDIA_MAX_BYTES) {
      return jsonResponse({ error: 'Image too large (max 5MB after compression)' }, 413);
    }

    const safeAttemptId = attemptId.replace(/[^a-zA-Z0-9_-]/g, '');
    const key =
      bucket === 'question-images'
        ? `media/question-images/${userId}/${Date.now()}-${randomHex32().slice(0, 8)}.${fmt.ext}`
        : `media/omr-scans/${userId}/${safeAttemptId || Date.now()}.${fmt.ext}`;

    await env.R2_CDN.put(key, bytes, {
      httpMetadata: {
        contentType: fmt.contentType,
        cacheControl:
          bucket === 'question-images'
            ? 'public, max-age=31536000, immutable'
            : 'private, max-age=3600',
      },
    });

    if (bucket === 'question-images') {
      return jsonResponse({
        ok: true,
        key,
        publicUrl: `https://cdn.iamjulies.id.vn/${key}`,
      });
    }

    return jsonResponse({
      ok: true,
      key,
      storagePath: `r2:${key}`,
    });
  }

  if (subPath === '/media/view' && (method === 'GET' || method === 'HEAD')) {
    const key = normalizeIncomingMediaKey(url.searchParams.get('key'));
    if (!key) return jsonResponse({ error: 'Missing key' }, 400);

    const canAccess =
      isAdm ||
      key.startsWith(`media/omr-scans/${userId}/`) ||
      key.startsWith(`media/question-images/${userId}/`);
    if (!canAccess) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    if (url.searchParams.get('sign') === '1') {
      const head = await env.R2_CDN.head(key);
      if (!head) return jsonResponse({ error: 'Object not found' }, 404);
      const expSec = Math.floor(Date.now() / 1000) + 300;
      const sig = await signMediaViewParams(env, key, expSec);
      const signedUrl =
        `${url.origin}/media/view?key=${encodeURIComponent(key)}` +
        `&exp=${expSec}&sig=${sig}`;
      return jsonResponse({ ok: true, key, signedUrl, expiresIn: 300 });
    }

    const obj = await env.R2_CDN.get(key);
    if (!obj) return jsonResponse({ error: 'Object not found' }, 404);
    return new Response(method === 'HEAD' ? null : obj.body, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'private, max-age=300',
      },
    });
  }

  if ((subPath === '/media' || subPath === '/media/delete') && method === 'DELETE') {
    const body = await readJsonBodySafe(request);
    const rawKeys = [];
    const qKey = url.searchParams.get('key');
    if (qKey) rawKeys.push(qKey);
    if (typeof body?.key === 'string') rawKeys.push(body.key);
    if (Array.isArray(body?.keys)) rawKeys.push(...body.keys);

    const normalizedKeys = Array.from(
      new Set(rawKeys.map((k) => normalizeIncomingMediaKey(k)).filter(Boolean)),
    );
    if (normalizedKeys.length === 0) {
      return jsonResponse({ ok: true, deleted: 0 });
    }

    const authorizedKeys = normalizedKeys.filter((k) => {
      if (isAdm) return k.startsWith('media/');
      return (
        k.startsWith(`media/question-images/${userId}/`) ||
        k.startsWith(`media/omr-scans/${userId}/`)
      );
    });
    if (authorizedKeys.length === 0) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    await env.R2_CDN.delete(authorizedKeys);
    return jsonResponse({ ok: true, deleted: authorizedKeys.length });
  }

  return jsonResponse({ error: 'Method not allowed or unknown media route' }, 405);
}

async function handlePublicMediaSignedView(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (!env.R2_CDN) {
    return jsonResponse({ error: 'R2_CDN binding missing' }, 500);
  }
  const key = normalizeIncomingMediaKey(url.searchParams.get('key'));
  const expStr = (url.searchParams.get('exp') || '').trim();
  const sigHex = (url.searchParams.get('sig') || '').trim();

  const valid = await verifyMediaViewSignature(env, key, expStr, sigHex);
  if (!valid) {
    return jsonResponse({ error: 'Invalid or expired media signature' }, 403);
  }

  const obj = await env.R2_CDN.get(key);
  if (!obj) {
    return jsonResponse({ error: 'Object not found' }, 404);
  }
  return new Response(request.method === 'HEAD' ? null : obj.body, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': obj.httpMetadata?.contentType || 'image/webp',
      'Cache-Control': 'private, max-age=60',
    },
  });
}

// ============================================================================
// 5c. AI GENERATE QUIZ WORKER ENDPOINT (/api/cf/ai/generate-quiz)
// ============================================================================

const AI_GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-2.5-flash'];
const AI_PER_MODEL_TIMEOUT_MS = 50_000;
const AI_TOTAL_WALL_BUDGET_MS = 110_000;
const AI_MAX_POOL_KEYS_PER_REQUEST = 4;
const AI_TIMEOUT_FRIENDLY_ERROR =
  'AI xử lý tài liệu quá lâu. Hãy thử giảm số câu mỗi lần tạo (10–15 câu), chia nhỏ tài liệu, hoặc nhập Gemini API Key cá nhân trong Cài đặt để chạy trực tiếp.';

const AI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          question_type: {
            type: 'STRING',
            enum: ['mcq', 'true_false', 'short_answer', 'multi_select', 'dropdown_match'],
          },
          passage: { type: 'STRING' },
          content: { type: 'STRING' },
          options: { type: 'ARRAY', items: { type: 'STRING' } },
          explanation: { type: 'STRING' },
          correct_index: { type: 'INTEGER' },
          correct_indices: { type: 'ARRAY', items: { type: 'INTEGER' } },
          tf_answers: { type: 'ARRAY', items: { type: 'BOOLEAN' } },
          short_answers: { type: 'ARRAY', items: { type: 'STRING' } },
          match_items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                label: { type: 'STRING' },
                choices: { type: 'ARRAY', items: { type: 'STRING' } },
                answer: { type: 'STRING' },
              },
            },
          },
          difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] },
          needs_image: { type: 'BOOLEAN' },
          image_hint: { type: 'STRING' },
        },
        required: ['question_type', 'content', 'explanation', 'difficulty'],
      },
    },
  },
  required: ['questions'],
};

const AI_STUDY_NOTE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    summary: { type: 'STRING' },
    content: { type: 'STRING' },
  },
  required: ['title', 'summary', 'content'],
};

const AI_DIFFICULTY_SPECS = {
  mixed: {
    promptLabel: 'Ma trận thi chuẩn (30% Dễ • 50% Trung bình • 20% Khó)',
    ratios: { easy: 0.3, medium: 0.5, hard: 0.2 },
  },
  easy: {
    promptLabel: 'Nền tảng / Cơ bản (70% Dễ • 30% Trung bình • 0% Khó)',
    ratios: { easy: 0.7, medium: 0.3, hard: 0 },
  },
  medium: {
    promptLabel: 'Chuẩn kiểm tra (20% Dễ • 60% Trung bình • 20% Khó)',
    ratios: { easy: 0.2, medium: 0.6, hard: 0.2 },
  },
  hard: {
    promptLabel: 'Nâng cao / Phân loại (10% Dễ • 40% Trung bình • 50% Khó)',
    ratios: { easy: 0.1, medium: 0.4, hard: 0.5 },
  },
};

function aiBuildStudyNoteLanguageSection(language, profile, bs) {
  if (language !== 'en') return [];
  if (profile === 'english') {
    return [
      'NGÔN NGỮ BÀI VIẾT — TIẾNG ANH HỌC THUẬT (BẮT BUỘC):',
      '- Toàn bộ "title", "summary" và "content" viết bằng Tiếng Anh học thuật rõ ràng, chuẩn xác (phù hợp sinh viên hệ K / lớp giảng dạy bằng Tiếng Anh).',
    ];
  }
  return [
    'NGÔN NGỮ BÀI VIẾT — TIẾNG ANH HỌC THUẬT (ENGLISH-MEDIUM INSTRUCTION, BẮT BUỘC):',
    '- Viết TOÀN BỘ "title", "summary" và "content" (lý thuyết, định nghĩa, định lý, bảng so sánh, quy trình, công thức và mục cuối `## Key Exam Focus & Common Pitfalls`) bằng Tiếng Anh học thuật chuẩn chuyên ngành (phù hợp sinh viên hệ K tại HNUE).',
    `- Dùng đúng thuật ngữ chuyên môn tiếng Anh (VD: danh pháp IUPAC quốc tế cho Hóa học, thuật ngữ Toán/Thống kê/Triết học/Tâm lí học chuẩn giáo trình tiếng Anh); giữ nguyên Markdown \`##\` và công thức LaTeX/KaTeX ($${bs}ce{...}$, $...$, $$...$$).`,
  ];
}

function aiBuildLanguagePromptSection(language, profile, bs) {
  if (language !== 'en') return [];
  if (profile === 'english') {
    return [
      'NGÔN NGỮ: 100% Tiếng Anh học thuật cho "passage", "content", "options" và "explanation" (không trộn tiếng Việt).',
    ];
  }
  return [
    'NGÔN NGỮ (ENGLISH-MEDIUM INSTRUCTION):',
    `- Viết TOÀN BỘ "passage", "content", "options", mệnh đề Đ/S và "explanation" bằng Tiếng Anh học thuật chuẩn chuyên ngành (danh pháp IUPAC cho Hóa học, thuật ngữ chuẩn giáo trình EN, KHÔNG dịch word-by-word; giữ nguyên LaTeX $${bs}ce{...}$, $...$).`,
  ];
}

function aiBuildPurposePromptSection(purpose, profile) {
  if (purpose === 'learn_new') {
    return [
      'CHẾ ĐỘ — HỌC BÀI MỚI:',
      '- Sắp xếp tuyến tính: Khái niệm nền → Bản chất/Cơ chế → Ví dụ → So sánh dễ nhầm; hỏi trực diện, hạn chế bẫy tiểu tiết.',
      '- "explanation" kiểu gia sư: giải thích rõ bản chất đáp án đúng, vì sao các ý kia sai và mẹo nhớ nhanh.',
    ];
  }
  const expDetail =
    profile === 'english'
      ? 'giải thích ngắn 1–2 câu chỉ thẳng căn cứ từ vựng/ngữ pháp hoặc dẫn chứng đoạn văn.'
      : 'câu lý thuyết gọn 1–2 câu; câu tính toán hoặc nhiều nhận định (4–6 ý) nêu ngắn gọn bước giải / đúng–sai từng ý trước khi chốt đáp án.';
  return [
    'CHẾ ĐỘ — KIỂM TRA (THI THỰC CHIẾN):',
    '- Có thể sinh theo khối ("easy" → "medium" → "hard") để giữ đúng quota; các câu BẮT BUỘC độc lập hoàn toàn.',
    '- Áp dụng đầy đủ bẫy thi cử; giới hạn câu phủ định ≤ 15–20% đề và viết HOA từ phủ định (KHÔNG đúng, CHƯA chính xác).',
    `- "explanation" (chấm thi): ${expDetail}`,
  ];
}

function aiResolveDifficultyDistribution(difficulty, questionCount, customRatiosRaw) {
  const total = Math.max(1, Math.round(questionCount));
  let ratios = AI_DIFFICULTY_SPECS.mixed.ratios;
  let promptLabel = AI_DIFFICULTY_SPECS.mixed.promptLabel;

  if (difficulty === 'custom' && customRatiosRaw && typeof customRatiosRaw === 'object') {
    const rawEasy = Math.max(0, Math.round(Number(customRatiosRaw.easy ?? 0)));
    const rawMedium = Math.max(0, Math.round(Number(customRatiosRaw.medium ?? 0)));
    const rawHard = Math.max(0, Math.round(Number(customRatiosRaw.hard ?? 0)));
    const sum = rawEasy + rawMedium + rawHard;
    if (sum > 0) {
      const easyPct = Math.round((rawEasy / sum) * 100);
      const hardPct = Math.min(100 - easyPct, Math.round((rawHard / sum) * 100));
      const mediumPct = Math.max(0, 100 - easyPct - hardPct);
      ratios = { easy: easyPct / 100, medium: mediumPct / 100, hard: hardPct / 100 };
      promptLabel = `Tùy chỉnh (${easyPct}% Dễ • ${mediumPct}% Trung bình • ${hardPct}% Khó)`;
    }
  } else {
    const spec = AI_DIFFICULTY_SPECS[difficulty] ?? AI_DIFFICULTY_SPECS.mixed;
    ratios = spec.ratios;
    promptLabel = spec.promptLabel;
  }

  const easyCount = ratios.easy === 0 ? 0 : Math.round(total * ratios.easy);
  let hardCount = ratios.hard === 0 ? 0 : Math.round(total * ratios.hard);
  if (easyCount + hardCount > total) {
    hardCount = Math.max(0, total - easyCount);
  }
  const mediumCount = Math.max(0, total - easyCount - hardCount);

  return { promptLabel, easyCount, mediumCount, hardCount };
}

function aiBuildDifficultyPromptLine(difficulty, questionCount, customRatiosRaw) {
  const total = Math.max(1, Math.round(questionCount));
  const { promptLabel, easyCount, mediumCount, hardCount } = aiResolveDifficultyDistribution(
    difficulty,
    total,
    customRatiosRaw,
  );
  return `Mức độ: ${promptLabel}. Phân bố bắt buộc (tổng ${total} câu): ${easyCount} câu "easy", ${mediumCount} câu "medium", ${hardCount} câu "hard" — hãy gán đúng trường "difficulty" ("easy" | "medium" | "hard") tương ứng cho từng câu theo đúng số lượng trên.`;
}

function aiBuildTopicDirectiveSection(topic, task) {
  const clean = topic.trim();
  if (!clean) return [];
  if (task === 'study_note') {
    return [
      `CHỈ THỊ TRỌNG TÂM CỦA TÁC GIẢ (ƯU TIÊN SỐ 1): "${clean}".`,
      '- 90%–99% dung lượng phải xoay quanh trực tiếp chủ đề/phạm vi trên và đúng định hướng lý thuyết vs. bài tập của tác giả.',
    ];
  }
  return [
    `CHỈ THỊ TRỌNG TÂM CỦA TÁC GIẢ (ƯU TIÊN SỐ 1 — GHI ĐÈ MẶC ĐỊNH): "${clean}".`,
    '- Phạm vi: ≥ 90–95% câu hỏi xoáy sâu đúng chương/mục/mảng kiến thức này. Thiên hướng: nếu chỉ định lý thuyết/bản chất → ~99% lý thuyết; nếu chỉ định bài tập/tính toán → ~99% bài tập vận dụng. Giữ đúng sắc thái yêu cầu xuyên suốt đề.',
  ];
}

function aiBuildSourceVisualRules(profile, isMatrixCourse, isStatisticsCourse) {
  const items = [
    'Bảng dữ kiện / Output thống kê: chuyển sang Bảng Markdown trong "passage" hoặc "content".',
  ];
  if (profile === 'chemistry') {
    items.push(
      'Công thức cấu tạo Hóa học 2D: dùng block ```smiles (1 chuỗi SMILES chuẩn, VD: CC(=O)O); CẤM vẽ phân tử bằng SVG.',
    );
  }
  if (
    profile === 'politics_law' ||
    profile === 'pedagogy_psych' ||
    profile === 'general' ||
    (profile === 'math_it' && !isMatrixCourse && !isStatisticsCourse)
  ) {
    items.push(
      'Sơ đồ tư duy / Lưu đồ / Timeline: dùng block ```mermaid (bọc nhãn tiếng Việt/ngoặc trong "...", VD: A["Khái niệm"], escape \\" và \\n).',
    );
  }
  if (profile === 'chemistry' || profile === 'math_it' || profile === 'general') {
    items.push(
      'Biểu đồ số liệu / Đồ thị hàm số: dùng block ```chart chứa JSON chuẩn (type: "bar"|"line"|"pie" với labels/series hoặc "function" với xDomain/yDomain/functions; escape \\" và \\n).',
    );
  }
  if (profile === 'chemistry' || (profile === 'math_it' && !isStatisticsCourse) || profile === 'general') {
    items.push(
      'Hình phẳng / Mạch điện / Thí nghiệm: dùng block ```svg (viewBox="0 0 360 220", stroke/fill="currentColor", escape \\" và \\n, không <script>).',
    );
  }
  if (profile !== 'english') {
    items.push(
      'Hình quá phức tạp (ảnh giải phẫu, bản đồ, phổ phức tạp...): KHÔNG tự bịa SVG — đặt "needs_image": true và "image_hint": "Mô tả ngắn" trong câu hỏi.',
    );
  }
  return [
    '- XỬ LÝ TÀI LIỆU PDF/ẢNH & TRÍCH DẪN: Chỉ đặt "..." khi chắc chắn nguyên văn (diễn giải dùng "Theo quan điểm của..."); nếu dùng chung "passage", mỗi câu vẫn độc lập đáp án. CẤM hỏi dựa vào hình ngoài đề; khi cần giữ bảng/hình từ tài liệu:',
    ...items.map((item, idx) => `  ${idx + 1}) ${item}`),
  ];
}

const AI_ENGLISH_PART_LIMITS = {
  pet_part1: 20,
  pet_part3: 20,
  pet_part5: 20,
  vocab_grammar: 30,
  thpt_ad_cloze: 15,
  thpt_leaflet_cloze: 15,
  thpt_rearrange: 15,
  thpt_clause_cloze: 15,
  thpt_short_reading: 15,
  thpt_long_reading: 20,
};

function aiHasThptEnglishParts(parts) {
  if (!parts || typeof parts !== 'object') return false;
  return [
    'thpt_ad_cloze',
    'thpt_leaflet_cloze',
    'thpt_rearrange',
    'thpt_clause_cloze',
    'thpt_short_reading',
    'thpt_long_reading',
  ].some((k) => Number(parts[k]) > 0);
}

function aiSanitizeEnglishParts(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const cleaned = {};
  for (const key of Object.keys(AI_ENGLISH_PART_LIMITS)) {
    const val = Number(raw[key]);
    if (Number.isFinite(val) && val >= 1) {
      cleaned[key] = Math.min(AI_ENGLISH_PART_LIMITS[key], Math.max(1, Math.round(val)));
    }
  }
  return cleaned;
}

function aiGetEnglishPartsTotal(parts) {
  return Object.keys(AI_ENGLISH_PART_LIMITS).reduce((sum, key) => {
    const val = Number(parts[key]);
    return Number.isFinite(val) && val > 0 ? sum + Math.round(val) : sum;
  }, 0);
}

function aiBuildEnglishPartsSummary(parts) {
  const segments = [];
  if (parts.pet_part1) {
    segments.push(`${parts.pet_part1} câu PET Part 1 (Short Texts/Emails)`);
  }
  if (parts.pet_part3) {
    segments.push(
      `${parts.pet_part3} câu PET Part 3 (Reading Comprehension${
        parts.pet_part3 > 6 ? ' - 2 bài đọc' : ' - 1 bài đọc'
      })`,
    );
  }
  if (parts.pet_part5) {
    segments.push(
      `${parts.pet_part5} câu PET Part 5 (${
        parts.pet_part5 > 8
          ? `chia 2 đoạn Cloze, tổng ${parts.pet_part5} chỗ trống`
          : `1 đoạn Cloze ${parts.pet_part5} chỗ trống`
      })`,
    );
  }
  if (parts.vocab_grammar) {
    segments.push(`${parts.vocab_grammar} câu Vocabulary & Grammar in Context (Destination B1)`);
  }
  if (parts.thpt_ad_cloze) {
    segments.push(`${parts.thpt_ad_cloze} câu Đọc điền Quảng cáo/Thông báo`);
  }
  if (parts.thpt_leaflet_cloze) {
    segments.push(`${parts.thpt_leaflet_cloze} câu Đọc điền Tờ rơi/Hướng dẫn`);
  }
  if (parts.thpt_rearrange) {
    segments.push(`${parts.thpt_rearrange} câu Sắp xếp hội thoại/Thư/Đoạn văn`);
  }
  if (parts.thpt_clause_cloze) {
    segments.push(`${parts.thpt_clause_cloze} câu Đọc điền khuyết Mệnh đề/Cụm từ`);
  }
  if (parts.thpt_short_reading) {
    segments.push(`${parts.thpt_short_reading} câu Đọc hiểu ngắn`);
  }
  if (parts.thpt_long_reading) {
    segments.push(`${parts.thpt_long_reading} câu Đọc hiểu dài`);
  }
  return segments.join(' + ');
}

function aiGetEnglishPartsPromptLines(parts) {
  const activeCount = aiGetEnglishPartsTotal(parts);
  if (aiHasThptEnglishParts(parts)) {
    const thptUnselected = [];
    if (!parts.thpt_ad_cloze) thptUnselected.push('Đọc điền Quảng cáo/Thông báo');
    if (!parts.thpt_leaflet_cloze) thptUnselected.push('Đọc điền Tờ rơi/Hướng dẫn');
    if (!parts.thpt_rearrange) thptUnselected.push('Sắp xếp hội thoại/Thư/Đoạn văn');
    if (!parts.thpt_clause_cloze) thptUnselected.push('Đọc điền khuyết Mệnh đề/Cụm từ');
    if (!parts.thpt_short_reading) thptUnselected.push('Đọc hiểu ngắn');
    if (!parts.thpt_long_reading) thptUnselected.push('Đọc hiểu dài');

    const lines = [
      `- PHÂN BỔ ĐÚNG ${activeCount} CÂU THEO CẤU TRÚC ĐỀ MINH HỌA TIẾNG ANH THPT 2025–2026 (BỘ GD&ĐT):`,
    ];
    if (parts.thpt_ad_cloze) {
      lines.push(
        `  1) Đọc điền Quảng cáo / Thông báo (${parts.thpt_ad_cloze} câu): đoạn quảng cáo/thông báo 100–130 từ đánh số (1)..(${parts.thpt_ad_cloze}) gán GIỐNG HỆT NHAU vào "passage" cho cả ${parts.thpt_ad_cloze} câu; kiểm tra trật tự cụm danh từ, từ loại, rút gọn mệnh đề quan hệ, giới từ, collocations, động từ nguyên mẫu/danh động từ.`,
      );
    }
    if (parts.thpt_leaflet_cloze) {
      lines.push(
        `  2) Đọc điền Tờ rơi / Hướng dẫn (${parts.thpt_leaflet_cloze} câu): văn bản tờ rơi/hướng dẫn 110–140 từ đánh số chỗ trống gán GIỐNG HỆT NHAU vào "passage" cho cả ${parts.thpt_leaflet_cloze} câu; kiểm tra cụm động từ (phrasal verbs), liên từ/từ nối, lượng từ, từ vựng B1–B2 theo ngữ cảnh.`,
      );
    }
    if (parts.thpt_rearrange) {
      lines.push(
        `  3) Sắp xếp Hội thoại / Thư / Đoạn văn (${parts.thpt_rearrange} câu): mỗi câu đặt các lượt lời/câu đánh nhãn a, b, c (, d, e) xuống dòng gọn trong "content" ("passage": ""); 4 options là các trật tự sắp xếp (VD: "b - a - c", "c - a - b - d - e"). Phối hợp hội thoại ngắn (3 câu), hội thoại dài (5 câu), thư điện tử và đoạn văn học thuật/đời sống.`,
      );
    }
    if (parts.thpt_clause_cloze) {
      lines.push(
        `  4) Đọc điền khuyết Mệnh đề / Cụm từ (${parts.thpt_clause_cloze} câu): đoạn văn 180–220 từ đánh số chỗ trống dài (mệnh đề/cụm phân từ/câu bị động/quan hệ) gán GIỐNG HỆT NHAU vào "passage"; 4 options là các mệnh đề/cụm từ hoàn chỉnh tương đương độ dài & cấu trúc.`,
      );
    }
    if (parts.thpt_short_reading) {
      lines.push(
        `  5) Đọc hiểu ngắn (${parts.thpt_short_reading} câu): bài đọc ~230–280 từ gán GIỐNG HỆT NHAU vào "passage"; hỏi đa dạng NOT mentioned, CLOSEST/OPPOSITE meaning, pronoun reference ("it/they/which" refers to), paraphrase best sentence, TRUE, và "In which paragraph...".`,
      );
    }
    if (parts.thpt_long_reading) {
      lines.push(
        `  6) Đọc hiểu dài (${parts.thpt_long_reading} câu): bài đọc ~320–400 từ có gắn sẵn vị trí [I], [II], [III], [IV] nếu hỏi chèn câu, gán GIỐNG HỆT NHAU vào "passage"; hỏi sentence insertion, CLOSEST/OPPOSITE, TRUE / NOT TRUE, paraphrase, best summary của đoạn và suy luận (inferred from the passage).`,
      );
    }
    if (thptUnselected.length > 0) {
      lines.push(`- CẤM tạo dạng không chọn: ${thptUnselected.join(', ')}.`);
    }
    return lines;
  }

  const unselectedLabels = [];
  if (!parts.pet_part1) unselectedLabels.push('PET Part 1');
  if (!parts.pet_part3) unselectedLabels.push('PET Part 3');
  if (!parts.pet_part5) unselectedLabels.push('PET Part 5 Cloze');
  if (!parts.vocab_grammar) unselectedLabels.push('Vocab & Grammar đơn lẻ');

  const lines = [`- PHÂN BỔ ĐÚNG ${activeCount} CÂU THEO PHẦN:`];

  if (parts.pet_part1) {
    lines.push(
      `  1) PET Part 1 (${parts.pet_part1} câu): mỗi câu 1 văn bản ngắn 30–60 từ bọc blockquote \`> \` trong "passage"; "content" hỏi ý nghĩa/mục đích; 4 options paraphrase.`,
    );
  }
  if (parts.pet_part3) {
    lines.push(
      `  2) PET Part 3 (${parts.pet_part3} câu): bài đọc 220–320 từ (${parts.pet_part3 > 6 ? 'chia 2 bài đọc' : '1 bài đọc'}) gán GIỐNG HỆT NHAU vào "passage"; hỏi detail (paraphrased), writer's attitude/purpose, inference, main idea.`,
    );
  }
  if (parts.pet_part5) {
    lines.push(
      `  3) PET Part 5 Cloze (${parts.pet_part5} câu): đoạn văn 130–180 từ có chỗ trống (1), (2)... (${parts.pet_part5 > 8 ? 'chia 2 đoạn, mỗi đoạn 5–6 chỗ trống' : `1 đoạn ${parts.pet_part5} chỗ trống`}) gán GIỐNG HỆT NHAU vào "passage"; "content" chỉ rõ chỗ trống; 4 options cùng từ loại/ngữ pháp (collocations, phrasal verbs, prepositions, linking words).`,
    );
  }
  if (parts.vocab_grammar) {
    lines.push(
      `  4) Vocab & Grammar (${parts.vocab_grammar} câu, Destination B1): "passage": "", câu đơn có _____; bám collocations, phrasal verbs, word formation, thì, điều kiện, bị động, mệnh đề quan hệ; 4 options cùng từ loại, độ dài tương đương.`,
    );
  }
  if (unselectedLabels.length > 0) {
    lines.push(`- CẤM tạo dạng không chọn: ${unselectedLabels.join(', ')}.`);
  }

  return lines;
}

const AI_ENGLISH_PROFILE_REGEX =
  /ti[eế]ng\s*anh|\benglish\b|\bcambridge\b|\bpet\b|\bb1\b|\btoeic\b|\bielts\b/i;
const AI_PEDAGOGY_PROFILE_REGEX =
  /t[aâ]m\s*l[iíý]\s*h[oọ]c|gi[aá]o\s*d[uụ]c\s*h[oọ]c|giao\s*ti[eế]p\s*s[uư]\s*ph[aạ]m|l[yý]\s*lu[aậ]n\s*d[aạ]y\s*h[oọ]c|\bppdh\b|ph[uư][oơ]ng\s*ph[aá]p\s*d[aạ]y\s*h[oọ]c|d[aạ]y\s*h[oọ]c|đ[aá]nh\s*gi[aá]\s*(?:trong\s+)?gi[aá]o\s*d[uụ]c|ch[uư][oơ]ng\s*tr[iì]nh\s*nh[aà]\s*tr[uư][oờ]ng|\bnvsp\b|nghi[eệ]p\s*v[uụ]\s*s[uư]\s*ph[aạ]m|s[uư]\s*ph[aạ]m/i;
const AI_MATH_IT_PROFILE_REGEX =
  /\bto[aá]n\b|\bmath\s*\d*\b|th[oố]ng\s*k[eê]|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|vi\s*t[ií]ch\s*ph[aâ]n|đ[aạ]i\s*s[oố]|gi[aả]i\s*t[ií]ch|h[iì]nh\s*h[oọ]c|x[aá]c\s*su[aấ]t|v[aậ]t\s*l[iíý]|khoa\s*h[oọ]c\s*m[aá]y\s*t[ií]nh|tin\s*h[oọ]c|l[aậ]p\s*tr[iì]nh|c[aấ]u\s*tr[uú]c\s*d[uữ]\s*li[eệ]u|thu[aậ]t\s*to[aá]n|c[oơ]\s*s[oở]\s*d[uữ]\s*li[eệ]u|\b(?:math|calculus|algebra|geometry|statistics|physics|computer\s*science|programming)\b/i;
const AI_MATRIX_COURSE_REGEX =
  /\bmath\s*160\b|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|đ[aạ]i\s*s[oố]\s*tuy[eế]n\s*t[ií]nh|\blinear\s*algebra\b|\bmatrix\b|\bdeterminant\b/i;
const AI_EDUCATION_PSYCH_REGEX =
  /\bpsyc\s*101\b|\bpsy\s*202\b|t[aâ]m\s*l[iíý]\s*h[oọ]c\s*gi[aá]o\s*d[uụ]c/i;
const AI_TF_SUB_LABELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
const AI_STATISTICS_COURSE_REGEX =
  /\bmath\s*137\b|th[oố]ng\s*k[eê]|x[aá]c\s*su[aấ]t\s*th[oố]ng\s*k[eê]|\bstatistics\b/i;
const AI_POLITICS_LAW_PROFILE_REGEX =
  /tri[eế]t\s*h[oọ]c|kinh\s*t[eế]|x[aã]\s*h[oộ]i\s*h[oọ]c|v[aă]n\s*h[oọ]c|ng[uữ]\s*v[aă]n|s[uử]\s*h[oọ]c|l[iị]ch\s*s[uử]|đ[iị]a\s*l[iíý]|\bktct\b|\bcnxhkh\b|ch[uủ]\s*ngh[iĩ]a\s*x[aã]\s*h[oộ]i|t[uư]\s*t[uư][oở]ng\s*h[oồ]\s*ch[ií]\s*minh|\btthcm\b|ph[aá]p\s*lu[aậ]t|lu[aậ]t\s*h[oọ]c|\blu[aậ]t\b|qu[oố]c\s*ph[oò]ng|\bgdqp\b|an\s*ninh|qu[aâ]n\s*s[uự]|chi[eế]n\s*đ[aấ]u|ch[ií]nh\s*tr[iị]|c[oô]ng\s*d[aâ]n|gdkt\s*&\s*pl|gi[aá]o\s*d[uụ]c\s*kt\s*&\s*pl/i;
const AI_CHEM_COURSE_TOPIC_REGEX =
  /\bchem(?:istry)?\b|\bbio(?:logy)?\b|sinh\s*h[oọ]c|sinh\s*th[aá]i|di\s*truy[eề]n|h[oó]a\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử]|ch[aấ]t|tr[iị])|ho[aá]\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử])|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|hidrocacbon|hydrocarbon|c[aâ]n\s*b[aằ]ng\s*ion|ph[aâ]n\s*t[ií]ch\s*th[eể]\s*t[ií]ch|ph[aâ]n\s*t[ií]ch\s*c[oô]ng\s*c[uụ]|th\s*ph[aâ]n\s*t[ií]ch|th\s*h[uữ]u\s*c[oơ]|pp\s*ph[oổ]|c[aấ]u\s*tr[uú]c\s*ho[aá]\s*h[oọ]c|c[aấ]u\s*tr[uú]c\s*h[oó]a\s*h[oọ]c|khtn|khoa\s*h[oọ]c\s*t[uự]\s*nhi[eê]n|đ[iị][eệ]n\s*ho[aá]|đ[iị][eệ]n\s*h[oó]a|nhi[eệ]t\s*đ[oộ]ng|đ[oộ]ng\s*h[oó]a|l[uư][oợ]ng\s*t[uử]|iupac/i;
const AI_CHEM_TEXT_REGEX =
  /\\ce\{|h[oó]a\s*h[oọ]c|ho[aá]\s*h[oọ]c|nguy[eê]n\s*t[oố]\s*h[oó]a|ph[aả]n\s*[uứ]ng\s*h[oó]a|li[eê]n\s*k[eế]t\s*h[oó]a|c[aâ]n\s*b[aằ]ng\s*h[oó]a|h[oó]a\s*tr[iị]|h[oó]a\s*ch[aấ]t|chu[aẩ]n\s*đ[oộ]|hiđrocacbon|hidrocacbon|axit\s+cacboxylic|acid\s+carboxylic|iupac|\bpka\b|\bpkb\b|\bmol\/l\b/i;

function aiIsEducationPsychCourseContext(params) {
  const code = params.courseCode?.trim() || '';
  if (/^PSYC\s*101$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return AI_EDUCATION_PSYCH_REGEX.test(combined);
}

function aiIsMatrixCourseContext(params) {
  const code = params.courseCode?.trim() || '';
  if (/^MATH\s*160$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return AI_MATRIX_COURSE_REGEX.test(combined);
}

function aiIsStatisticsCourseContext(params) {
  if (aiIsMatrixCourseContext(params)) return false;
  const code = params.courseCode?.trim() || '';
  if (/^MATH\s*137$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return AI_STATISTICS_COURSE_REGEX.test(combined);
}

function aiIsPhilosophyCourseContext(params) {
  const code = params.courseCode?.trim() || '';
  if (/^(?:PHIL|PHIS)\s*105$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return /tri[eế]t\s*h[oọ]c\s*m[aá]c|\bphil\s*105\b|\bphis\s*105\b/i.test(combined);
}

function aiDetectPromptProfile(courseName = '', topic = '', extra = {}) {
  const code = extra?.courseCode?.trim() || '';
  const upperCode = code.toUpperCase();
  const category = extra?.courseCategory?.trim() || '';
  const headerText = `${courseName} ${topic}`.trim();

  if (upperCode === 'THPT-ANH' || (code && /^ENGL/i.test(code)) || AI_ENGLISH_PROFILE_REGEX.test(headerText)) {
    return 'english';
  }
  if (upperCode === 'THPT-GDKTPL' || upperCode === 'THPT-VAN' || upperCode === 'THPT-SU' || upperCode === 'THPT-DIA') {
    return 'politics_law';
  }
  if (upperCode === 'THPT-TOAN' || upperCode === 'THPT-LY' || upperCode === 'THPT-TIN') {
    return 'math_it';
  }
  if (upperCode === 'THPT-HOA' || upperCode === 'THPT-SINH') {
    return 'chemistry';
  }
  if (upperCode === 'THPT-CN') {
    return 'general';
  }
  if ((code && /^PSYC/i.test(code)) || AI_PEDAGOGY_PROFILE_REGEX.test(headerText)) {
    return 'pedagogy_psych';
  }
  if ((code && /^(?:MATH|COMP|PHYS)/i.test(code)) || AI_MATH_IT_PROFILE_REGEX.test(headerText)) {
    return 'math_it';
  }
  if (
    (code && /^(?:PHIL|PHIS|POLI|DEFE|LAWS?)/i.test(code)) ||
    AI_POLITICS_LAW_PROFILE_REGEX.test(headerText)
  ) {
    return 'politics_law';
  }
  if (
    (code && /^(?:CHEM|BIO)/i.test(code)) ||
    AI_CHEM_COURSE_TOPIC_REGEX.test(headerText) ||
    (extra?.textContent && AI_CHEM_TEXT_REGEX.test(extra.textContent.slice(0, 6000)))
  ) {
    return 'chemistry';
  }

  if (category === 'Chuyên ngành Hóa học') return 'chemistry';
  if (category === 'Nghiệp vụ Sư phạm') return 'pedagogy_psych';
  if (category === 'Lý luận & Môn chung' || category === 'GD Quốc phòng' || category === 'THPT • Văn & KHXH') {
    return 'politics_law';
  }
  if (category === 'Toán - Tin & Ngoại ngữ') return 'math_it';

  return 'general';
}

function aiGetEnglishFocusLines(englishFocus = 'mixed_pet') {
  switch (englishFocus) {
    case 'pet_part1':
      return [
        '- 100% Cambridge B1 PET Part 1 (Short Texts / Notices / Emails): mỗi câu là 1 văn bản ngắn độc lập (30–60 từ) bọc blockquote `> ` trong "passage"; "content" hỏi thông điệp/mục đích; 4 options paraphrase, tránh lặp nguyên văn từ khóa.',
      ];
    case 'pet_part3':
      return [
        '- 100% Cambridge B1 PET Part 3 (Reading Comprehension): bài đọc 220–320 từ (>6 câu chia 2 bài, mỗi bài 4–5 câu), gán nguyên văn GIỐNG HỆT NHAU vào "passage" từng câu trong nhóm; hỏi detail (paraphrased), writer\'s attitude/purpose, inference, main idea.',
      ];
    case 'pet_part5':
      return [
        '- 100% Cambridge B1 PET Part 5 (Multiple-Choice Cloze): đoạn văn 130–180 từ đánh số chỗ trống (1), (2), (3)... (>8 câu chia 2 đoạn) gán GIỐNG HỆT NHAU vào "passage"; "content" chỉ rõ chỗ trống (VD: "Question (1): Choose the word that best fits gap (1)."); 4 options cùng từ loại, hợp ngữ pháp, kiểm tra collocations, phrasal verbs, prepositions, linking words.',
      ];
    case 'vocab_grammar':
      return [
        '- 100% Vocabulary & Grammar in Context (Destination B1 / PET): để "passage": "" (câu đơn/ngữ cảnh ngắn có _____), bám từ vựng, collocations, phrasal verbs, word formation, thì, điều kiện, bị động, mệnh đề quan hệ; 4 options cùng từ loại, độ dài tương đương, bẫy A2–B1, ngữ cảnh độc lập.',
      ];
    case 'mixed_pet':
    default:
      return [
        '- Phân bổ chuẩn Cambridge B1 PET & Destination B1:',
        '  * PET Part 1: thông báo/email ngắn (30–60 từ) trong "passage" (blockquote `> `), hỏi ý nghĩa/mục đích.',
        '  * PET Part 3: bài đọc 200–320 từ trong "passage" (giống hệt nhau cho 4–5 câu), hỏi detail (paraphrased), attitude/purpose, inference, main idea.',
        '  * PET Part 5 Cloze: đoạn văn 130–180 từ có chỗ trống (1), (2)... trong "passage" (giống hệt nhau), 4 options cùng từ loại/ngữ pháp kiểm tra collocations, phrasal verbs, prepositions, linking words.',
        '  * Vocab & Grammar: câu đơn ("passage": "") theo chủ điểm bài học, 4 options tương đương trình độ B1.',
      ];
  }
}

function aiGetProfilePromptSection(
  profile,
  courseName,
  bs,
  englishFocus,
  englishParts,
  isMatrixCourse = false,
  isStatisticsCourse = false,
  hasHardQuestions = true,
  language = 'vi',
  isPhilosophyCourse = false,
) {
  const highCogLine = hasHardQuestions
    ? '- Câu Vận dụng cao bậc Đại học phải kiểm tra tư duy thiết lập mô hình, kết hợp nhiều quy luật/định luật hoặc xử lý dữ kiện mới (tránh chỉ kéo dài phép tính cơ học); phương án nhiễu đại diện cho lỗi sai điều kiện áp dụng hoặc nhầm bước bản chất, không lộ liễu về độ lớn để đoán bừa.'
    : '- Câu mức Thông hiểu / Vận dụng vừa tập trung kiểm tra hiểu đúng bản chất định luật, điều kiện áp dụng và tính toán gọn sạch (KHÔNG ra bài toán Vận dụng cao đánh đố).';

  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ HÓA HỌC / KHTN:',
        '- Danh pháp IUPAC quốc tế (ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); CẤM tên phiên âm cũ (axit axetic, axeton, đồng, oxi, hiđro, benzen).',
        `- Công thức hóa học/ion/phương trình dùng $${bs}ce{...}$ (hoặc $$$${bs}ce{...}$$); công thức toán/lượng tử/nhiệt động dùng $...$ / $$...$$.`,
        '- Trọng tâm phân môn: Hóa đại cương/Lượng tử (de Broglie, 4 số lượng tử $n, l, m_l, m_s$, Slater, Lewis/VSEPR/VB/MO, tương tác liên phân tử); Nhiệt động/Động hóa/Hữu cơ (dấu $\\Delta H/\\Delta G/\\Delta S$, $K$, cơ chế). Nếu quy ước có thể khác giữa giáo trình (thứ tự $m_l$ từ $-l\\to +l$, spin $+1/2$ trước, trạng thái $(g)/(l)/(s)/(aq)$, giản đồ MO trộn $s$-$p$), BẮT BUỘC nêu rõ ngay trong đề.',
        highCogLine,
        '- Nhiễu từ lỗi Hóa phổ biến: nhầm tỉ lệ mol/cân bằng, ngược dấu $\\Delta H/\\Delta G/\\Delta S$, sai chắn Slater, nhầm hình học VSEPR/bậc liên kết MO, chất dư/hết, sai danh pháp IUPAC.',
      ];
    case 'math_it':
      if (isStatisticsCourse) {
        const decimalSample = language === 'en' ? '0.05' : '0,05';
        const decimalRule =
          language === 'en' ? 'dấu chấm thập phân (0.05, 1.96)' : 'dấu phẩy thập phân (0,05; 1,96)';
        return [
          'ĐẶC THÙ THỐNG KÊ (MATH137):',
          `- Công thức viết LaTeX $...$/$$...$$ ($${bs}bar{x}$, $${bs}sigma^2$, $${bs}chi^2$, $${bs}Phi(z)$); thống nhất ${decimalRule}.`,
          highCogLine,
          '- Nhiễu từ lỗi thống kê hay gặp (nhầm $z_{\\alpha/2}$ vs $t_{\\alpha/2}$, sai lầm loại I/II, sai bước làm tròn/đổi %), giữ cùng định dạng ở 4 phương án.',
          `- Phủ 5 mảng: (1) Xác suất & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$); (2) 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ), tổng thể/mẫu, tham số/thống kê mẫu, outlier; (3) Khoảng tin cậy & tìm ngược $n$/độ lệch chuẩn; (4) Kiểm định $H_0/H_1$ (1 phía/2 phía, $p$-value, $${bs}alpha = ${decimalSample}$, sai lầm loại I $${bs}alpha$ vs loại II $${bs}beta$); (5) Tương quan & Hồi quy ($\\hat{y}=a+bx$, hệ số góc $b$, $R^2$).`,
          '- Mọi câu dùng giá trị tới hạn ($z, t, \\chi^2, \\Phi(z)$) BẮT BUỘC ghi sẵn bảng tra và quy tắc làm tròn ngay trong đề.',
        ];
      }

      return [
        isMatrixCourse
          ? 'ĐẶC THÙ MA TRẬN / ĐẠI SỐ TUYẾN TÍNH (MATH160 — KTHP 60 PHÚT: 24 MCQ × 0,25đ + 8 TLN × 0,5đ = 10đ, KHÔNG MÁY TÍNH CẦM TAY):'
          : 'ĐẶC THÙ TOÁN HỌC / TIN HỌC:',
        isMatrixCourse
          ? `- Mọi công thức, ma trận, định thức, hệ PT viết LaTeX $...$/$$...$$ (VD: $${bs}frac{a}{b}$, $${bs}begin{pmatrix}1 & 0 ${bs}${bs} 0 & 1${bs}end{pmatrix}$).`
          : `- Công thức toán/tích phân viết LaTeX $...$/$$...$$ (VD: $${bs}frac{a}{b}$); Tin học đặt code/cú pháp ngắn trong backticks.`,
        highCogLine,
        isMatrixCourse
          ? `- Phân loại cao hơn đề giữa kỳ (tăng biến đổi đại số khéo, biện luận tham số, suy luận từ đẳng thức ma trận & ánh xạ/trị riêng) nhưng giải tay gọn trong 1–2 phút: ưu tiên số nguyên nhỏ (-3..3), nhiều 0, 1, -1, ma trận tam giác/đối xứng, det đẹp (±1, ±2, ±3), $P_A(${bs}lambda)=${bs}det(A-${bs}lambda I)$ nghiệm nguyên đẹp; acgumen chính ghi rõ khoảng $(-${bs}pi, ${bs}pi]$. CẤM ma trận 3×3, 4×4 số lớn/lẻ.`
          : '- Nhiễu từ lỗi tính toán/thuật toán (sai dấu, thiếu điều kiện biên, nhầm chỉ số/độ phức tạp, sai biến đổi), giữ cùng định dạng 4 phương án.',
        ...(isMatrixCourse
          ? [
              `- VECTƠ RIÊNG: 4 phương án đôi một KHÔNG tỉ lệ với nhau (CẤM tạo nhiễu là bội $t${bs}vec{v} ${bs}neq ${bs}vec{0}$ của đáp án đúng).`,
              `- 5 kỹ thuật ra đề: (1) Đếm/nhận diện mệnh đề đúng (bẫy ma trận vuông, $${bs}det(A)${bs}neq 0$, $AB=BA$); (2) Tính tay nhanh det, hạng, trace, phần tử $A^{-1}$, tích, nghiệm; (3) Biện luận tham số $m$ (khả nghịch, hạng $r$, nghiệm duy nhất/vô nghiệm/vô số/không tầm thường, chéo hóa — bẫy thiếu điều kiện đủ số chiều không gian riêng); (4) Khái quát cấp $n${bs}times n$, $A^{2026}$, det quy nạp/Vandermonde (bẫy $n-1$ vs $n+1$, dấu $(-1)^n$ vs $(-1)^{n(n-1)/2}$); (5) Suy ngược từ $A^2-3A+2I=O$ tìm $A^{-1}$, $${bs}det(A+I)$, trị riêng (bẫy chia cho ma trận hoặc $A^2=A${bs}Rightarrow A=I,O$).`,
              `- Bẫy 6 chương: Ánh xạ/phép thế (ngược $g${bs}circ f$, nhân trái→phải, sai dấu $${bs}text{sgn}(${bs}sigma)$); Ma trận/det/$A^{-1}$ ($AX=B${bs}Rightarrow X=BA^{-1}$, $(AB)^T=A^TB^T$, quên $k^n$ trong $${bs}det(kA)$, quên chuyển vị $A_{ji}$); Hạng/Hệ PTTT ($r(AB)${bs}le${bs}min${bs}{r(A),r(B)${bs}}$, $${bs}det(A)=0$ tưởng luôn vô nghiệm); GTR/VTR/Chéo hóa (chọn $${bs}vec{0}$ làm VTR, lệch cột $P,D$, nhầm $D=P^{-1}AP$ vs $PAP^{-1}$).`,
              `- Dạng chuẩn đề cương & tư duy nhanh (1–2p): hệ thuần nhất (hệ nghiệm cơ sở, số chiều), hệ thiếu PT (2 PT, 4 ẩn) hỏi tổ hợp tuyến tính $x+2y+3t$; giải $AX=B, XA=B, AXC=I_3$; tìm cặp $(X,Y)$ để $f(x)$ song ánh (bẫy ngoặc tròn/vuông), nghịch ảnh $f^{-1}([a;b))$, phép thế lũy thừa lớn $(${bs}sigma^{2026}(1), ${bs}sigma^{-2027}(2))$ theo chu trình, PT $${bs}sigma${bs}circ${bs}tau^2=${bs}tau^3${bs}circ${bs}sigma$; tìm $m$ để $X=(1;m)^T$ là VTR / $${bs}lambda$ là GTR, cho các GTR tính nhanh $${bs}det(A^2+I_3)$ hoặc $Av=${bs}lambda v$ tính $(A^2-3A+I)v$; chéo hóa $P^{-1}CP=D$ tính $A^n$ ($A^{10}, A^{2026}=PD^nP^{-1}$).`,
              `- Bài toán thực tế (ưu tiên câu "hard" & "short_answer"): (1) Cân bằng phản ứng hóa học ($${bs}ce{...}$) bằng hệ thuần nhất; (2) Phân bổ nguồn lực/sản xuất 2–3 SP ra số nguyên đẹp; (3) Phân bổ vốn đầu tư theo bảng tỷ suất %; (4) Chuỗi Markov 2 trạng thái (ma trận chuyển dịch $P$, GTR/VTR, thị phần sau 1–2 kỳ hoặc cân bằng dài hạn, đáp số ≤ 4 ký tự như \`0,6\`, \`40\`, \`0,75\`); (5) Dãy truy hồi tuyến tính $u_{n+2}=au_{n+1}+bu_n$ bằng chéo hóa ma trận.`,
              '- Nhiễu đặc trưng: bộ đối xứng 2 cặp cho tham số (`m=1, m=-1, m≠1, m≠-1`) hoặc lũy tiến theo bước giải; "explanation" nêu ngắn gọn mẹo tính tay nhanh.',
            ]
          : []),
      ];
    case 'english': {
      const hasCustomParts = englishParts ? aiGetEnglishPartsTotal(englishParts) > 0 : false;
      const isThptEng = aiHasThptEnglishParts(englishParts);
      const expLang =
        language === 'en'
          ? 'Tiếng Anh học thuật ngắn gọn (100% EN)'
          : 'Tiếng Việt ngắn gọn';
      return [
        isThptEng
          ? 'ĐẶC THÙ TIẾNG ANH ĐỀ MINH HỌA THPT 2025–2026 (BỘ GD&ĐT):'
          : 'ĐẶC THÙ TIẾNG ANH CAMBRIDGE B1 (PET) & DESTINATION B1:',
        `- "passage" (nếu có), "content" và 4 "options" viết 100% Tiếng Anh CEFR ${
          isThptEng ? 'B1–B2 chuẩn Đề Minh Họa THPT Quốc gia' : 'A2–B1'
        }; riêng "explanation" viết bằng ${expLang}, chỉ rõ từ vựng/collocation/ngữ pháp hoặc dẫn chứng đoạn văn.`,
        ...(isThptEng
          ? []
          : [
              '- CHỐNG LỘ CHÉO: Câu Vocab & Grammar TUYỆT ĐỐI KHÔNG trích câu, tên nhân vật hay ngữ cảnh từ các đoạn Part 1, Part 3, Part 5.',
            ]),
        ...(hasCustomParts
          ? aiGetEnglishPartsPromptLines(englishParts)
          : aiGetEnglishFocusLines(englishFocus)),
      ];
    }
    case 'politics_law':
      return [
        isPhilosophyCourse
          ? 'ĐẶC THÙ TRIẾT HỌC MÁC – LÊNIN (PHIS105 — CHUẨN HNUE):'
          : 'ĐẶC THÙ TRIẾT HỌC / LLCT / PHÁP LUẬT / GDQP:',
        '- Văn phong tiếng Việt học thuật chuẩn giáo trình, bám sát khái niệm/phạm trù/quy luật (hoặc điều luật/mốc lịch sử), phần dẫn cô đọng, không lạm dụng LaTeX.',
        '- Kết hợp 4 dạng: (1) Hoàn thiện mệnh đề kinh điển; (2) Chọn phát biểu đúng / "chưa chuẩn xác" (CẤM phủ định kép); (3) Sắp xếp tiến trình (VD: trực quan sinh động → tư duy trừu tượng → thực tiễn); (4) Phân tích tình huống & giải mã ngữ liệu (câu medium/hard). Tránh hỏi học vẹt kiểu "Theo tác giả X ở trang Y...".',
        ...(isPhilosophyCourse
          ? [
              '- 4 DẠNG NGỮ LIỆU VẬN DỤNG HNUE (medium/hard): (1) Tư tưởng/học thuyết cổ điển (Âm dương, Ngũ hành, triết học cổ Đông–Tây) → xác định nguyên lý/quy luật phép biện chứng duy vật; (2) Thơ ca/ca dao/tục ngữ/hình tượng văn học (kèm dịch nghĩa nếu là thơ Hán-Việt; KHÔNG tự bịa sai tác phẩm kinh điển) → nhận diện nguyên lý/quy luật/cặp phạm trù/lập trường (Biện chứng khách quan, Siêu hình, Duy tâm...); (3) Tình huống thực tiễn sư phạm/chuyển đổi số/AI/sản xuất → hỏi nguyên tắc phương pháp luận (Toàn diện, Phát triển, Lịch sử – cụ thể, Biện chứng khách quan...); (4) Chủ trương, đường lối trong Văn kiện, Nghị quyết các kỳ Đại hội Đảng (công cuộc Đổi mới từ Đại hội VI, định hướng Đại hội XIII, kinh tế thị trường định hướng XHCN, thời kỳ quá độ lên CNXH ở Việt Nam, Nhà nước pháp quyền XHCN, phát huy nhân tố con người, kết hợp sức mạnh dân tộc và thời đại...) → xác định cơ sở lý luận / nguyên lý / quy luật / cặp phạm trù / nguyên tắc phương pháp luận Triết học Mác – Lênin được vận dụng (tránh hỏi học vẹt số liệu/năm tháng khô khan nếu không có trong tài liệu; KHÔNG tự bịa số hiệu nghị quyết hay trích dẫn nguyên văn nếu tài liệu không cung cấp). 4 đáp án phải cùng cấp độ khái niệm; "explanation" chỉ rõ chi tiết ánh xạ vào nguyên lý/quy luật.',
            ]
          : []),
        '- Kỹ thuật nhiễu: đánh tráo thuật ngữ gần nghĩa (thế giới quan ↔ phương pháp luận, tồn tại XH ↔ ý thức XH, điều kiện ↔ nguyên nhân, cái chung ↔ cái tất nhiên); đảo chiều nhân–quả / vật chất–ý thức; ghép đúng từ khóa nhưng sai logic; dùng góc nhìn vật lý hẹp bẫy phạm trù triết học (đồng nhất vật chất với vật thể, vận động với di chuyển cơ học).',
      ];
    case 'pedagogy_psych':
      return [
        'ĐẶC THÙ TÂM LÍ HỌC GIÁO DỤC / GIÁO DỤC HỌC / PPDH (HNUE):',
        '- Đủ 3 tầng: (1) Nhận biết khái niệm/quy luật/đặc trưng lứa tuổi/tác giả (gắn bản chất, tránh hỏi học vẹt "Theo tác giả X trang Y..."); (2) Thông hiểu–So sánh cặp khái niệm (động cơ ↔ hứng thú, ghi nhớ máy móc ↔ có ý nghĩa, nhận thức ↔ tự ý thức), cơ chế lứa tuổi, câu 3 đúng–1 lệch bản chất (CẤM phủ định kép); (3) Tình huống sư phạm lớp học/gia đình gọn ("passage" nếu dùng chung nhiều câu) → chọn cách ứng xử tối ưu theo CT GDPT 2018.',
        '- Kỹ thuật nhiễu: (a) Bẻ từ khóa vai trò ("tiền đề vật chất", "chủ đạo", "quyết định trực tiếp" ↔ "quyết định tuyệt đối", "yếu tố duy nhất"); (b) 4 phương án đều có lý về đạo đức/sư phạm nhưng chỉ 1 phương án trúng trọng tâm; (c) Lệch lứa tuổi (gán THCS cho THPT) hoặc thiếu ý, ranh giới khái niệm rõ ràng.',
        '- CẤM hỏi số liệu điều tra/khảo sát thực nghiệm minh họa vụn vặt ("615 học sinh...", tên địa phương, % khảo sát cục bộ).',
      ];
    case 'general':
    default:
      return [
        `ĐẶC THÙ HỌC PHẦN "${courseName}":`,
        '- Giữ đúng hệ khái niệm chuẩn của học phần (CẤM chèn ví dụ Hóa học nếu không phải môn Hóa); chỉ dùng LaTeX khi có công thức; dùng "passage" nếu nhiều câu chung ngữ liệu.',
      ];
  }
}

function aiGetStudyNoteProfileSection(profile, courseName, bs, isStatisticsCourse = false) {
  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ TÓM TẮT MÔN HÓA HỌC / KHTN (BẮT BUỘC):',
        '- Dùng danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ.',
        `- Toàn bộ công thức hóa học, ion, phương trình phản ứng viết bằng mhchem dạng $${bs}ce{...}$ hoặc $$$${bs}ce{...}$$; công thức lượng tử/nhiệt động/tính toán dùng LaTeX $...$ hoặc $$...$$.`,
        '- Bao phủ đúng trọng tâm phân môn: Hóa đại cương / Cấu tạo chất & Lượng tử (de Broglie, 4 số lượng tử $n, l, m_l, m_s$, quy tắc Slater, Lewis/VSEPR/VB/MO, tương tác liên phân tử); Nhiệt động/Động hóa/Hữu cơ (dấu $\\Delta H/\\Delta G/\\Delta S$, hằng số cân bằng, cơ chế).',
        '- Nên có bảng tổng hợp phản ứng, điều kiện, hiện tượng hoặc cấu trúc để dễ so sánh và ôn thi.',
      ];
    case 'math_it':
      if (isStatisticsCourse) {
        return [
          'ĐẶC THÙ TÓM TẮT THỐNG KÊ / THỐNG KÊ XÃ HỘI HỌC (MATH137 — BẮT BUỘC):',
          `- Mọi công thức xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}bar{x}$, $${bs}sigma^2$, $${bs}chi^2$, $${bs}Phi(z)$, $H_0/H_1$, $p$-value).`,
          '- Hệ thống hóa 5 mảng trọng tâm: (1) Xác suất & phân phối (Bernoulli, Nhị thức, Chuẩn $Z$); (2) 4 thang đo (định danh, thứ bậc, khoảng, tỉ lệ) & tham số/thống kê mẫu; (3) Khoảng ước lượng; (4) Kiểm định giả thuyết & sai lầm loại I/II ($\\alpha, \\beta$); (5) Tương quan & Hồi quy.',
          '- Kèm bảng đối chiếu công thức ước lượng, tiêu chuẩn kiểm định và cách đọc giá trị tới hạn ($z, t, \\chi^2$).',
        ];
      }
      return [
        'ĐẶC THÙ TÓM TẮT TOÁN HỌC / TIN HỌC (BẮT BUỘC):',
        `- Mọi công thức, định lý, ma trận, tích phân, giới hạn viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $${bs}frac{a}{b}$, $${bs}det(A)$); đoạn mã/cú pháp Tin học đặt trong backticks.`,
        '- Hệ thống hóa định nghĩa, điều kiện áp dụng, các bước biến đổi/thuật toán, độ phức tạp (nếu là Tin học) và bảng đối chiếu các dạng bài.',
      ];
    case 'english':
      return [
        'ĐẶC THÙ TÓM TẮT TIẾNG ANH CHUẨN CAMBRIDGE B1 (PET) & DESTINATION B1 (BẮT BUỘC):',
        '- Trình bày hệ thống Vocabulary (kèm nghĩa Tiếng Việt ngắn gọn), Collocations, Phrasal Verbs, Idioms/Prepositions và Grammar Structures trọng tâm.',
        '- Dùng bảng Markdown đối chiếu các cặp từ/cấu trúc dễ nhầm lẫn kèm ví dụ tiếng Anh tự nhiên trình độ A2–B1 và giải thích Tiếng Việt ngắn gọn.',
      ];
    case 'politics_law':
      return [
        'ĐẶC THÙ TÓM TẮT LÝ LUẬN CHÍNH TRỊ / PHÁP LUẬT / GDQP (BẮT BUỘC):',
        '- Hệ thống hóa chính xác khái niệm, phạm trù, quy luật, nguyên tắc, điều luật hoặc mốc lịch sử theo văn phong giáo trình; ưu tiên bảng so sánh và gạch đầu dòng mạch lạc, không lạm dụng LaTeX.',
      ];
    case 'pedagogy_psych':
      return [
        'ĐẶC THÙ TÓM TẮT TÂM LÍ HỌC / GIÁO DỤC HỌC / PPDH (BẮT BUỘC):',
        '- Hệ thống hóa khái niệm, quy luật tâm lí/giáo dục, quy trình tổ chức dạy học & đánh giá theo CT GDPT 2018; kèm bảng so sánh và gợi ý xử lý tình huống sư phạm điển hình.',
      ];
    case 'general':
    default:
      return [
        `ĐẶC THÙ TÓM TẮT HỌC PHẦN "${courseName}":`,
        '- Hệ thống hóa kiến thức chuẩn xác theo đúng chuyên ngành của học phần; tuyệt đối KHÔNG tự ý chèn ví dụ Hóa học nếu học phần không thuộc Hóa học.',
        '- Chỉ dùng LaTeX $...$ / $$...$$ khi thực sự có công thức toán/kỹ thuật.',
      ];
  }
}

function aiSanitizeKey(raw) {
  return String(raw || '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();
}

function aiShuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function aiIsValidKeyFormat(key) {
  return key.length >= 20 && !/\s/.test(key);
}

function aiGetGenerateContentUrls(apiKey, model) {
  const encodedKey = encodeURIComponent(apiKey);
  const aiStudioUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodedKey}`;
  const vertexExpressUrl = `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${model}:generateContent?key=${encodedKey}`;
  return apiKey.startsWith('AQ.')
    ? [vertexExpressUrl, aiStudioUrl]
    : [aiStudioUrl, vertexExpressUrl];
}

function aiBuildServerKeyPool(env) {
  const combined = [env.GEMINI_API_KEYS || '', env.GEMINI_API_KEY || '']
    .filter(Boolean)
    .join('\n');

  const unique = new Set();
  for (const part of combined.split(/[\r\n,]+/)) {
    const clean = aiSanitizeKey(part);
    if (clean && aiIsValidKeyFormat(clean)) {
      unique.add(clean);
    }
  }
  return Array.from(unique);
}

async function handleCfGenerateQuiz(request, env, userId = '') {
  if (request.method.toUpperCase() !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const rlKey = userId || request.headers.get('cf-connecting-ip') || 'anon';
  const rl = await checkKvRateLimit(env, {
    scope: 'ai_generate_quiz',
    key: rlKey,
    limit: 12,
    windowSeconds: 600,
    message: 'Bạn đã tạo đề bằng AI quá 12 lần trong 10 phút. Vui lòng nghỉ tay vài phút trước khi tạo tiếp.',
  });
  if (!rl.allowed) return rateLimitResponse(rl);

  const requestStartedAt = Date.now();

  try {
    const rawHeaderKey = request.headers.get('x-gemini-api-key') || '';
    const personalKey = aiSanitizeKey(rawHeaderKey);

    let keysToTry = [];
    let usingServerPool = false;

    if (personalKey) {
      if (!aiIsValidKeyFormat(personalKey)) {
        return jsonResponse(
          {
            error:
              'Gemini API Key cá nhân không hợp lệ (cần ít nhất 20 ký tự và không chứa khoảng trắng). Hãy kiểm tra lại trong Cài đặt.',
          },
          400,
        );
      }
      keysToTry = [personalKey];
    } else {
      const serverPool = aiBuildServerKeyPool(env);
      if (serverPool.length === 0) {
        return jsonResponse(
          {
            error:
              'Chưa cấu hình GEMINI_API_KEYS / GEMINI_API_KEY hợp lệ trên Worker. Hãy nhập Gemini API Key cá nhân trong Cài đặt hoặc dùng tab Copy Prompt.',
          },
          400,
        );
      }
      usingServerPool = true;
      keysToTry = aiShuffleArray(serverPool).slice(0, AI_MAX_POOL_KEYS_PER_REQUEST);
    }

    const body = await readJsonBodySafe(request);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    const task = body.task === 'study_note' ? 'study_note' : 'quiz';
    const courseName = String(body.courseName || 'Học phần đại học').trim() || 'Học phần đại học';
    const courseCode = body.courseCode ? String(body.courseCode) : '';
    const courseCategory = body.courseCategory ? String(body.courseCategory) : '';
    const courseSchool = body.courseSchool ? String(body.courseSchool).trim() : '';
    const isThptCourse =
      courseSchool === 'Ôn thi THPT Quốc gia' || /^THPT-/i.test(courseCode.trim());
    const topic = String(body.topic || '');
    const textContent = String(body.textContent || '');
    const sanitizedParts = aiSanitizeEnglishParts(body.englishParts);
    const partsTotal = aiGetEnglishPartsTotal(sanitizedParts);
    const count = Math.min(100, Math.max(3, Number(body.questionCount || 10)));
    const rawFormat = String(body.quizFormat || 'mcq_only');
    const quizFormat =
      rawFormat === 'true_false_only' ||
      rawFormat === 'short_answer_only' ||
      rawFormat === 'mixed_gdpt_2025'
        ? rawFormat
        : 'mcq_only';
    const parsedReqMcq = Math.round(Number(body.mcqCount ?? 12));
    const parsedReqTf = Math.round(Number(body.trueFalseCount ?? 2));
    const parsedReqShort = Math.round(Number(body.shortAnswerCount ?? 0));
    const parsedReqMulti = Math.round(Number(body.multiSelectCount ?? 0));
    const parsedReqDropdown = Math.round(Number(body.dropdownMatchCount ?? 0));
    const reqMcqCount = Math.min(80, Math.max(0, Number.isFinite(parsedReqMcq) ? parsedReqMcq : 12));
    const reqTfCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqTf) ? parsedReqTf : 2));
    const reqShortCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqShort) ? parsedReqShort : 0));
    const reqMultiCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqMulti) ? parsedReqMulti : 0));
    const reqDropdownCount = Math.min(20, Math.max(0, Number.isFinite(parsedReqDropdown) ? parsedReqDropdown : 0));
    const rawTfSubItemCount = body.tfSubItemCount;
    const difficulty = String(body.difficulty || 'mixed');
    const rawPurpose = String(body.purpose || 'exam');
    const purpose = rawPurpose === 'learn_new' ? 'learn_new' : 'exam';
    const language = body.language === 'en' ? 'en' : 'vi';
    const batchInstruction = body.batchInstruction ? String(body.batchInstruction).trim() : '';
    const rawFocus = String(body.englishFocus || 'mixed_pet');
    const englishFocus =
      rawFocus === 'pet_part1' ||
      rawFocus === 'pet_part3' ||
      rawFocus === 'pet_part5' ||
      rawFocus === 'vocab_grammar'
        ? rawFocus
        : 'mixed_pet';

    const binaryFiles = [];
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
    const profile = aiDetectPromptProfile(courseName, topic, {
      courseCode,
      courseCategory,
      textContent,
    });
    const isMatrixCourse = aiIsMatrixCourseContext({ courseName, courseCode, topic });
    const isStatisticsCourse = aiIsStatisticsCourseContext({ courseName, courseCode, topic });
    const isEducationPsych = aiIsEducationPsychCourseContext({ courseName, courseCode, topic });
    const isPhilosophyCourse = aiIsPhilosophyCourseContext({ courseName, courseCode, topic });

    const parsedTfSub = Number(rawTfSubItemCount);
    const fixedTfSubCount = !isEducationPsych
      ? 4
      : Number.isFinite(parsedTfSub) && parsedTfSub >= 4 && parsedTfSub <= 10
        ? Math.round(parsedTfSub)
        : rawTfSubItemCount === 'auto_4_10'
          ? null
          : 4;
    const tfSubRangeText = fixedTfSubCount
      ? `${fixedTfSubCount} ý (a${fixedTfSubCount > 1 ? `–${AI_TF_SUB_LABELS[fixedTfSubCount - 1]}` : ''})`
      : '4–10 ý (a–j)';

    const resolvedFormat =
      profile === 'english' || quizFormat === 'mcq_only'
        ? {
            format: 'mcq_only',
            mcqCount: profile === 'english' && partsTotal > 0 ? Math.min(90, partsTotal) : count,
            trueFalseCount: 0,
            shortAnswerCount: 0,
            multiSelectCount: 0,
            dropdownMatchCount: 0,
            totalCount: profile === 'english' && partsTotal > 0 ? Math.min(90, partsTotal) : count,
          }
        : quizFormat === 'true_false_only'
          ? {
              format: 'true_false_only',
              mcqCount: 0,
              trueFalseCount: Math.min(25, Math.max(1, Number(body.trueFalseCount || count))),
              shortAnswerCount: 0,
              multiSelectCount: 0,
              dropdownMatchCount: 0,
              totalCount: Math.min(25, Math.max(1, Number(body.trueFalseCount || count))),
            }
          : quizFormat === 'short_answer_only'
            ? {
                format: 'short_answer_only',
                mcqCount: 0,
                trueFalseCount: 0,
                shortAnswerCount: Math.min(25, Math.max(1, Number(body.shortAnswerCount || count))),
                multiSelectCount: 0,
                dropdownMatchCount: 0,
                totalCount: Math.min(25, Math.max(1, Number(body.shortAnswerCount || count))),
              }
            : reqMcqCount + reqTfCount + reqShortCount + reqMultiCount + reqDropdownCount <= 0
              ? {
                  format: 'mixed_gdpt_2025',
                  mcqCount: 12,
                  trueFalseCount: 2,
                  shortAnswerCount: 0,
                  multiSelectCount: 0,
                  dropdownMatchCount: 0,
                  totalCount: 14,
                }
              : {
                  format: 'mixed_gdpt_2025',
                  mcqCount: reqMcqCount,
                  trueFalseCount: reqTfCount,
                  shortAnswerCount: reqShortCount,
                  multiSelectCount: reqMultiCount,
                  dropdownMatchCount: reqDropdownCount,
                  totalCount:
                    reqMcqCount + reqTfCount + reqShortCount + reqMultiCount + reqDropdownCount,
                };

    const effectiveCount = resolvedFormat.totalCount;
    const difficultyDist = aiResolveDifficultyDistribution(
      difficulty,
      effectiveCount,
      body.customDifficultyRatios,
    );
    const hasHardQuestions = difficultyDist.hardCount > 0;
    const englishBreakdown =
      profile === 'english' && partsTotal > 0 ? aiBuildEnglishPartsSummary(sanitizedParts) : '';

    const trueFalseRules = !isEducationPsych
      ? [
          'QUY TẮC RA CÂU HỎI TRẮC NGHIỆM ĐÚNG / SAI 4 Ý (a, b, c, d — CHUẨN GDPT 2025, BẮT BUỘC):',
          '- Gán "question_type": "true_false" và "correct_index": 0.',
          '- Trường "content" nêu MỘT ngữ cảnh, giả thiết, số liệu hoặc tình huống chung thống nhất (có thể đặt đoạn văn/bảng dữ kiện dài trong "passage") để cả 4 ý bám cùng một mạch kiến thức.',
          '- Trường "options" chứa ĐÚNG 4 mệnh đề khẳng định độc lập tương ứng với 4 ý a, b, c, d (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ", "b) ", "c) ", "d) " hay "A. " ở đầu chuỗi trong "options").',
          '- Sắp xếp 4 ý tăng dần mức độ tư duy: ý 1 (a) Nhận biết -> ý 2 (b) Thông hiểu -> ý 3 (c) Vận dụng -> ý 4 (d) ' +
            (hasHardQuestions ? 'Vận dụng cao.' : 'Vận dụng vừa / Tổng hợp.'),
          '- Mỗi ý là một phát biểu đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập về mặt logic (KHÔNG phụ thuộc kiểu suy ra đáp án từ ý khác, KHÔNG phủ định chéo làm lộ đáp án).',
          '- Trường "tf_answers" là mảng đúng 4 giá trị boolean [true/false, true/false, true/false, true/false] khớp thứ tự với 4 ý trong "options"; phân bố cân bằng ngẫu nhiên Đúng/Sai.',
          '- Trong "explanation", giải thích rõ từng ý theo 4 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", "c) ...", "d) ...".',
        ]
      : [
          `QUY TẮC RA CÂU HỎI ĐÚNG / SAI (${tfSubRangeText} — CHUẨN TÂM LÍ HỌC GIÁO DỤC HNUE, BẮT BUỘC):`,
          '- Gán "question_type": "true_false" và "correct_index": 0.',
          '- Trường "content" nêu MỘT bối cảnh chung thống nhất: có thể là câu dẫn lý thuyết ngắn gọn về một khái niệm/quy luật trọng tâm HOẶC một tình huống sư phạm/hiện tượng tâm lí học đường (nếu tình huống dài, đặt ngữ liệu trong "passage") để các mệnh đề cùng khai thác.',
          '- KẾT HỢP HAI DẠNG BỐI CẢNH ĐÚNG/SAI (KHÔNG RA 100% TÌNH HUỐNG DÀI): Nếu đề có nhiều câu Đúng/Sai, hãy kết hợp cả (1) dạng tình huống sư phạm thực tế và (2) dạng nhận định lý thuyết cốt lõi (câu dẫn ngắn gọn như "Sự phát triển tâm lí của cá nhân là:" kèm các mệnh đề bẫy tinh tế ở cặp từ khóa bản chất như lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể, bên ngoài–bên trong).',
          fixedTfSubCount
            ? `- Trường "options" chứa ĐÚNG K = ${fixedTfSubCount} mệnh đề khẳng định độc lập tương ứng với các ý a–${AI_TF_SUB_LABELS[fixedTfSubCount - 1]} (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ".."j) " hay "A. " ở đầu chuỗi trong "options").`
            : '- Trường "options" chứa K mệnh đề khẳng định độc lập (4 <= K <= 10, ứng với các ý a..j; TUYỆT ĐỐI KHÔNG viết tiền tố "a) ".."j) " hay "A. " ở đầu chuỗi trong "options").',
          ...(fixedTfSubCount
            ? []
            : [
                '- PHÂN BỔ ĐA DẠNG SỐ LƯỢNG Ý K (4–10) GIỮA CÁC CÂU (BẮT BUỘC): Nếu đề có nhiều câu Đúng/Sai, KHÔNG ra toàn bộ các câu đều 4 ý giống nhau — hãy phân bổ đa dạng theo độ phong phú của từng tình huống/chủ đề (ví dụ xen kẽ câu 4–5 ý, câu 6–7 ý, câu 8–10 ý).',
              ]),
          '- Các ý đi từ Nhận biết -> Thông hiểu -> Vận dụng -> Xử lí tình huống/phân tích bản chất; mỗi ý đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập logic, KHÔNG phủ định chéo làm lộ đáp án (hệ thống chấm điểm tuyến tính đều theo số ý đúng).',
          fixedTfSubCount
            ? `- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K = ${fixedTfSubCount} khớp thứ tự 1-1 với từng ý trong "options"; phân bố cân bằng tự nhiên Đúng/Sai.`
            : '- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K (chính xác bằng số phần tử trong "options", trong khoảng 4 đến 10 phần tử), khớp thứ tự 1-1; phân bố cân bằng tự nhiên Đúng/Sai.',
          fixedTfSubCount
            ? `- Trong "explanation", giải thích rõ từng ý theo đúng ${fixedTfSubCount} dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết ý "${AI_TF_SUB_LABELS[fixedTfSubCount - 1]}) ...".`
            : '- Trong "explanation", giải thích rõ TỪNG Ý theo đúng số lượng K của câu (mỗi ý 1 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết K ý trong phạm vi a..j).',
        ];

    const shortAnswerRules = [
      'QUY TẮC TRẢ LỜI NGẮN ("question_type": "short_answer" — CHUẨN GDPT 2025–2026):',
      '- Gán "options": [], "correct_index": 0, "short_answers": ["<đáp số duy nhất>"].',
      '- Đáp số BẮT BUỘC là SỐ NGUYÊN hoặc SỐ THẬP PHÂN HỮU HẠN ≤ 4 KÝ TỰ (tính cả "-" và ","; dùng dấu ","; CẤM phân số a/b, căn thức, π/e, chữ, đơn vị). Nếu đáp số gốc lẻ/mũ lớn, đề bài phải ghi sẵn hằng số, quy đổi hoặc dạng $a \\times 10^{-n}$ (hỏi $a$) và quy cách làm tròn.',
      resolvedFormat.shortAnswerCount > 1
        ? '- Tối đa 1–2 câu đếm mệnh đề đúng (4–6 ý, đáp số nguyên); phần lớn ưu tiên bài toán định lượng.'
        : '- Dùng bài toán tính toán hoặc đếm mệnh đề đúng (đáp số nguyên).',
      '- Viết từng bước giải trong "explanation" trước khi chốt "short_answers" (chỉ làm tròn ở bước cuối).',
      ...(isMatrixCourse
        ? [
            '- MÔN MA TRẬN: đáp số chỉ là số nguyên/thập phân gọn (như -3, 0,5, -1,5, 12) từ định thức, trace, hạng $r(A)$, phần tử $a_{ij}$ của $A^{-1}$, tham số $m$ hoặc tổng nghiệm/trị riêng (CẤM bắt điền cả ma trận/vectơ); được nhân hệ số khử mẫu (VD hỏi $4b_{23}$, $b_{11}+2b_{22}-b_{12}$, $3(m_0+a+c+e)$) hoặc cho sẵn ma trận mở rộng Gauss-Jordan đã biến đổi một nửa $(X \\mid I_3) \\to (\\dots)$ rồi hỏi phần tử nghịch đảo/biện luận.',
          ]
        : []),
    ];

    const hasCalculationFocus =
      profile === 'chemistry' || profile === 'math_it' || profile === 'general';

    const coreRules =
      profile === 'english'
        ? [
            'QUY TẮC CHỐNG ĐOÁN MÒ & CHUẨN MCQ TIẾNG ANH:',
            '- 4 options tương đương độ dài (chênh ≤ 20–30%), cùng từ loại/cấu trúc; KHÔNG chêm chú thích/dịch nghĩa trong (...) vào riêng đáp án đúng; CẤM phương án gộp ("All/None of the above", "Both A and B"); KHÔNG copy nguyên văn từ khóa câu dẫn vào riêng đáp án đúng (paraphrase ở B1).',
            '- CẤM TỪ TUYỆT ĐỐI làm lộ đáp án sai (only, never, always, every, completely, solely, exclusively, merely / chỉ, không bao giờ, luôn luôn, mọi, tất cả, hoàn toàn, duy nhất, tuyệt đối); giữ giọng trung tính ngang nhau.',
            '- CÂN BẰNG SẮC THÁI TÍCH CỰC/TIÊU CỰC: 4 options theo dạng 4 cùng sắc thái, 2–2, hoặc 3–1 (đáp án đúng phải nằm trong nhóm 3 câu cùng sắc thái, CẤM đứng lẻ loi 1 sắc thái).',
            '- CẤM GẮN CHỮ CÁI ĐÁP ÁN TRONG "explanation": TUYỆT ĐỐI CẤM nhắc chữ cái vị trí (A, B, C, D, option A/B/C/D, answer C/D) trong "explanation" vì hệ thống sẽ đảo ngẫu nhiên thứ tự phương án khi thi; bắt buộc giải thích trực tiếp bằng nội dung/từ vựng cốt lõi của đáp án đúng và vì sao các nội dung nhiễu sai (CHỈ giữ (1)–(k) cho các nhận định cố định nằm trong đề bài "content").',
            '- Tránh lặp cùng "correct_index" liên tiếp; câu nhiều ý dùng \\n\\n tách câu dẫn và \\n từng ý.',
          ]
        : [
            ...(resolvedFormat.mcqCount > 0
              ? [
                  'QUY TẮC CHỐNG ĐOÁN MÒ CHO CÂU MCQ ("question_type": "mcq"):',
                  '- 4 phương án A, B, C, D tương đương độ dài (chênh ≤ 20–30%), văn phong & mức độ trừu tượng (nhất là câu xác định khái niệm/nguyên tắc/kĩ năng); KHÔNG chêm giải thích/ví dụ trong (...) vào riêng đáp án đúng; CẤM phương án gộp ("Tất cả đều đúng", "Cả A và B..."); không copy từ khóa câu dẫn vào riêng đáp án đúng.',
                  `- CẤM TỪ TUYỆT ĐỐI làm lộ đáp án sai: chỉ, chỉ có/khi, không bao giờ, luôn luôn, mọi, tất cả, hoàn toàn, duy nhất, tuyệt đối (only, never, always, every, completely, solely, exclusively, merely)${profile === 'math_it' || profile === 'chemistry' ? ' (trừ khi thuộc nguyên văn định nghĩa/định lý)' : ''}; phương án nhiễu chỉ sai do nhầm cơ chế, ngược nhân–quả, sai điều kiện hoặc đánh tráo khái niệm.`,
                  '- CÂN BẰNG SẮC THÁI TÍCH CỰC/TIÊU CỰC: 4 phương án theo dạng 4 cùng sắc thái, 2–2, hoặc 3–1 (đáp án đúng nằm trong nhóm 3 câu cùng sắc thái, CẤM đứng lẻ loi 1 sắc thái).',
                  hasCalculationFocus
                    ? '- Câu ≥ 2 vế ưu tiên đối xứng 2x2; câu tính toán giữ cùng định dạng/đơn vị/số chữ số thập phân ở cả 4 phương án.'
                    : '- Câu ≥ 2 vế ưu tiên đối xứng 2x2 (VD: tăng–tăng, tăng–giảm, giảm–tăng, giảm–giảm).',
                  hasHardQuestions || purpose !== 'learn_new'
                    ? [
                        '- BẪY ĐÚNG GIÁO TRÌNH NHƯNG LẠC TRỌNG TÂM ("True-but-Irrelevant Trap", ưu tiên câu medium/hard môn KHXH/Triết học/Tâm lí–GD, nhất là dạng "Luận điểm nào KHÔNG phản ánh đúng [vai trò / nguyên tắc / ý nghĩa X]?"): Cả 4 phương án A, B, C, D đều phải là mệnh đề ĐÚNG về học thuật/giáo trình (KHÔNG bịa sai thô thiển, KHÔNG dùng từ cực đoan lộ mẹo), văn phong & độ dài tương đương; 3 phương án gắn trực tiếp với X, còn 1 đáp án đúng là nhận định ĐÚNG ở mục khác (định nghĩa/đặc điểm chung/phân loại/vai trò của yếu tố liên quan khác). Trong "explanation" chỉ rõ 3 phương án kia gắn trực tiếp với X, còn đáp án chọn tuy đúng về kiến thức chung nhưng không phản ánh X.',
                        '- Câu nhiều nhận định (4–6 ý (1)–(k), đặc biệt môn KHXH): rải đều 4/5/6 ý; chọn Đúng/Sai từng ý hoàn toàn ngẫu nhiên trải rộng [1..k] (KHÔNG để ý (1) mặc định luôn Đúng); hỏi luân phiên 2 chiều ("Những nhận định nào ĐÚNG / Số nhận định ĐÚNG" và "KHÔNG ĐÚNG (SAI) / Số nhận định SAI", viết hoa từ phủ định).',
                        '  • Dạng chọn tổ hợp: chốt tổ hợp đúng TRƯỚC (1–5 ý, CẤM cả 4 phương án cùng 3 ý kiểu C(4,3)); tạo 3 phương án nhiễu lệch 1–2 ý bẫy, đa dạng độ dài và tần suất từng chỉ số để chống đếm tần suất đoán mò; không lặp cấu trúc tổ hợp trong đề.',
                        '  • Dạng đếm số lượng ("Có bao nhiêu nhận định ĐÚNG/SAI?"): dùng 4–6 ý với đáp số trải đều [1..6] (không dồn vào 2–3, không lặp cùng 1 con số giữa các câu đếm trong đề), giữ ≤ 10–15% MCQ và luôn đánh giá từng ý "(1) Đúng/Sai..." trong "explanation" trước khi chốt "correct_index".',
                      ].join('\n')
                    : '',
                  '- Câu nhiều phát biểu/công thức dùng \\n\\n tách câu dẫn, \\n từng ý; tránh lặp cùng "correct_index" liên tiếp.',
                  ...(isEducationPsych
                    ? [
                        '- ĐA DẠNG PHẦN I TLGD HNUE: Kết hợp câu trích dẫn quan điểm kinh điển (J. Watson, J. Piaget, L.X. Vưgotxki...), câu trực diện ngắn ("Đặc điểm nào không...", "Vì sao...") và câu tình huống sư phạm thực tế.',
                        ...(resolvedFormat.mcqCount >= 60
                          ? (() => {
                              const theoryCount = Math.round(resolvedFormat.mcqCount * 0.625);
                              const scenarioCount = resolvedFormat.mcqCount - theoryCount;
                              return [
                                `- PHÂN BỔ ${resolvedFormat.mcqCount} CÂU ABCD: ~60–65% lý thuyết (~${theoryCount} câu) và ~35–40% tình huống sư phạm (~${scenarioCount} câu).`,
                              ];
                            })()
                          : []),
                      ]
                    : []),
                ].filter(Boolean)
              : []),
            ...(resolvedFormat.trueFalseCount > 0
              ? [
                  ...trueFalseRules,
                  ...(isEducationPsych &&
                  resolvedFormat.format === 'mixed_gdpt_2025' &&
                  resolvedFormat.mcqCount >= 60 &&
                  fixedTfSubCount === 4
                    ? [
                        `- THANG ĐIỂM TLGD: ${resolvedFormat.trueFalseCount} câu Đ/S 4 ý chấm tuyến tính đều (64 ABCD + 4 Đ/S 4 ý = mỗi ý Đ/S và mỗi câu ABCD đều 0,125đ).`,
                      ]
                    : []),
                ]
              : []),
            ...(resolvedFormat.shortAnswerCount > 0 ? shortAnswerRules : []),
            ...(resolvedFormat.multiSelectCount > 0
              ? [
                  `- QUY TẮC CÂU CHỌN NHIỀU ĐÁP ÁN ĐÚNG ("question_type": "multi_select", ${resolvedFormat.multiSelectCount} câu): Mỗi câu có 4–6 phương án trong "options" và mảng "correct_indices" (gồm 2–4 chỉ số đúng từ 0). Các phương án cùng loại/cấp độ, tránh trùng lặp ý; viết "explanation" trước khi chốt "correct_indices".`,
                ]
              : []),
            ...(resolvedFormat.dropdownMatchCount > 0
              ? [
                  `- QUY TẮC CÂU GHÉP DROPDOWN ("question_type": "dropdown_match", ${resolvedFormat.dropdownMatchCount} câu): Đặt "options": [] và dùng mảng "match_items" gồm 2–5 mục { "label": "...", "choices": ["...", "..."], "answer": "..." } ("answer" khớp chính xác 1 phần tử trong "choices"). QUAN TRỌNG: tất cả các mục trong cùng 1 câu "dropdown_match" BẮT BUỘC dùng CHUNG MỘT ngân hàng "choices" giống hệt nhau (4–6 lựa chọn hợp lý, gồm đủ đáp án đúng và phương án nhiễu). ĐƯỢC PHÉP và KHUYẾN KHÍCH viết công thức Toán ($...$) và Hóa học ($\\ce{...}$, VD: $\\ce{^{35}_{17}Cl^-}$, $e/m_e$, $a_{11}$) chuẩn LaTeX ngay trong "label", "choices" và "answer" (không viết ký tự thô kiểu 35_17Cl- hay e_0). Phù hợp cho cân bằng hệ số phương trình (a =, b =), phần tử ma trận, hoặc điền khái niệm/công thức.`,
                ]
              : []),
          ];

    const mixedPartDescriptions = [];
    if (resolvedFormat.mcqCount > 0) {
      mixedPartDescriptions.push(
        `Phần I gồm ${resolvedFormat.mcqCount} câu 4 lựa chọn A, B, C, D ("question_type": "mcq")`,
      );
    }
    if (resolvedFormat.multiSelectCount > 0) {
      mixedPartDescriptions.push(
        `${resolvedFormat.multiSelectCount} câu Chọn nhiều đáp án đúng ("question_type": "multi_select")`,
      );
    }
    if (resolvedFormat.trueFalseCount > 0) {
      mixedPartDescriptions.push(
        `Phần II gồm ${resolvedFormat.trueFalseCount} câu Đúng/Sai ${tfSubRangeText} ("question_type": "true_false")`,
      );
    }
    if (resolvedFormat.shortAnswerCount > 0) {
      mixedPartDescriptions.push(
        `Phần III gồm ${resolvedFormat.shortAnswerCount} câu Trả lời ngắn chuẩn số nguyên/thập phân THPT ("question_type": "short_answer")`,
      );
    }
    if (resolvedFormat.dropdownMatchCount > 0) {
      mixedPartDescriptions.push(
        `${resolvedFormat.dropdownMatchCount} câu Ghép nối Dropdown ("question_type": "dropdown_match")`,
      );
    }

    const isThptEnglish =
      profile === 'english' && (isThptCourse || aiHasThptEnglishParts(sanitizedParts));
    const thptGdpt2018Rules = isThptCourse
      ? [
          'CHUẨN GDPT 2018 (THI TỐT NGHIỆP THPT 2025–2026 — BỘ GD&ĐT):',
          '- TĂNG CƯỜNG NGỮ CẢNH THỰC TẾ: ưu tiên câu hỏi gắn với số liệu thực nghiệm, bảng biểu, đồ thị, đoạn thông tin khoa học/báo chí hoặc tình huống đời sống, sản xuất, kinh tế – xã hội (hạn chế tối đa hỏi thuộc lòng định nghĩa rời rạc).',
          '- PHÂN HÓA VẬN DỤNG / VẬN DỤNG CAO CHUẨN ĐỀ MINH HỌA: Phần II Đúng/Sai 4 ý (a–d) tăng dần từ Nhận biết → Thông hiểu → Vận dụng → Vận dụng cao cùng khai thác một bối cảnh/dữ kiện thống nhất; Phần III Trả lời ngắn ưu tiên bài toán định lượng có bối cảnh thực tế cho đáp số nguyên hoặc thập phân gọn ≤ 4 ký tự.',
          '- Bám sát chuẩn kiến thức – kĩ năng Chương trình GDPT 2018 bậc THPT (trọng tâm lớp 11–12).',
          ...(courseCode.trim().toUpperCase() === 'THPT-SINH' || /sinh\s*h[oọ]c/i.test(courseName)
            ? [
                '- TRỌNG TÂM SINH HỌC THPT: tập trung Di truyền học phân tử & biến dị, Quy luật di truyền, Di truyền quần thể & người, Tiến hóa, Sinh thái học theo CT GDPT 2018 (chỉ dùng kí hiệu/phương trình sinh hóa khi thật sự cần).',
              ]
            : []),
        ]
      : [];

    const instruction =
      task === 'study_note'
        ? [
            isThptCourse
              ? `Bạn là giáo viên THPT giàu kinh nghiệm luyện thi Tốt nghiệp THPT Quốc gia theo Chương trình GDPT 2018 (Bộ GD&ĐT), chuyên sâu về môn: ${courseName}.`
              : `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseName}.`,
            'Hãy biên soạn bản TÓM TẮT LÝ THUYẾT & CÔNG THỨC TRỌNG TÂM cô đọng, chuẩn sư phạm, tối ưu để ôn thi trắc nghiệm nhanh và chính xác.',
            ...aiBuildTopicDirectiveSection(topic, 'study_note'),
            hasSource
              ? 'BÁM SÁT TÀI LIỆU (BẮT BUỘC): Tổng hợp trung thực và đầy đủ từ tệp đính kèm/nội dung được cung cấp; ưu tiên kiến thức cốt lõi, định nghĩa, định lý, công thức, phản ứng, bảng số liệu bài tập và lập luận trong tài liệu (tránh sa đà trích dẫn cỡ mẫu khảo sát minh họa vụn vặt).'
              : '',
            ...aiGetStudyNoteProfileSection(profile, courseName, bs, isStatisticsCourse),
            ...aiBuildStudyNoteLanguageSection(language, profile, bs),
            'MINH HỌA TRỰC QUAN BẰNG CODE (KHUYẾN KHÍCH KHI CẦN):',
            profile === 'chemistry'
              ? '- Cấu trúc phân tử Hóa học hữu cơ 2D: có thể nhúng block ```smiles (chỉ chứa duy nhất 1 chuỗi SMILES chuẩn, VD: CC(=O)O hoặc c1ccccc1) để hệ thống tự vẽ công thức cấu tạo 2D.'
              : '',
            '- Sơ đồ tư duy (mindmap), Lưu đồ quy trình (flowchart TD/LR), Dòng thời gian (timeline) cho Triết học, Tâm lí học, Giáo dục học, Pháp luật, Tin học: ưu tiên dùng block ```mermaid (BẮT BUỘC bọc nhãn tiếng Việt có dấu/ngoặc trong dấu ngoặc kép, VD: A["Nhãn tiếng Việt"]).',
            '- Biểu đồ số liệu (Thống kê, Hóa lý) & Đồ thị hàm số (Toán học): dùng block ```chart chứa JSON chuẩn (type: "bar" | "line" | "pie" với labels/series; hoặc type: "function" với xDomain/yDomain/functions: [{ expr, label }]).',
            '- Hình học phẳng, mạch điện, sơ đồ thí nghiệm, giản đồ năng lượng: có thể nhúng block ```svg gọn nhẹ có viewBox="0 0 360 220" (hoặc tỉ lệ cân đối), dùng stroke="currentColor" và fill="currentColor" (kèm màu nhấn rõ như #ef4444, #3b82f6, #10b981) để hiển thị sắc nét trên cả Light lẫn Dark/GUTS mode (tuyệt đối không dùng <script> hay link ngoài).',
            'YÊU CẦU CẤU TRÚC & ĐỊNH DẠNG (BẮT BUỘC):',
            '- "title": Tiêu đề ngắn gọn, rõ chủ đề/chương của học phần.',
            '- "summary": 1–2 câu tóm tắt phạm vi kiến thức cốt lõi (hỗ trợ $...$ nếu cần).',
            `- "content": Văn bản Markdown chuẩn gồm các tiêu đề ## (## 1. ..., ## 2. ...), gạch đầu dòng ngắn gọn, bảng Markdown so sánh khi phù hợp, công thức rõ ràng, và cuối bài BẮT BUỘC có mục ${language === 'en' ? '## Key Exam Focus & Common Pitfalls' : '## Điểm trọng tâm dễ ra thi'} liệt kê các bẫy/lưu ý dễ nhầm khi làm bài.`,
            '- TUYỆT ĐỐI KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end] vào tiêu đề, mô tả hay nội dung.',
          ]
            .filter(Boolean)
            .join('\n')
        : [
            isThptCourse
              ? `Bạn là giáo viên THPT giàu kinh nghiệm luyện thi Tốt nghiệp THPT Quốc gia theo Chương trình GDPT 2018 (Bộ GD&ĐT), chuyên sâu về môn: ${courseName}.`
              : `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseName}.`,
            profile === 'english'
              ? englishBreakdown
                ? `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng ${
                    isThptEnglish
                      ? 'theo Đề Minh Họa Tốt nghiệp THPT Quốc gia 2025–2026 của Bộ GD&ĐT'
                      : 'theo form Cambridge B1 Preliminary PET'
                  }) gồm: ${englishBreakdown}.`
                : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng) ${
                    isThptEnglish
                      ? 'theo Đề Minh Họa Tốt nghiệp THPT Quốc gia 2025–2026 (Bộ GD&ĐT)'
                      : 'theo form Cambridge B1 Preliminary (PET)'
                  }.`
              : resolvedFormat.format === 'true_false_only'
                ? `Hãy biên soạn đúng ${resolvedFormat.trueFalseCount} câu hỏi TRẮC NGHIỆM ĐÚNG / SAI (${
                    isEducationPsych
                      ? `chuẩn TLGD HNUE, mỗi câu gồm 1 tình huống/ngữ cảnh và ${tfSubRangeText}`
                      : 'chuẩn GDPT 2025, mỗi câu gồm 1 câu dẫn ngữ cảnh và 4 ý độc lập a, b, c, d'
                  }) bằng tiếng Việt học thuật chuẩn xác.`
                : resolvedFormat.format === 'short_answer_only'
                  ? `Hãy biên soạn đúng ${resolvedFormat.shortAnswerCount} câu hỏi TRẮC NGHIỆM TRẢ LỜI NGẮN ("question_type": "short_answer" — chuẩn GDPT 2025–2026, đáp số là số nguyên hoặc số thập phân tối đa 4 ký tự, không phân số hay đơn vị) bằng tiếng Việt học thuật chuẩn xác.`
                  : resolvedFormat.format === 'mixed_gdpt_2025'
                    ? `Hãy biên soạn đề thi kết hợp gồm ĐÚNG ${effectiveCount} CÂU theo đúng thứ tự bắt buộc: ${mixedPartDescriptions.join(', ')}.`
                    : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 phương án A, B, C, D, chỉ 1 đáp án đúng, "question_type": "mcq") bằng tiếng Việt học thuật chuẩn xác.`,
            ...aiBuildTopicDirectiveSection(topic, 'quiz'),
            batchInstruction ? `PHẠM VI LƯỢT SINH ĐỀ NÀY: ${batchInstruction}` : '',
            aiBuildDifficultyPromptLine(difficulty, effectiveCount, body.customDifficultyRatios),
            ...aiBuildPurposePromptSection(purpose, profile),
            ...aiBuildLanguagePromptSection(language, profile, bs),
            hasSource
              ? 'BÁM SÁT TÀI LIỆU: Tôn trọng phạm vi tài liệu/đề cương đính kèm, KHÔNG tự ý ra thêm mục đã tinh giản; không hỏi cỡ mẫu khảo sát vụn vặt; CẤM cụm tự quy chiếu ("theo tài liệu/bảng trên").'
              : isThptCourse
                ? `NGUỒN KIẾN THỨC: Biên soạn chuẩn xác theo Chương trình GDPT 2018 & Đề minh họa Bộ GD&ĐT cho môn ${courseName}.`
                : 'NGUỒN KIẾN THỨC: Biên soạn chuẩn xác theo giáo trình đại học của học phần và chủ đề trên.',
            ...(hasSource
              ? aiBuildSourceVisualRules(profile, isMatrixCourse, isStatisticsCourse)
              : []),
            '- KHÔNG chèn thẻ [cite...], [cite_start], [cite_end].',
            ...(hasCalculationFocus
              ? [
                  '- MỌI CÂU TOÁN / TÍNH TOÁN: Thiết kế ngược từ đáp án đúng và tính nháp xong 100% TRƯỚC khi viết "content"; đảm bảo đề bài khớp tuyệt đối phép tính trong "explanation" và đáp án.',
                ]
              : []),
            '- CẤM độc thoại nội tâm hay tự sửa đề trong "explanation" ("Ồ khoan", "khoan đã", "Wait", "sửa đề", "đổi dữ kiện", "kiểm tra lại...", "correct_index") — chỉ ghi lời giải cuối cùng sạch sẽ.',
            '- CẤM GẮN CHỮ CÁI ĐÁP ÁN TRONG "explanation" (với "mcq" và "multi_select"): TUYỆT ĐỐI CẤM nhắc chữ cái vị trí (A, B, C, D, phương án A/B/C/D, đáp án C/D, câu A/B) trong "explanation", vì hệ thống sẽ đảo ngẫu nhiên thứ tự phương án khi thi. Bắt buộc giải thích trực tiếp bằng nội dung/thuật ngữ cốt lõi của phương án đúng và chỉ rõ vì sao nội dung nhiễu sai (CHỈ giữ ký hiệu a)–d) cho dạng "true_false" và (1)–(k) cho các nhận định cố định nằm trong đề bài "content").',
            ...aiGetProfilePromptSection(
              profile,
              courseName,
              bs,
              englishFocus,
              sanitizedParts,
              isMatrixCourse,
              isStatisticsCourse,
              hasHardQuestions,
              language,
              isPhilosophyCourse,
            ),
            ...thptGdpt2018Rules,
            ...coreRules,
            '- Định dạng "explanation" ở MỌI dạng câu: dùng \\n (KHÔNG xuống dòng vật lý trong chuỗi JSON) tách từng ý/bước rõ ràng — tính toán/short_answer tách `Bước 1: ...\\nBước 2: ...\\n→ Kết quả: ...`; câu nhiều nhận định cố định trong "content" dùng `(1) Đúng vì ...\\n(2) Sai vì ...`; câu "true_false" hoặc "dropdown_match" dùng `a) ...\\nb) ...`; câu "mcq" và "multi_select" TUYỆT ĐỐI KHÔNG nhắc chữ cái A/B/C/D mà giải thích thẳng bằng nội dung cốt lõi của phương án đúng và vì sao các nội dung nhiễu sai.',
            'KIỂM TRA CUỐI TRƯỚC KHI XUẤT JSON: rà lại mọi phương án sai của câu MCQ — nếu có từ tuyệt đối lộ liễu (chỉ, hoàn toàn, duy nhất, luôn luôn, không bao giờ, mọi, tất cả) không thuộc nguyên văn định nghĩa, BẮT BUỘC viết lại phương án sai đó ngay bằng lỗi sai cơ chế/khái niệm tự nhiên.',
          ]
            .filter(Boolean)
            .join('\n');

    const activeResponseSchema =
      task === 'study_note' ? AI_STUDY_NOTE_RESPONSE_SCHEMA : AI_RESPONSE_SCHEMA;

    const fileNote =
      binaryFiles.length > 0
        ? `\nCác tệp đính kèm (${binaryFiles.length} tệp): ${binaryFiles.map((f, i) => f.name || `Tệp ${i + 1}`).join(', ')}`
        : '';

    const parts = [
      {
        text: `${instruction}${fileNote}\n\nTài liệu:\n${textContent.trim() || 'Hãy đọc kỹ toàn bộ nội dung trong các tệp đính kèm.'}`,
      },
    ];

    for (const f of binaryFiles) {
      parts.push({ inline_data: { mime_type: f.mimeType, data: f.base64 } });
    }

    let lastStatus = 502;
    let lastError = 'Không thể kết nối tới Gemini API.';

    for (let keyIdx = 0; keyIdx < keysToTry.length; keyIdx++) {
      const apiKey = keysToTry[keyIdx];
      const hasMoreKeys = keyIdx < keysToTry.length - 1;

      for (const model of AI_GEMINI_MODELS) {
        const elapsed = Date.now() - requestStartedAt;
        const remaining = AI_TOTAL_WALL_BUDGET_MS - elapsed;
        if (remaining < 8_000) {
          return jsonResponse({ error: AI_TIMEOUT_FRIENDLY_ERROR }, 504);
        }

        const timeoutMs = Math.min(AI_PER_MODEL_TIMEOUT_MS, remaining);
        const controller = new AbortController();
        const timerId = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const urls = aiGetGenerateContentUrls(apiKey, model);
          let res = null;
          let errText = '';

          for (let uIdx = 0; uIdx < urls.length; uIdx++) {
            const candidateRes = await fetch(urls[uIdx], {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: {
                  temperature: 0.35,
                  maxOutputTokens: task !== 'study_note' && effectiveCount >= 50 ? 65536 : 16384,
                  responseMimeType: 'application/json',
                  responseSchema: activeResponseSchema,
                },
              }),
            });

            if (candidateRes.ok) {
              res = candidateRes;
              break;
            }

            errText = await candidateRes.text();
            const isEndpointAuthError =
              candidateRes.status === 401 ||
              candidateRes.status === 403 ||
              (candidateRes.status === 400 &&
                (errText.includes('API_KEY_INVALID') || errText.includes('API key not valid')));

            if (isEndpointAuthError && uIdx < urls.length - 1) {
              continue;
            }
            res = candidateRes;
            break;
          }

          if (!res || !res.ok) {
            const status = res?.status ?? 502;
            const isInvalidKey =
              status === 401 ||
              status === 403 ||
              (status === 400 &&
                (errText.includes('API_KEY_INVALID') || errText.includes('API key not valid')));

            if (isInvalidKey) {
              if (!usingServerPool) {
                return jsonResponse(
                  {
                    error:
                      'Gemini API Key cá nhân trong Cài đặt không hợp lệ hoặc không có quyền truy cập. Hãy kiểm tra lại hoặc xóa trống để dùng AI chung.',
                  },
                  400,
                );
              }
              lastStatus = status;
              lastError = `Key #${keyIdx + 1} không hợp lệ/bị từ chối (${status}).`;
              break;
            }

            if (status === 429) {
              lastStatus = 429;
              lastError = `Key #${keyIdx + 1} / ${model} chạm giới hạn tốc độ hoặc quota (429).`;
              if (hasMoreKeys) {
                break;
              }
              continue;
            }

            lastStatus = status;
            lastError = `Model ${model} lỗi (${status}): ${errText.slice(0, 220)}`;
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
            return jsonResponse({ ...parsed, model }, 200);
          } catch {
            return new Response(outText, {
              status: 200,
              headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
            });
          }
        } catch (fetchErr) {
          const isAbort =
            fetchErr && typeof fetchErr === 'object' && fetchErr.name === 'AbortError'
              ? true
              : String(fetchErr).includes('AbortError');
          if (isAbort) {
            lastStatus = 504;
            lastError = `Model ${model} quá thời gian phản hồi (${Math.round(timeoutMs / 1000)}s).`;
            if (Date.now() - requestStartedAt >= AI_TOTAL_WALL_BUDGET_MS - 8_000) {
              return jsonResponse({ error: AI_TIMEOUT_FRIENDLY_ERROR }, 504);
            }
            continue;
          }
          lastError = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
        } finally {
          clearTimeout(timerId);
        }
      }
    }

    const friendlyPoolError =
      lastStatus === 504
        ? AI_TIMEOUT_FRIENDLY_ERROR
        : lastStatus === 429
          ? 'Các Gemini API Key dùng chung hiện đang chạm giới hạn lượt gọi (429). Vui lòng thử lại sau ít phút, nhập API Key cá nhân trong Cài đặt hoặc dùng tab Copy Prompt.'
          : `Đã thử ${keysToTry.length} key và fallback (${AI_GEMINI_MODELS.join(' -> ')}) nhưng Gemini đều báo lỗi: ${lastError}`;

    return jsonResponse(
      { error: friendlyPoolError },
      lastStatus === 504 ? 504 : lastStatus === 429 ? 429 : 502,
    );
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Lỗi xử lý AI Worker' },
      500,
    );
  }
}

const SITE_STATUS_R2_KEY = 'config/site-status.json';
const SITE_STATUS_KV_KEY = 'config:site-status';

async function checkKvRateLimit(env, { scope, key, limit, windowSeconds, message }) {
  if (!env?.HNUE_KV || !key) return { allowed: true, retryAfter: 0 };
  try {
    const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
    const kvKey = `rl:${scope}:${key}:${bucket}`;
    const raw = await env.HNUE_KV.get(kvKey);
    const count = raw ? Number(raw) || 0 : 0;
    if (count >= limit) {
      const windowEndMs = (bucket + 1) * windowSeconds * 1000;
      const retryAfter = Math.max(1, Math.ceil((windowEndMs - Date.now()) / 1000));
      return {
        allowed: false,
        retryAfter,
        message:
          message ||
          `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${retryAfter} giây.`,
      };
    }
    await env.HNUE_KV.put(kvKey, String(count + 1), {
      expirationTtl: Math.max(60, windowSeconds + 30),
    });
    return { allowed: true, retryAfter: 0 };
  } catch {
    return { allowed: true, retryAfter: 0 };
  }
}

function rateLimitResponse(rl) {
  return jsonResponse(
    {
      error: rl.message || 'Quá nhiều yêu cầu, vui lòng thử lại sau.',
      retryAfter: rl.retryAfter || 60,
    },
    429,
    {
      'Retry-After': String(rl.retryAfter || 60),
    },
  );
}
const ALLOWED_SITE_NOTICE_TONES = new Set(['emerald', 'amber', 'rose', 'indigo']);

function normalizeSiteStatusPayload(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const message = typeof obj.message === 'string' ? obj.message : '';
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : Boolean(message.trim());
  const tone =
    typeof obj.tone === 'string' && ALLOWED_SITE_NOTICE_TONES.has(obj.tone) ? obj.tone : 'emerald';
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : undefined;
  const maintenance = Boolean(obj.maintenance);
  const maintenanceMessage =
    typeof obj.maintenanceMessage === 'string' ? obj.maintenanceMessage : '';
  const estRaw = obj.estimatedMinutes;
  const estimatedMinutes =
    estRaw === null || estRaw === undefined || estRaw === ''
      ? null
      : Number.isFinite(Number(estRaw))
        ? Math.max(1, Math.min(1440, Math.round(Number(estRaw))))
        : null;
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt.trim() : null;

  return {
    enabled,
    message,
    tone,
    ...(id ? { id } : {}),
    maintenance,
    maintenanceMessage,
    estimatedMinutes,
    updatedAt,
  };
}

async function readSiteStatusFromR2(env) {
  if (env?.HNUE_KV) {
    try {
      const kvData = await env.HNUE_KV.get(SITE_STATUS_KV_KEY, 'json');
      if (kvData && typeof kvData === 'object') {
        return normalizeSiteStatusPayload(kvData);
      }
    } catch {
      // Fallback to R2 on KV read error
    }
  }
  if (!env.R2_CDN) return normalizeSiteStatusPayload(null);
  try {
    const obj = await env.R2_CDN.get(SITE_STATUS_R2_KEY);
    if (!obj) return normalizeSiteStatusPayload(null);
    const json = await obj.json();
    const normalized = normalizeSiteStatusPayload(json);
    if (env?.HNUE_KV) {
      await env.HNUE_KV.put(SITE_STATUS_KV_KEY, JSON.stringify(normalized)).catch(() => {});
    }
    return normalized;
  } catch {
    return normalizeSiteStatusPayload(null);
  }
}

async function verifySiteStatusAdmin(request, env, supabaseOrigin) {
  const secretHeader = request.headers.get('x-sync-secret');
  if (
    secretHeader &&
    ((env.ADMIN_SYNC_SECRET && secretHeader === env.ADMIN_SYNC_SECRET) ||
      (env.SYNC_SECRET && secretHeader === env.SYNC_SECRET))
  ) {
    return { ok: true, method: 'secret' };
  }

  const jwtUser = await verifySupabaseJwt(request, env);
  if (jwtUser) {
    return isAdminUser(jwtUser) ? { ok: true, user: jwtUser } : { ok: false, status: 403 };
  }

  // Fallback to Supabase Auth user lookup when HS256 secret is not configured yet
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    try {
      const userRes = await fetch(`${supabaseOrigin}/auth/v1/user`, {
        headers: {
          apikey: env.SUPABASE_ANON_KEY || request.headers.get('apikey') || DEFAULT_SUPABASE_ANON_KEY,
          Authorization: authHeader,
        },
      });
      if (userRes.ok) {
        const supaUser = await userRes.json();
        if (supaUser?.email && APP_ADMIN_EMAILS.has(String(supaUser.email).trim().toLowerCase())) {
          return {
            ok: true,
            user: { userId: String(supaUser.id || ''), email: String(supaUser.email) },
          };
        }
        return { ok: false, status: 403 };
      }
    } catch {
      // Ignore upstream errors and fall through to 401
    }
  }

  return { ok: false, status: 401 };
}

// ============================================================
// Edge Neural TTS (Direct Microsoft Edge Read Aloud WebSocket)
// ============================================================
const EDGE_TTS_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_TTS_CHROMIUM_FULL_VERSION = '155.0.4283.45';
const EDGE_TTS_CHROMIUM_MAJOR = '155';
const EDGE_TTS_SEC_MS_GEC_VERSION = `2-${EDGE_TTS_CHROMIUM_FULL_VERSION}`;
const EDGE_TTS_WIN_EPOCH = 11644473600;
const EDGE_TTS_MAX_TEXT_LEN = 2500;

const EDGE_SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
const EDGE_SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a,
  0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2,
];
const EDGE_SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba,
  0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6,
  0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];
const EDGE_SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
  0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
  0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
  0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const EDGE_SHA256_ADJUSTMENT = 0xc9dc06a7;
const EDGE_SHA256_BLOCK_CONSTANTS = [
  ...EDGE_SHA256_ROUND_CONSTANTS.slice(0, 14),
  EDGE_SHA256_ADJUSTMENT,
  ...EDGE_SHA256_ROUND_CONSTANTS.slice(15),
];
const EDGE_SHA256_SIGMA0_ADJ = 0x059c0b80;
const EDGE_SHA256_SIGMA1_ADJ = 0x000b92c0;
const EDGE_CS64_COEFFICIENTS = [
  [0xe82e91b1, 0xb32700d0],
  [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5],
  [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6],
  [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3],
  [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1],
  [0xcb49e3c6, 0xc5626167],
];
const EDGE_CS64_FACTOR = 0x82893933;
const EDGE_CS64_ADJ0 = 0xf2f90b1a;
const EDGE_CS64_ADJ1 = 0x0b1a0000;

let edgeTtsClockSkewSeconds = 0;

function edgeRotr(val, bits) {
  return ((val >>> bits) | (val << (32 - bits))) >>> 0;
}

function edgeRol16(val) {
  return ((val << 16) | (val >>> 16)) >>> 0;
}

function edgeSigma0(val) {
  return (edgeRotr(val, 7) ^ edgeRotr(val, 18) ^ (val >>> 3)) >>> 0;
}

function edgeSigma1(val) {
  return (edgeRotr(val, 17) ^ edgeRotr(val, 19) ^ (val >>> 10)) >>> 0;
}

function edgeSha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const constants = firstRound === 14 ? EDGE_SHA256_BLOCK_CONSTANTS : EDGE_SHA256_ROUND_CONSTANTS;
  for (let i = firstRound; i < 64; i += 1) {
    const s1 = (edgeRotr(e, 6) ^ edgeRotr(e, 11) ^ edgeRotr(e, 25)) >>> 0;
    const ch = ((e & f) ^ ((~e) & g)) >>> 0;
    const t1 = (h + s1 + ch + constants[i] + words[i]) >>> 0;
    const s0 = (edgeRotr(a, 2) ^ edgeRotr(a, 13) ^ edgeRotr(a, 22)) >>> 0;
    const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
    const t2 = (s0 + maj) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function edgeExpandSha256Schedule(words, firstWord = 16) {
  for (let i = firstWord; i < 64; i += 1) {
    words[i] = (
      edgeSigma1(words[i - 2]) +
      words[i - 7] +
      edgeSigma0(words[i - 15]) +
      words[i - 16]
    ) >>> 0;
  }
}

function edgeSha256Init(data7) {
  const words = new Array(64).fill(0);
  words[14] = ((data7[0] << 16) | (data7[1] << 8) | data7[2]) >>> 0;
  words[15] = ((data7[3] << 24) | (data7[4] << 16) | (data7[5] << 8) | data7[6]) >>> 0;
  for (let i = 16; i < 30; i += 1) {
    let val = EDGE_SHA256_SCHEDULE[i - 16];
    if (i - 2 >= 14) {
      val = (val + (i === 16 ? (edgeSigma1(words[i - 2]) ^ EDGE_SHA256_SIGMA1_ADJ) : edgeSigma1(words[i - 2]))) >>> 0;
    }
    if (i - 7 >= 14) {
      val = (val + words[i - 7]) >>> 0;
    }
    if (i - 15 >= 14) {
      val = (val + (i === 29 ? (edgeSigma0(words[i - 15]) ^ EDGE_SHA256_SIGMA0_ADJ) : edgeSigma0(words[i - 15]))) >>> 0;
    }
    words[i] = val >>> 0;
  }
  words[30] = (
    edgeSigma1(words[28]) +
    words[23] +
    edgeSigma0(words[15]) +
    words[14] +
    EDGE_SHA256_ADJUSTMENT -
    EDGE_SHA256_ROUND_CONSTANTS[14]
  ) >>> 0;
  edgeExpandSha256Schedule(words, 31);
  const working = edgeSha256Rounds(EDGE_SHA256_STATE, words, 14);
  return EDGE_SHA256_INITIAL.map((x, idx) => (x + working[idx]) >>> 0);
}

function edgeCustomSha256Digest(data) {
  const length = 57 + data.length;
  const padZeroCount = (55 - (length % 64) + 64) % 64;
  const tailLen = data.length - 7;
  const padded = new Uint8Array(tailLen + 1 + padZeroCount + 8);
  padded.set(data.subarray(7), 0);
  padded[tailLen] = 0x80;
  const view = new DataView(padded.buffer);
  view.setBigUint64(padded.length - 8, BigInt(length) * 8n, false);

  let state = edgeSha256Init(data.subarray(0, 7));
  for (let off = 0; off < padded.length; off += 64) {
    const words = new Array(64).fill(0);
    for (let j = 0; j < 16; j += 1) {
      words[j] = view.getUint32(off + j * 4, false);
    }
    edgeExpandSha256Schedule(words, 16);
    const working = edgeSha256Rounds(state, words, 0);
    state = state.map((x, idx) => (x + working[idx]) >>> 0);
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, state[i], false);
  return out;
}

function edgeWordsLe4Even(bytes) {
  const padLen = (4 - (bytes.length % 4)) % 4;
  const total = bytes.length + padLen;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  const view = new DataView(buf.buffer);
  const words = [];
  for (let i = 0; i < total; i += 4) words.push(view.getUint32(i, true));
  if (words.length % 2 === 1) words.push(0);
  return words;
}

function edgeCs64Digest(data, digestBytes) {
  const dView = new DataView(digestBytes.buffer, digestBytes.byteOffset, digestBytes.byteLength);
  const keyA = (dView.getUint32(0, true) | 1) >>> 0;
  const keyB = (dView.getUint32(4, true) | 1) >>> 0;
  const factorA = Math.imul(keyA, EDGE_CS64_FACTOR) >>> 0;
  const factorB = Math.imul(keyB, EDGE_CS64_FACTOR) >>> 0;
  const terms = [];
  const offsets = [];
  for (let i = 0; i < EDGE_CS64_COEFFICIENTS.length; i += 1) {
    const [coef, off] = EDGE_CS64_COEFFICIENTS[i];
    terms.push(Math.imul(coef, i % 2 === 0 ? factorA : factorB) >>> 0);
    offsets.push(off >>> 0);
  }
  const withZero = new Uint8Array(1 + data.length);
  withZero[0] = 0;
  withZero.set(data, 1);
  const wList = edgeWordsLe4Even(withZero);
  for (let i = 0; i < wList.length; i += 1) {
    const w = wList[i];
    let term = Math.imul(w, i % 2 === 0 ? keyA : keyB) >>> 0;
    let offset = Math.imul(edgeRol16(w), i % 2 === 0 ? 0xef0569fb : 0xc31713db) >>> 0;
    if (i === 0) {
      term = (term + (Math.imul(EDGE_CS64_ADJ0, factorA) >>> 0)) >>> 0;
      offset = (offset + EDGE_CS64_ADJ1) >>> 0;
    }
    terms.push(term);
    offsets.push(offset);
  }
  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i];
    const y = terms[i + 1];
    let t = edgeRol16((offsets[i] + x) >>> 0);
    let q = Math.imul(t, 0x76f50f34) >>> 0;
    swapAcc = (swapAcc + ((Math.imul(edgeRol16(q), 0xc3efea97) + q) >>> 0)) >>> 0;
    t = edgeRol16((offsets[i + 1] + y) >>> 0);
    q = Math.imul(t, 0x1881ce3c) >>> 0;
    swapLast = (Math.imul(edgeRol16(q), 0x35bd1ec9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = (Math.imul(state, keyA) + x) >>> 0;
    state = Math.imul(edgeRol16(state), 0xcf98b111) >>> 0;
    state = Math.imul(edgeRol16(state), 0x87085b9f) >>> 0;
    state = Math.imul(edgeRol16(state), 0x12ceb96d) >>> 0;
    state = Math.imul(edgeRol16(state), 0x257e1d83) >>> 0;
    acc = (acc + state) >>> 0;
    t = (Math.imul(state, keyB) + y) >>> 0;
    t = Math.imul(edgeRol16(t), 0xa27416f5) >>> 0;
    t = Math.imul(edgeRol16(t), 0xd38396ff) >>> 0;
    state = Math.imul(edgeRol16(Math.imul(edgeRol16(t), 0x7c932b89) >>> 0), 0xbfa49f69) >>> 0;
    acc = (acc + state) >>> 0;
  }
  return [(swapLast ^ state) >>> 0, (swapAcc ^ acc) >>> 0];
}

function generateEdgeSecMsGecV2() {
  let ticks = Date.now() / 1000 + edgeTtsClockSkewSeconds + EDGE_TTS_WIN_EPOCH;
  ticks -= ticks % 300;
  const ticks100ns = Math.round(ticks * 1e7);
  const str = `${ticks100ns}${EDGE_TTS_TRUSTED_CLIENT_TOKEN}`;
  const data = new TextEncoder().encode(str);
  const digest = edgeCustomSha256Digest(data);
  const [c0, c1] = edgeCs64Digest(data, digest);
  const cs64Buf = new Uint8Array(8);
  new DataView(cs64Buf.buffer).setUint32(0, c0, true);
  new DataView(cs64Buf.buffer).setUint32(4, c1, true);
  const toHex = (arr) => Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${toHex(cs64Buf)}-${toHex(digest)}`;
}

function formatEdgeTimestamp(date = new Date()) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad2 = (n) => String(n).padStart(2, '0');
  return (
    `${days[date.getUTCDay()]} ${months[date.getUTCMonth()]} ${pad2(date.getUTCDate())} ` +
    `${date.getUTCFullYear()} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())} ` +
    'GMT+0000 (Coordinated Universal Time)'
  );
}

function normalizeEdgeVoiceName(rawVoice) {
  const v = String(rawVoice || 'vi-VN-HoaiMyNeural').trim();
  if (/^Microsoft Server Speech Text to Speech Voice \(.+,.+\)$/.test(v)) return v;
  const match = v.match(/^([a-z]{2,}(?:-[A-Z][a-z]{3})?)-([A-Z]{2,})-(.+Neural)$/);
  if (match) {
    let region = match[2];
    let name = match[3];
    const dashIdx = name.indexOf('-');
    if (dashIdx !== -1) {
      region = `${region}-${name.slice(0, dashIdx)}`;
      name = name.slice(dashIdx + 1);
    }
    return `Microsoft Server Speech Text to Speech Voice (${match[1]}-${region}, ${name})`;
  }
  return 'Microsoft Server Speech Text to Speech Voice (vi-VN, HoaiMyNeural)';
}

function sanitizeEdgeTtsText(rawText) {
  return String(rawText || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/&/g, ' và ')
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function randomHex32() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function resolveTtsLang(rawVoice) {
  const v = String(rawVoice || '').trim().toLowerCase();
  if (v.startsWith('en-')) return 'en-US';
  if (v.startsWith('vi-')) return 'vi-VN';
  const match = String(rawVoice || '').match(/\(([a-z]{2}-[A-Z]{2}),/);
  if (match?.[1]) return match[1];
  return 'vi-VN';
}

function normalizeShortVoiceName(rawVoice) {
  const v = String(rawVoice || 'vi-VN-HoaiMyNeural').trim();
  const longMatch = v.match(/\(([a-z]{2}-[A-Z]{2}),\s*([^)]+)\)/);
  if (longMatch?.[1] && longMatch?.[2]) {
    return `${longMatch[1]}-${longMatch[2].trim()}`;
  }
  return v || 'vi-VN-HoaiMyNeural';
}

async function synthesizeEdgeTtsViaWebSocket({ text, voice, rate, timeoutMs = 14000 }) {
  const ssmlVoice = normalizeEdgeVoiceName(voice);
  const xmlLang = resolveTtsLang(voice);
  const safeRate = /^[+-]\d+%$/.test(String(rate || '').trim()) ? String(rate).trim() : '+0%';
  const safeText = sanitizeEdgeTtsText(text);
  if (!safeText) throw new Error('Empty speakable text after sanitization');

  const connId = randomHex32();
  const reqId = randomHex32();
  const muid = randomHex32().toUpperCase();
  const gec = generateEdgeSecMsGecV2();
  const wsUrl =
    `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${EDGE_TTS_TRUSTED_CLIENT_TOKEN}` +
    `&ConnectionId=${connId}` +
    `&Sec-MS-GEC=${gec}` +
    `&Sec-MS-GEC-Version=${EDGE_TTS_SEC_MS_GEC_VERSION}`;

  const resp = await fetch(wsUrl, {
    headers: {
      Upgrade: 'websocket',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'User-Agent':
        `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ` +
        `(KHTML, like Gecko) Chrome/${EDGE_TTS_CHROMIUM_MAJOR}.0.0.0 Safari/537.36 ` +
        `Edg/${EDGE_TTS_CHROMIUM_MAJOR}.0.0.0`,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: `muid=${muid};`,
    },
  });

  if (resp.status === 403) {
    const serverDateStr = resp.headers.get('date');
    if (serverDateStr) {
      const serverTs = Date.parse(serverDateStr);
      if (Number.isFinite(serverTs)) {
        edgeTtsClockSkewSeconds = serverTs / 1000 - Date.now() / 1000;
      }
    }
    throw new Error(`Edge TTS HTTP 403 Forbidden`);
  }

  const ws = resp.webSocket;
  if (!ws) {
    throw new Error(`Edge TTS WebSocket upgrade failed (HTTP ${resp.status})`);
  }

  ws.accept();

  return await new Promise((resolve, reject) => {
    const chunks = [];
    let settled = false;
    let turnEnded = false;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close(1000, 'done');
      } catch {
        // ignore close error
      }
      if (err) {
        reject(err);
        return;
      }
      const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
      if (totalBytes <= 0) {
        reject(new Error('Edge TTS returned 0 audio bytes'));
        return;
      }
      const out = new Uint8Array(totalBytes);
      let offset = 0;
      for (const c of chunks) {
        out.set(c, offset);
        offset += c.byteLength;
      }
      resolve(out);
    };

    const timer = setTimeout(() => {
      finish(new Error(`Edge TTS timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    ws.addEventListener('message', (event) => {
      if (settled) return;
      if (typeof event.data === 'string') {
        if (event.data.includes('Path:turn.end')) {
          turnEnded = true;
          finish(null);
        }
        return;
      }
      if (event.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(event.data);
        if (bytes.byteLength < 2) return;
        const headerLen = (bytes[0] << 8) | bytes[1];
        if (2 + headerLen > bytes.byteLength) return;
        const headerText = new TextDecoder().decode(bytes.subarray(2, 2 + headerLen));
        if (headerText.includes('Path:audio') && bytes.byteLength > 2 + headerLen) {
          chunks.push(bytes.subarray(2 + headerLen));
        }
      }
    });

    ws.addEventListener('error', () => {
      finish(new Error('Edge TTS WebSocket error'));
    });

    ws.addEventListener('close', (ev) => {
      if (settled) return;
      if (turnEnded && chunks.length > 0) {
        finish(null);
      } else {
        finish(new Error(`Edge TTS WebSocket closed (${ev.code || 1006}) before turn.end`));
      }
    });

    try {
      const ts = formatEdgeTimestamp();
      ws.send(
        `X-Timestamp:${ts}\r\n` +
          'Content-Type:application/json; charset=utf-8\r\n' +
          'Path:speech.config\r\n\r\n' +
          '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n',
      );
      const ssml =
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${xmlLang}'>` +
        `<voice name='${ssmlVoice}'>` +
        `<prosody pitch='+0Hz' rate='${safeRate}' volume='+0%'>${safeText}</prosody>` +
        `</voice></speak>`;
      ws.send(
        `X-RequestId:${reqId}\r\n` +
          'Content-Type:application/ssml+xml\r\n' +
          `X-Timestamp:${ts}\r\n` +
          'Path:ssml\r\n\r\n' +
          ssml,
      );
    } catch (err) {
      finish(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function synthesizeAzureSpeechRest({ text, voice, rate, env, timeoutMs = 12000 }) {
  const azureKey = String(env.AZURE_SPEECH_KEY || '').trim();
  const azureRegion = String(env.AZURE_SPEECH_REGION || '').trim();
  if (!azureKey || !azureRegion) return null;

  const shortVoice = normalizeShortVoiceName(voice);
  const xmlLang = resolveTtsLang(shortVoice);
  const safeRate = /^[+-]\d+%$/.test(String(rate || '').trim()) ? String(rate).trim() : '+0%';
  const safeText = sanitizeEdgeTtsText(text);
  if (!safeText) throw new Error('Empty speakable text after sanitization');

  const ssml =
    `<speak version='1.0' xml:lang='${xmlLang}'>` +
    `<voice name='${shortVoice}'>` +
    `<prosody rate='${safeRate}'>${safeText}</prosody>` +
    `</voice></speak>`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://${encodeURIComponent(azureRegion)}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': azureKey,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
          'User-Agent': 'hnue-quiz-tts',
        },
        body: ssml,
        signal: controller.signal,
      },
    );
    if (!res.ok) {
      throw new Error(`Azure TTS HTTP ${res.status}`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength <= 256) {
      throw new Error(`Azure TTS returned insufficient bytes (${bytes.byteLength})`);
    }
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}

function splitGoogleTtsChunks(rawText, maxLen = 180) {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const sentenceParts = clean
    .split(/(?<=[.?!;:\n…])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks = [];
  let current = '';

  const flush = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  const pushLongPart = (part) => {
    const subParts = part
      .split(/(?<=,)\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sub of subParts) {
      if (sub.length <= maxLen) {
        if (!current) {
          current = sub;
        } else if (current.length + 1 + sub.length <= maxLen) {
          current += ` ${sub}`;
        } else {
          flush();
          current = sub;
        }
        continue;
      }
      const words = sub.split(/\s+/).filter(Boolean);
      for (const word of words) {
        if (word.length > maxLen) {
          flush();
          for (let i = 0; i < word.length; i += maxLen) {
            chunks.push(word.slice(i, i + maxLen));
          }
          continue;
        }
        if (!current) {
          current = word;
        } else if (current.length + 1 + word.length <= maxLen) {
          current += ` ${word}`;
        } else {
          flush();
          current = word;
        }
      }
    }
  };

  for (const part of sentenceParts) {
    if (part.length <= maxLen) {
      if (!current) {
        current = part;
      } else if (current.length + 1 + part.length <= maxLen) {
        current += ` ${part}`;
      } else {
        flush();
        current = part;
      }
    } else {
      flush();
      pushLongPart(part);
    }
  }
  flush();
  return chunks;
}

async function fetchGoogleTtsChunk(chunkText, tl, timeoutMs = 8000) {
  const endpoint = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(tl)}&client=tw-ob&q=${encodeURIComponent(chunkText)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'User-Agent':
          `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ` +
          `(KHTML, like Gecko) Chrome/${EDGE_TTS_CHROMIUM_MAJOR}.0.0.0 Safari/537.36`,
        Referer: 'https://translate.google.com/',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Google TTS HTTP ${res.status}`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength <= 64) {
      throw new Error(`Google TTS empty chunk (${bytes.byteLength} bytes)`);
    }
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeGoogleTtsFallback({ text, voice, timeoutMs = 8000 }) {
  const lang = resolveTtsLang(voice);
  const tl = lang.startsWith('en') ? 'en' : 'vi';
  const chunks = splitGoogleTtsChunks(text, 180);
  if (chunks.length === 0) {
    throw new Error('Empty text for Google TTS');
  }

  const audioParts = new Array(chunks.length);
  for (let i = 0; i < chunks.length; i += 3) {
    const batch = chunks.slice(i, i + 3);
    const results = await Promise.all(
      batch.map((c) => fetchGoogleTtsChunk(c, tl, timeoutMs)),
    );
    for (let j = 0; j < results.length; j += 1) {
      audioParts[i + j] = results[j];
    }
  }

  const totalBytes = audioParts.reduce((sum, p) => sum + (p?.byteLength || 0), 0);
  if (totalBytes <= 256) {
    throw new Error(`Google TTS returned insufficient bytes (${totalBytes})`);
  }
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of audioParts) {
    combined.set(part, offset);
    offset += part.byteLength;
  }
  return combined;
}

async function synthesizeEdgeTtsWithFallback({ text, voice, rate, env }) {
  const errors = [];

  // Source 1: Official Azure Speech REST API (if configured via secrets)
  if (env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION) {
    try {
      const azureBytes = await synthesizeAzureSpeechRest({ text, voice, rate, env });
      if (azureBytes && azureBytes.byteLength > 256) {
        return { audioBytes: azureBytes, provider: 'azure' };
      }
    } catch (err) {
      errors.push(`azure: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Source 2: Microsoft Edge TTS WebSocket
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const edgeBytes = await synthesizeEdgeTtsViaWebSocket({ text, voice, rate });
      if (edgeBytes && edgeBytes.byteLength > 256) {
        return { audioBytes: edgeBytes, provider: 'edge' };
      }
    } catch (err) {
      errors.push(`edge#${attempt}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Source 3: Google Translate TTS chunked MP3 fallback
  try {
    const googleBytes = await synthesizeGoogleTtsFallback({ text, voice });
    if (googleBytes && googleBytes.byteLength > 256) {
      return { audioBytes: googleBytes, provider: 'google' };
    }
  } catch (err) {
    errors.push(`google: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Source 4: Optional custom TTS upstream URL
  const customUpstream = String(env.EDGE_TTS_UPSTREAM_URL || '').trim().replace(/\/+$/, '');
  if (customUpstream) {
    try {
      const res = await fetch(customUpstream, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'tts-1', input: text, text, voice, rate }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.startsWith('audio/')) {
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.byteLength > 256) {
          return { audioBytes: buf, provider: 'custom' };
        }
      }
      errors.push(`custom: HTTP ${res.status}`);
    } catch (err) {
      errors.push(`custom: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`All TTS providers failed (${errors.join('; ') || 'unknown'})`);
}

async function handleTtsRequest(request, env, ctx) {
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const url = new URL(request.url);
  let text = '';
  let voice = 'vi-VN-HoaiMyNeural';
  let rate = '+0%';

  if (request.method === 'POST') {
    const body = await readJsonBodySafe(request);
    if (body && typeof body === 'object') {
      text = typeof body.text === 'string' ? body.text : typeof body.input === 'string' ? body.input : '';
      if (typeof body.voice === 'string' && body.voice.trim()) voice = body.voice.trim();
      if (typeof body.rate === 'string' && body.rate.trim()) rate = body.rate.trim();
    }
  }

  if (!text) {
    text = url.searchParams.get('text') || '';
    const qVoice = url.searchParams.get('voice');
    const qRate = url.searchParams.get('rate');
    if (qVoice && qVoice.trim()) voice = qVoice.trim();
    if (qRate && qRate.trim()) rate = qRate.trim();
  }

  text = text.trim();
  if (!text) return jsonResponse({ error: 'Missing text' }, 400);
  if (text.length > EDGE_TTS_MAX_TEXT_LEN) {
    return jsonResponse(
      { error: `Text too long (${text.length} chars, max ${EDGE_TTS_MAX_TEXT_LEN})` },
      400,
    );
  }

  const safeRate = /^[+-]\d+%$/.test(rate) ? rate : '+0%';
  const digestBuf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${voice}|${safeRate}|${text}`),
  );
  const hashHex = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');
  const r2Key = `tts/v1/${hashHex}.mp3`;
  const cacheKey = new Request(`https://edge-tts-cache.local/v1/${hashHex}`, { method: 'GET' });
  const cache = caches.default;

  // Layer 1: Edge Cache
  const cached = await cache.match(cacheKey);
  if (cached) {
    const ct = (cached.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('audio/')) {
      const edgeRes = withCors(cached, {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=2592000, immutable',
        'X-Cache': 'EDGE-HIT',
        'X-TTS-Provider': 'edge-cache',
      });
      return request.method === 'HEAD'
        ? new Response(null, { status: 200, headers: edgeRes.headers })
        : edgeRes;
    }
  }

  // Layer 2: Persistent R2 Cache
  if (env.R2_CDN) {
    try {
      const r2Obj = await env.R2_CDN.get(r2Key);
      if (r2Obj && Number(r2Obj.size ?? 0) > 256) {
        const audioBytes = new Uint8Array(await r2Obj.arrayBuffer());
        if (audioBytes.byteLength > 256) {
          const r2Res = new Response(audioBytes, {
            status: 200,
            headers: {
              ...CORS_HEADERS,
              'Content-Type': 'audio/mpeg',
              'Content-Length': String(audioBytes.byteLength),
              'Cache-Control': 'public, max-age=2592000, immutable',
              'X-Cache': 'R2-HIT',
              'X-TTS-Provider': 'r2',
            },
          });
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(cache.put(cacheKey, r2Res.clone()).catch(() => {}));
          }
          return request.method === 'HEAD'
            ? new Response(null, { status: 200, headers: r2Res.headers })
            : r2Res;
        }
      }
    } catch {
      // fallback to multi-provider TTS synthesis
    }
  }

  // Layer 3: Synthesize & persist in background (only if > 256 bytes)
  try {
    const { audioBytes, provider } = await synthesizeEdgeTtsWithFallback({
      text,
      voice,
      rate: safeRate,
      env,
    });
    if (!audioBytes || audioBytes.byteLength <= 256) {
      return jsonResponse({ error: 'TTS audio payload too small' }, 502);
    }
    const audioRes = new Response(audioBytes, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(audioBytes.byteLength),
        'Cache-Control': 'public, max-age=2592000, immutable',
        'X-Cache': 'MISS',
        'X-TTS-Provider': provider,
      },
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      if (env.R2_CDN) {
        ctx.waitUntil(
          env.R2_CDN.put(r2Key, audioBytes, {
            httpMetadata: {
              contentType: 'audio/mpeg',
              cacheControl: 'public, max-age=2592000, immutable',
            },
          }).catch(() => {}),
        );
      }
      ctx.waitUntil(cache.put(cacheKey, audioRes.clone()).catch(() => {}));
    }
    return request.method === 'HEAD'
      ? new Response(null, { status: 200, headers: audioRes.headers })
      : audioRes;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: msg }, 502);
  }
}

const OG_CACHE_MAX_PNG_BYTES = 512 * 1024;

function normalizeGradeLevelWorker(val) {
  if (typeof val !== 'string') return null;
  const clean = val.trim().toLowerCase();
  if (clean === '10' || clean === '11' || clean === '12' || clean === 'thptqg') return clean;
  return null;
}

function isThptWorkerCourseRow(course) {
  if (!course) return false;
  const code = String(course.code || '').trim().toUpperCase();
  const school = String(course.school || '').trim();
  return school === 'Ôn thi THPT Quốc gia' || code.startsWith('THPT-');
}

function normalizeOgCleanText(value, maxLen = 180) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

async function computeOgCanonicalAndHash(searchParams) {
  const rawType = String(searchParams.get('type') || 'quiz').trim().toLowerCase();
  const type =
    rawType === 'note'
      ? 'note'
      : rawType === 'collection'
        ? 'collection'
        : rawType === 'profile'
          ? 'profile'
          : rawType === 'home'
            ? 'home'
            : 'quiz';
  const brand =
    String(searchParams.get('brand') || 'hnue').trim().toLowerCase() === 'thpt'
      ? 'thpt'
      : 'hnue';
  const grade = normalizeOgCleanText(searchParams.get('grade'), 24);

  const canonicalParams = new URLSearchParams();
  canonicalParams.set('v', brand === 'thpt' ? '2' : '1');
  canonicalParams.set('type', type);
  if (brand === 'thpt') canonicalParams.set('brand', 'thpt');

  if (type === 'home') {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('summary', normalizeOgCleanText(searchParams.get('summary'), 180));
  } else if (type === 'collection') {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('count', String(Math.max(0, Math.trunc(Number(searchParams.get('count')) || 0))));
    canonicalParams.set('price', String(Math.max(0, Math.trunc(Number(searchParams.get('price')) || 0))));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    canonicalParams.set('official', searchParams.get('official') === '1' ? '1' : '0');
  } else if (type === 'note') {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('summary', normalizeOgCleanText(searchParams.get('summary'), 180));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    if (grade) canonicalParams.set('grade', grade);
  } else if (type === 'profile') {
    canonicalParams.set('name', normalizeOgCleanText(searchParams.get('name'), 80));
    canonicalParams.set('sub', normalizeOgCleanText(searchParams.get('sub'), 120));
    const rawAvatar = String(searchParams.get('avatar') || '').trim().slice(0, 320);
    canonicalParams.set('avatar', /^https?:\/\//i.test(rawAvatar) ? rawAvatar : '');
  } else {
    canonicalParams.set('title', normalizeOgCleanText(searchParams.get('title'), 120));
    canonicalParams.set('course', normalizeOgCleanText(searchParams.get('course'), 80));
    canonicalParams.set('code', normalizeOgCleanText(searchParams.get('code'), 24));
    canonicalParams.set('q', String(Math.max(0, Math.trunc(Number(searchParams.get('q')) || 0))));
    canonicalParams.set('t', String(Math.max(0, Math.trunc(Number(searchParams.get('t')) || 0))));
    canonicalParams.set('author', normalizeOgCleanText(searchParams.get('author'), 60));
    if (grade) canonicalParams.set('grade', grade);
  }

  const canonicalQuery = canonicalParams.toString();
  const digestBuf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalQuery),
  );
  const hashHex = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');
  return { canonicalQuery, hashHex };
}

function isValidPngMagicBytes(bytes) {
  return (
    bytes instanceof Uint8Array &&
    bytes.byteLength >= 64 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

async function handleOgCachePut(request, env, url) {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (!env.R2_CDN) {
    return jsonResponse({ error: 'R2 binding missing' }, 500);
  }

  const clientIp = (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    'anon'
  )
    .split(',')[0]
    .trim()
    .slice(0, 64);
  const rl = await checkKvRateLimit(env, {
    scope: 'og_cache_put',
    key: clientIp || 'anon',
    limit: 60,
    windowSeconds: 60,
    message: 'Quá nhiều yêu cầu lưu cache ảnh OG. Vui lòng thử lại sau.',
  });
  if (!rl.allowed) {
    return rateLimitResponse(rl);
  }

  const clHeader = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(clHeader) && clHeader > OG_CACHE_MAX_PNG_BYTES) {
    return jsonResponse({ error: 'PNG exceeds 512 KB limit' }, 413);
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > OG_CACHE_MAX_PNG_BYTES) {
    return jsonResponse({ error: 'PNG exceeds 512 KB limit' }, 413);
  }
  if (!isValidPngMagicBytes(bytes)) {
    return jsonResponse({ error: 'Invalid PNG payload' }, 400);
  }

  const { hashHex } = await computeOgCanonicalAndHash(url.searchParams);
  const r2Key = `og-cache/v1/${hashHex}.png`;
  await env.R2_CDN.put(r2Key, bytes, {
    httpMetadata: {
      contentType: 'image/png',
      cacheControl: 'public, max-age=604800, immutable',
    },
  });

  return jsonResponse({
    ok: true,
    key: r2Key,
    url: `https://cdn.iamjulies.id.vn/${r2Key}`,
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');

    // 1. Edge Neural TTS (POST JSON { text, voice, rate } or GET ?text=...&voice=...&rate=...)
    if (url.pathname === '/tts') {
      return await handleTtsRequest(request, env, ctx);
    }

    // 1b. Persistent R2 Cache Writer for Dynamic OG PNGs
    if (url.pathname === '/og-cache/put') {
      return await handleOgCachePut(request, env, url);
    }

    // 2. Site-wide Notice & Maintenance Status (GET/POST /site-notice | /site-status)
    if (url.pathname === '/site-notice' || url.pathname === '/site-status') {
      const cache = caches.default;
      const canonicalNoticeKey = new Request(`${url.origin}/site-notice`, { method: 'GET' });
      const canonicalStatusKey = new Request(`${url.origin}/site-status`, { method: 'GET' });

      if (request.method === 'POST') {
        const authCheck = await verifySiteStatusAdmin(request, env, supabaseOrigin);
        if (!authCheck.ok) {
          return jsonResponse(
            {
              error:
                authCheck.status === 403
                  ? 'Forbidden: chỉ Admin mới có quyền cập nhật trạng thái bảo trì'
                  : 'Unauthorized',
            },
            authCheck.status || 401,
          );
        }
        if (!env.R2_CDN && !env.HNUE_KV) {
          return jsonResponse({ error: 'Missing R2_CDN and HNUE_KV bindings' }, 500);
        }
        const body = await readJsonBodySafe(request);
        if (!body || typeof body !== 'object') {
          return jsonResponse({ error: 'Invalid JSON body' }, 400);
        }

        const current = await readSiteStatusFromR2(env);
        const nextStatus = normalizeSiteStatusPayload({
          ...current,
          ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
          ...(typeof body.message === 'string' ? { message: body.message } : {}),
          ...(typeof body.tone === 'string' && ALLOWED_SITE_NOTICE_TONES.has(body.tone)
            ? { tone: body.tone }
            : {}),
          ...(typeof body.id === 'string' ? { id: body.id } : {}),
          ...(typeof body.maintenance === 'boolean' ? { maintenance: body.maintenance } : {}),
          ...(typeof body.maintenanceMessage === 'string'
            ? { maintenanceMessage: body.maintenanceMessage.trim() }
            : {}),
          ...('estimatedMinutes' in body ? { estimatedMinutes: body.estimatedMinutes } : {}),
          updatedAt: new Date().toISOString(),
        });

        const nextStatusJson = JSON.stringify(nextStatus);
        await Promise.all([
          env.HNUE_KV
            ? env.HNUE_KV.put(SITE_STATUS_KV_KEY, nextStatusJson)
            : Promise.resolve(),
          env.R2_CDN
            ? env.R2_CDN.put(SITE_STATUS_R2_KEY, nextStatusJson, {
                httpMetadata: {
                  contentType: 'application/json; charset=utf-8',
                  cacheControl: 'no-store',
                },
              })
            : Promise.resolve(),
        ]);

        await Promise.all([
          cache.delete(canonicalNoticeKey),
          cache.delete(canonicalStatusKey),
        ]);

        return jsonResponse({ ok: true, status: nextStatus }, 200, {
          'Cache-Control': 'no-store',
        });
      }

      if (request.method === 'GET' || request.method === 'HEAD') {
        const bypassEdgeCache = url.searchParams.has('t') || url.searchParams.get('refresh') === '1';
        const cacheKey = url.pathname === '/site-status' ? canonicalStatusKey : canonicalNoticeKey;
        if (!bypassEdgeCache) {
          const cached = await cache.match(cacheKey);
          if (cached) return withCors(cached, { 'X-Cache': 'HIT' });
        }

        const statusPayload = await readSiteStatusFromR2(env);
        const res = jsonResponse(statusPayload, 200, {
          'Cache-Control': bypassEdgeCache ? 'no-store' : 'public, max-age=0, s-maxage=10',
          'X-Cache': 'MISS',
        });
        if (!bypassEdgeCache && request.method === 'GET') {
          ctx.waitUntil(cache.put(cacheKey, res.clone()));
        }
        return res;
      }

      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    // 2c. Live Active Quiz Counts (GET /live-quiz-counts) & Guest/Session Ping (POST /live-quiz-ping)
    if (url.pathname === '/live-quiz-counts' && (request.method === 'GET' || request.method === 'HEAD')) {
      const cache = caches.default;
      const cacheKey = new Request(`${url.origin}/live-quiz-counts`, { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) return withCors(cached, { 'X-Cache': 'HIT' });

      let payload = null;
      if (env.HNUE_KV) {
        try {
          const kvData = await env.HNUE_KV.get('live:quiz-counts', 'json');
          if (kvData && typeof kvData === 'object' && kvData.counts) {
            payload = kvData;
          }
        } catch {
          // fallback to RealtimeHub DO
        }
      }
      if (!payload && env.REALTIME_HUB) {
        try {
          const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
          const doRes = await stub.fetch(
            new Request('https://do.internal/live-counts', {
              headers: { 'x-public-origin': url.origin },
            }),
          );
          if (doRes.ok) {
            payload = await doRes.json();
          }
        } catch {
          // fallback to empty counts
        }
      }

      const finalPayload = payload || { counts: {}, totalOnline: 0, inExamCount: 0 };
      const res = jsonResponse(finalPayload, 200, {
        'Cache-Control': 'public, max-age=3, s-maxage=5',
        'X-Cache': 'MISS',
      });
      if (request.method === 'GET') {
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
      }
      return res;
    }

    if (url.pathname === '/live-quiz-ping' && request.method === 'POST') {
      if (!env.REALTIME_HUB) {
        return jsonResponse({ ok: false }, 200);
      }
      const body = await readJsonBodySafe(request);
      const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim().slice(0, 64) : '';
      const quizId = typeof body?.quizId === 'string' && body.quizId.trim() ? body.quizId.trim().slice(0, 80) : null;
      if (!sessionId || sessionId.length < 6) {
        return jsonResponse({ error: 'Invalid sessionId' }, 400);
      }
      try {
        const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
        await stub.fetch(
          new Request('https://do.internal/live-ping', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-public-origin': url.origin,
            },
            body: JSON.stringify({ sessionId, quizId }),
          }),
        );
        ctx.waitUntil(
          caches.default
            .delete(new Request(`${url.origin}/live-quiz-counts`, { method: 'GET' }))
            .catch(() => {}),
        );
      } catch {
        // non-fatal live ping failure
      }
      return jsonResponse({ ok: true }, 200, { 'Cache-Control': 'no-store' });
    }

    // 2b. Cached Paid Collection Unlock Counts (/paid-collection-counts, s-maxage=300)
    if (url.pathname === '/paid-collection-counts' && (request.method === 'GET' || request.method === 'HEAD')) {
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) return withCors(cached, { 'X-Cache': 'HIT' });

      if (env.DB && (await isD1LeaderboardSourceEnabled(env))) {
        try {
          const { results } = await env.DB.prepare(
            `SELECT c.id AS collection_id, COUNT(cu.user_id) AS owner_count
             FROM quiz_collections c
             LEFT JOIN collection_unlocks cu ON cu.collection_id = c.id
             WHERE c.visibility = 'public' AND c.price_vnd > 0
             GROUP BY c.id`,
          ).all();
          const res = jsonResponse(results ?? [], 200, {
            'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=60',
            'X-Data-Source': 'd1',
          });
          ctx.waitUntil(cache.put(cacheKey, res.clone()));
          return res;
        } catch {
          // Fall back to Supabase RPC below if collection_unlocks not yet migrated
        }
      }

      const supaKey =
        env.SUPABASE_ANON_KEY || request.headers.get('apikey') || DEFAULT_SUPABASE_ANON_KEY;
      const rpcHeaders = buildSupabaseHeaders(supaKey);
      try {
        const rpcRes = await fetch(
          `${supabaseOrigin}/rest/v1/rpc/get_paid_collection_unlock_counts`,
          {
            method: 'POST',
            headers: { ...rpcHeaders, 'Content-Type': 'application/json' },
            body: '{}',
          },
        );
        if (!rpcRes.ok) {
          return jsonResponse({ error: `Upstream RPC ${rpcRes.status}` }, 502);
        }
        const rows = await rpcRes.json();
        const res = jsonResponse(Array.isArray(rows) ? rows : [], 200, {
          'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=60',
        });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
        return res;
      } catch (err) {
        return jsonResponse({ error: String(err) }, 502);
      }
    }

    // 2c. Cached Per-Quiz Leaderboard (/quiz-leaderboard?quiz_id=..., s-maxage=30)
    if (url.pathname === '/quiz-leaderboard' && (request.method === 'GET' || request.method === 'HEAD')) {
      const quizId = (url.searchParams.get('quiz_id') || '').trim();
      if (!quizId || !/^[0-9a-f-]{8,}$/i.test(quizId)) {
        return jsonResponse({ error: 'Invalid or missing quiz_id' }, 400);
      }
      const bypassCache =
        url.searchParams.get('fresh') === '1' || request.headers.get('x-d1-bypass') === '1';
      const canonicalUrl = `${url.origin}/quiz-leaderboard?quiz_id=${encodeURIComponent(quizId)}`;
      const cache = caches.default;
      const cacheKey = new Request(canonicalUrl, { method: 'GET' });
      if (!bypassCache) {
        const cached = await cache.match(cacheKey);
        if (cached) {
          return request.method === 'HEAD'
            ? new Response(null, { status: 200, headers: withCors(cached, { 'X-Cache': 'HIT' }).headers })
            : withCors(cached, { 'X-Cache': 'HIT' });
        }
      }

      if (env.DB && (await isD1LeaderboardSourceEnabled(env))) {
        try {
          const { results } = await env.DB.prepare(
            `SELECT a.id, a.quiz_id, a.user_id, a.mode, a.score, a.correct_count,
                    a.total_questions, a.duration_seconds, a.completed_at,
                    COALESCE(pr.full_name, pp.full_name, '') AS p_full_name,
                    COALESCE(pr.student_class, pp.student_class, '') AS p_student_class,
                    COALESCE(pr.avatar_url, pp.avatar_url, '') AS p_avatar_url,
                    pr.equipped_badge_id AS p_equipped_badge_id
             FROM attempts a
             INNER JOIN quizzes q ON q.id = a.quiz_id
             LEFT JOIN profiles pr ON pr.id = a.user_id
             LEFT JOIN profiles_public pp ON pp.id = a.user_id
             WHERE a.quiz_id = ?
               AND q.visibility = 'public'
               AND a.mode IN ('exam', 'study')
               AND a.score >= 4
             ORDER BY a.score DESC, a.duration_seconds ASC, a.completed_at DESC
             LIMIT 45`,
          )
            .bind(quizId)
            .all();

          const mapped = (results ?? []).map((r) => ({
            id: r.id,
            quiz_id: r.quiz_id,
            user_id: r.user_id,
            mode: r.mode,
            score: Number(r.score ?? 0),
            correct_count: Number(r.correct_count ?? 0),
            total_questions: Number(r.total_questions ?? 0),
            duration_seconds: Number(r.duration_seconds ?? 0),
            completed_at: r.completed_at,
            profile: {
              id: r.user_id,
              full_name: r.p_full_name || '',
              student_class: r.p_student_class || '',
              avatar_url: r.p_avatar_url || '',
              equipped_badge_id: r.p_equipped_badge_id ?? null,
            },
          }));

          const res = jsonResponse(mapped, 200, {
            'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=30',
            'X-Data-Source': 'd1',
            'X-Cache': 'MISS',
          });
          ctx.waitUntil(cache.put(cacheKey, res.clone()));
          return request.method === 'HEAD'
            ? new Response(null, { status: 200, headers: res.headers })
            : res;
        } catch {
          // Fall back to Supabase below if D1 user tables are not yet ready
        }
      }

      const supaKey =
        env.SUPABASE_ANON_KEY || request.headers.get('apikey') || DEFAULT_SUPABASE_ANON_KEY;
      const supaHeaders = buildSupabaseHeaders(supaKey);
      try {
        const selectCols = encodeURIComponent(
          'id,quiz_id,user_id,mode,score,correct_count,total_questions,duration_seconds,completed_at,profile:profiles(id,full_name,student_class,avatar_url,equipped_badge_id)',
        );
        const supaUrl =
          `${supabaseOrigin}/rest/v1/attempts?select=${selectCols}` +
          `&quiz_id=eq.${encodeURIComponent(quizId)}` +
          `&mode=in.(exam,study)&score=gte.4` +
          `&order=score.desc,duration_seconds.asc,completed_at.desc&limit=45`;
        const upRes = await fetch(supaUrl, { headers: supaHeaders });
        if (!upRes.ok) {
          return jsonResponse({ error: `Supabase error ${upRes.status}` }, upRes.status);
        }
        const data = await upRes.json();
        const res = jsonResponse(Array.isArray(data) ? data : [], 200, {
          'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=30',
          'X-Data-Source': 'supabase',
          'X-Cache': 'MISS',
        });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
        return request.method === 'HEAD'
          ? new Response(null, { status: 200, headers: res.headers })
          : res;
      } catch (err) {
        return jsonResponse({ error: String(err) }, 502);
      }
    }

    // 3. D1 + R2 Incremental Sync endpoint (POST /d1/sync)
    if (url.pathname === '/d1/sync' && request.method === 'POST') {
      const secretHeader = request.headers.get('x-sync-secret');
      const authHeader = request.headers.get('authorization');
      let authorized = Boolean(env.SYNC_SECRET && secretHeader === env.SYNC_SECRET);

      if (!authorized && authHeader?.startsWith('Bearer ')) {
        const userRes = await fetch(`${supabaseOrigin}/auth/v1/user`, {
          headers: {
            apikey: env.SUPABASE_ANON_KEY || request.headers.get('apikey') || DEFAULT_SUPABASE_ANON_KEY,
            Authorization: authHeader,
          },
        });
        if (userRes.ok) authorized = true;
      }

      if (!authorized) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }

      try {
        const body = await request.json();
        const table = body?.table;
        const id = body?.id;
        if (!table || !id || !D1_TABLES.has(table)) {
          return jsonResponse({ error: 'Invalid table or id' }, 400);
        }
        const result = await upsertRowToD1(env, table, id, supabaseOrigin);
        await syncR2AfterMutation(env, table, id);
        const purged = await purgeEdgeCacheForTable(table);
        return jsonResponse({ ok: true, purged, r2: Boolean(env.R2_CDN), ...result });
      } catch (err) {
        return jsonResponse({ error: String(err) }, 500);
      }
    }

    // 3b. Full R2 CDN Rebuild endpoint from D1 (POST /r2/rebuild)
    if (url.pathname === '/r2/rebuild' && request.method === 'POST') {
      const secretHeader = request.headers.get('x-sync-secret');
      let authorized = Boolean(
        (env.SYNC_SECRET && secretHeader === env.SYNC_SECRET) ||
          (env.ADMIN_SYNC_SECRET && secretHeader === env.ADMIN_SYNC_SECRET) ||
          (env.SUPABASE_SERVICE_ROLE_KEY && secretHeader === env.SUPABASE_SERVICE_ROLE_KEY),
      );
      if (!authorized) {
        const authUser = await verifySupabaseJwt(request, env).catch(() => null);
        if (authUser && isAdminUser(authUser)) {
          authorized = true;
        }
      }
      if (!authorized) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (!env.DB || !env.R2_CDN) {
        return jsonResponse({ error: 'Missing DB or R2_CDN binding' }, 500);
      }

      try {
        const scope = (url.searchParams.get('scope') || 'catalog').toLowerCase();
        const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
        const courseId = (url.searchParams.get('courseId') || '').trim();
        const shareCode = (url.searchParams.get('shareCode') || '').trim();

        if (scope === 'quizzes') {
          const result = await runR2QuizBundlesSync(env, {
            offset,
            limit,
            courseId,
            shareCode,
          });
          return jsonResponse(result);
        }

        if (scope === 'notes') {
          const { results: nIds } = await env.DB.prepare(
            'SELECT id FROM study_notes ORDER BY created_at DESC LIMIT ? OFFSET ?',
          )
            .bind(limit, offset)
            .all();
          for (const row of nIds ?? []) {
            await syncSingleNoteR2(env, row.id);
          }
          const processed = (nIds ?? []).length;
          return jsonResponse({
            ok: true,
            scope: 'notes',
            offset,
            limit,
            processed,
            nextOffset: processed === limit ? offset + limit : null,
          });
        }

        const forceFull =
          url.searchParams.get('full') === '1' || url.searchParams.get('full') === 'true';

        const [coursesCount, quizzesResult, notesCount, collectionsCount, lbResult] = await Promise.all([
          rebuildR2CoursesCatalog(env),
          rebuildR2QuizzesCatalog(env),
          rebuildR2StudyNotesCatalog(env),
          rebuildR2CollectionsCatalog(env),
          rebuildR2LeaderboardAttempts(env, { full: forceFull }),
        ]);

        return jsonResponse({
          ok: true,
          scope: 'catalog',
          coursesCount,
          quizzesCount: quizzesResult.count,
          statsSynced: quizzesResult.statsSynced,
          quizzesWithAttempts: quizzesResult.quizzesWithAttempts,
          quizzesWithRatings: quizzesResult.quizzesWithRatings,
          notesCount,
          collectionsCount,
          leaderboardAttemptsCount: lbResult.count,
          leaderboardProfilesCount: lbResult.profilesCount,
          leaderboardSyncMode: lbResult.mode,
          leaderboardFetchedCount: lbResult.fetchedCount,
        });
      } catch (err) {
        return jsonResponse({ error: String(err) }, 500);
      }
    }

    // 3c. Manual Daily Content Refresh endpoint (POST /daily-content/refresh)
    if (url.pathname === '/daily-content/refresh' && request.method === 'POST') {
      const secretHeader = request.headers.get('x-sync-secret');
      const expectedSecret =
        env.ADMIN_SYNC_SECRET || env.SYNC_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
      if (expectedSecret && secretHeader !== expectedSecret) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (!env.R2_CDN) {
        return jsonResponse({ error: 'Missing R2_CDN binding' }, 500);
      }
      const result = await ensureDailyContent(env, { force: true });
      return jsonResponse(result, result.ok ? 200 : 500);
    }

    // 3c-2. Public Signed R2 Media View (/media/view?key=...&exp=...&sig=...)
    if (url.pathname === '/media/view') {
      return await handlePublicMediaSignedView(request, env, url);
    }

    // 3c-3. WebSocket Realtime Hub (/api/cf/ws?token=<jwt>)
    if (url.pathname === '/api/cf/ws') {
      if (!env.REALTIME_HUB) {
        return jsonResponse({ error: 'REALTIME_HUB Durable Object binding missing' }, 500);
      }
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') {
        return jsonResponse({ error: 'Expected WebSocket upgrade' }, 426);
      }
      const authHeader = request.headers.get('authorization') || '';
      const queryToken = url.searchParams.get('token') || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken.trim();
      const authUser = await verifySupabaseJwtToken(token, env);
      if (!authUser) {
        return jsonResponse({ error: 'Unauthorized: invalid or missing Supabase JWT' }, 401);
      }
      const headers = new Headers(request.headers);
      headers.set('x-ws-user-id', authUser.userId);
      headers.set('x-public-origin', url.origin);
      const hubStub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName('main'));
      return await hubStub.fetch(new Request('https://do.internal/ws', { headers }));
    }

    // 3c-4. Public Semantic Search (/api/cf/semantic-search, edge-cached 120s)
    if (url.pathname === '/api/cf/semantic-search' && request.method === 'GET') {
      return await handleSemanticSearch(request, env, ctx, url);
    }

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

    // 3c-5b. Public Active Arena Rooms Directory (GET /api/cf/arena/public)
    if (url.pathname === '/api/cf/arena/public' && (request.method === 'GET' || request.method === 'HEAD')) {
      if (!env.DB) {
        return jsonResponse({ rooms: [], serverNowMs: Date.now() }, 200, { 'Cache-Control': 'no-store' });
      }
      try {
        await ensureArenaPublicRoomsTable(env);
        await cleanupExpiredArenaPublicRooms(env);
        const cutoffMs = Date.now() - 2 * 60 * 60 * 1000;
        const reqTrackRaw = (url.searchParams.get('track') || '').trim().toLowerCase();
        const reqTrackFilter =
          reqTrackRaw === 'thpt' || reqTrackRaw === 'university' ? reqTrackRaw : null;

        const { results } = await env.DB.prepare(
          `SELECT room_code, quiz_id, quiz_title, course_code, course_name, study_track, host_name,
                  mode, status, current_index, question_count, player_count,
                  guest_allowed, allow_late_join, enable_power_ups,
                  question_ends_at_ms, race_ends_at_ms, updated_at_ms
           FROM arena_public_rooms
           WHERE status != 'finished' AND updated_at_ms >= ?
           ORDER BY CASE WHEN status = 'lobby' THEN 0 ELSE 1 END ASC, player_count DESC, updated_at_ms DESC
           LIMIT 40`,
        )
          .bind(cutoffMs)
          .all();

        const rooms = (results ?? [])
          .map((r) => {
            const codeUpper = String(r.course_code || '').trim().toUpperCase();
            const inferredTrack =
              r.study_track === 'thpt' || codeUpper.startsWith('THPT-') ? 'thpt' : 'university';
            return {
              roomCode: String(r.room_code),
              quizId: String(r.quiz_id),
              quizTitle: String(r.quiz_title),
              courseCode: String(r.course_code || ''),
              courseName: String(r.course_name || ''),
              studyTrack: inferredTrack,
              hostName: String(r.host_name || 'Chủ phòng'),
              mode: r.mode === 'race' ? 'race' : 'kahoot',
              status: String(r.status || 'lobby'),
              currentIndex: Number(r.current_index ?? 0),
              questionCount: Number(r.question_count ?? 0),
              playerCount: Number(r.player_count ?? 0),
              guestAllowed: Number(r.guest_allowed ?? 1) !== 0,
              allowLateJoin: Number(r.allow_late_join ?? 1) !== 0,
              enablePowerUps: Number(r.enable_power_ups ?? 1) !== 0,
              questionEndsAtMs: Number(r.question_ends_at_ms ?? 0),
              raceEndsAtMs: Number(r.race_ends_at_ms ?? 0),
              updatedAtMs: Number(r.updated_at_ms ?? 0),
            };
          })
          .filter((room) => (!reqTrackFilter ? true : room.studyTrack === reqTrackFilter));

        return jsonResponse({ rooms, serverNowMs: Date.now() }, 200, { 'Cache-Control': 'no-store' });
      } catch (err) {
        return jsonResponse({ error: String(err), rooms: [], serverNowMs: Date.now() }, 500);
      }
    }

    // 3c-6. Arena Live Room Lobby & WebSocket (/api/cf/arena/:code & /api/cf/arena/:code/ws)
    const arenaWsMatch = url.pathname.match(/^\/api\/cf\/arena\/([A-Za-z0-9]{6})\/ws$/);
    if (arenaWsMatch) {
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') {
        return jsonResponse({ error: 'Expected WebSocket upgrade' }, 426);
      }
      if (!env.QUIZ_ROOM) {
        return jsonResponse({ error: 'QUIZ_ROOM Durable Object binding missing' }, 500);
      }
      const roomCode = arenaWsMatch[1].toUpperCase();
      const tokenParam = url.searchParams.get('token') || '';
      const authUser = tokenParam
        ? await verifySupabaseJwtToken(tokenParam, env)
        : await verifySupabaseJwt(request, env);

      const headers = new Headers(request.headers);
      headers.delete('x-arena-user-id');
      headers.delete('x-arena-user-name');
      headers.delete('x-arena-avatar');
      headers.delete('x-arena-guest-id');

      if (authUser?.userId) {
        let profileName = authUser.email ? authUser.email.split('@')[0] : 'Thành viên';
        let profileAvatar = '';
        if (env.DB) {
          try {
            const pRow = await env.DB.prepare(
              'SELECT full_name, avatar_url FROM profiles WHERE id = ?',
            )
              .bind(authUser.userId)
              .first();
            if (pRow?.full_name) profileName = String(pRow.full_name).trim();
            if (pRow?.avatar_url) profileAvatar = String(pRow.avatar_url).trim();
          } catch {
            // non-fatal profile lookup fallback
          }
        }
        headers.set('x-arena-user-id', authUser.userId);
        headers.set('x-arena-user-name', encodeURIComponent(profileName.slice(0, 48)));
        if (profileAvatar) headers.set('x-arena-avatar', profileAvatar.slice(0, 400));
      } else {
        const guestName = String(url.searchParams.get('name') || 'Khách')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 32);
        const guestId = String(url.searchParams.get('guestId') || '')
          .replace(/[^A-Za-z0-9_-]/g, '')
          .slice(0, 48);
        if (guestName) headers.set('x-arena-user-name', encodeURIComponent(guestName));
        if (guestId) headers.set('x-arena-guest-id', guestId);
      }

      const stub = env.QUIZ_ROOM.get(env.QUIZ_ROOM.idFromName(roomCode));
      return await stub.fetch(new Request('https://do.internal/ws', { headers }));
    }

    const arenaStateMatch = url.pathname.match(/^\/api\/cf\/arena\/([A-Za-z0-9]{6})$/);
    if (arenaStateMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      if (!env.QUIZ_ROOM) {
        return jsonResponse({ error: 'QUIZ_ROOM Durable Object binding missing' }, 500);
      }
      const roomCode = arenaStateMatch[1].toUpperCase();
      const stub = env.QUIZ_ROOM.get(env.QUIZ_ROOM.idFromName(roomCode));
      const doRes = await stub.fetch(new Request('https://do.internal/state'));
      if (!doRes.ok) {
        return jsonResponse({ error: 'Phòng không tồn tại hoặc đã kết thúc' }, doRes.status);
      }
      return withCors(doRes, { 'Cache-Control': 'no-store' });
    }

    // 3d. Authenticated User D1 API (/api/cf/*)
    if (url.pathname.startsWith('/api/cf/')) {
      const authUser = await verifySupabaseJwt(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Unauthorized: invalid or missing Supabase JWT' }, 401);
      }
      try {
        return await handleCfUserApi(request, env, ctx, url, authUser);
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 500);
      }
    }

    // 4. Public PostgREST Read Cache + D1 Read-Replica (/rest/v1/<table>)
    if (url.pathname.startsWith('/rest/v1/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const table = url.pathname.replace('/rest/v1/', '').split('/')[0];
      if (!ALLOWED_PUBLIC_TABLES.has(table)) {
        return jsonResponse({ error: 'Table not allowed on public cache' }, 403);
      }

      const bypassD1 = request.headers.get('x-d1-bypass') === '1' || env.USE_D1_READ === 'false';
      const bypassEdgeCache = url.searchParams.has('_cb') || url.searchParams.has('fresh');
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });

      if (!bypassD1) {
        if (!bypassEdgeCache) {
          const cached = await cache.match(cacheKey);
          if (cached) return withCors(cached, { 'X-Cache': 'HIT' });
        }

        try {
          const d1Resp = await handleD1PostgrestGet(request, env, table, url);
          if (d1Resp) {
            if (bypassEdgeCache) {
              return withCors(d1Resp, {
                'X-Cache': 'BYPASS',
                'Cache-Control': 'no-store',
              });
            }
            if (d1Resp.status === 200) {
              rememberCacheUrl(table, url.toString());
              ctx.waitUntil(cache.put(cacheKey, d1Resp.clone()));
            }
            return withCors(d1Resp, { 'X-Cache': 'MISS' });
          }
        } catch {
          // Automatic fallback to SUPABASE_ORIGIN if D1 errors
        }
      }

      // Fallback: proxy GET to SUPABASE_ORIGIN and cache at edge
      const cached = await cache.match(cacheKey);
      if (cached) return withCors(cached, { 'X-Cache': 'HIT' });

      let upstreamUrl = `${supabaseOrigin}${url.pathname}${url.search}`;
      if (table === 'profiles_public') {
        const upstreamParams = new URLSearchParams(url.searchParams);
        const supaSafeCols = new Set(['id', 'full_name', 'student_class', 'school', 'avatar_url']);
        const reqCols = (upstreamParams.get('select') || '')
          .split(',')
          .map((c) => c.trim())
          .filter((c) => supaSafeCols.has(c));
        upstreamParams.set(
          'select',
          reqCols.length > 0 ? reqCols.join(',') : 'id,full_name,student_class,school,avatar_url',
        );
        upstreamUrl = `${supabaseOrigin}/rest/v1/profiles?${upstreamParams.toString()}`;
      }
      const upstreamRes = await fetch(upstreamUrl, {
        method: request.method,
        headers: {
          apikey: request.headers.get('apikey') || '',
          Authorization: request.headers.get('authorization') || '',
          Accept: request.headers.get('accept') || 'application/json',
          Prefer: request.headers.get('prefer') || '',
        },
      });

      const cacheControl = TABLE_CACHE_CONTROL[table] || 'public, s-maxage=180';
      const response = withCors(upstreamRes, {
        'Cache-Control': upstreamRes.ok ? cacheControl : 'no-store',
        'X-Data-Source': 'supabase-origin',
        'X-Cache': 'MISS',
      });

      if (upstreamRes.ok && request.method === 'GET') {
        rememberCacheUrl(table, url.toString());
        ctx.waitUntil(cache.put(cacheKey, response.clone()));
      }
      return response;
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },

  async scheduled(event, env, ctx) {
    if (!env.DB || !env.R2_CDN) return;
    const cron = String(event?.cron || '*/5 * * * *').trim();

    ctx.waitUntil(
      (async () => {
        try {
          if (cron === '*/10 * * * *') {
            await rebuildR2AdminMetricsSummary(env);
            return;
          }

          if (cron === '5 17 * * *') {
            await Promise.all([
              ensureDailyContent(env, { force: true }).catch((err) => {
                console.error('Scheduled 00:05 VN ensureDailyContent failed:', err);
                return null;
              }),
              env.DB.prepare(
                "DELETE FROM quiz_drafts WHERE updated_at < datetime('now', '-30 days')",
              )
                .run()
                .catch(() => null),
            ]);
            return;
          }

          if (cron === '1 17 * * SUN' || cron === '1 17 * * 1' || cron === '1 17 * * 0') {
            await captureWeeklyLeaderboardSnapshot(
              env,
              { targetWeekOffset: -1, sendNotifications: true },
              ctx,
            );
            return;
          }

          // Default / "*/5 * * * *"
          await Promise.all([
            rebuildR2CoursesCatalog(env),
            rebuildR2QuizzesCatalog(env),
            rebuildR2StudyNotesCatalog(env),
            rebuildR2CollectionsCatalog(env),
            rebuildR2LeaderboardAttempts(env),
            ensureDailyContent(env).catch((err) => {
              console.error('Scheduled ensureDailyContent failed:', err);
              return null;
            }),
            (async () => {
              if (!env.HNUE_KV || !env.DB || !env.R2_CDN) return;
              const KV_KEY = 'r2:quiz-bundles-sync-offset:v1';
              const rawOffset = await env.HNUE_KV.get(KV_KEY).catch(() => null);
              const offset = Math.max(0, Number(rawOffset || 0) || 0);
              const res = await runR2QuizBundlesSync(env, { offset, limit: 40 });
              const nextVal = res?.nextOffset !== null && res?.nextOffset !== undefined ? res.nextOffset : 0;
              await env.HNUE_KV.put(KV_KEY, String(nextVal)).catch(() => {});
            })().catch((err) => {
              console.error('Scheduled quiz bundles rotating resync failed:', err);
            }),
          ]);
          await purgeEdgeCacheForTable('quizzes');
        } catch (err) {
          console.error(`Scheduled cron (${cron}) failed:`, err);
        }
      })(),
    );
  },
};

// ============================================================================
// 6. DURABLE OBJECT WEBSOCKET HIBERNATION HUB (RealtimeHub)
// ============================================================================

export class RealtimeHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.guestPings = new Map();
    this.lastKvSyncAt = 0;
    this.publicOrigin = '';
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  computeLiveQuizCounts(excludeWs = null) {
    const now = Date.now();
    for (const [sid, info] of this.guestPings.entries()) {
      if (!info || info.expiresAt <= now) {
        this.guestPings.delete(sid);
      }
    }

    const counts = {};
    const onlineUsers = new Set();
    const countedUserQuiz = new Set();

    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att || !att.userId) continue;
      onlineUsers.add(String(att.userId));
      const qid = att.activeQuiz?.id ? String(att.activeQuiz.id) : null;
      if (qid) {
        const pairKey = `${att.userId}:${qid}`;
        if (!countedUserQuiz.has(pairKey)) {
          countedUserQuiz.add(pairKey);
          counts[qid] = (counts[qid] ?? 0) + 1;
        }
      }
    }

    for (const info of this.guestPings.values()) {
      if (info?.quizId) {
        counts[info.quizId] = (counts[info.quizId] ?? 0) + 1;
      }
    }

    const inExamCount = Object.values(counts).reduce((sum, n) => sum + Number(n || 0), 0);
    return {
      counts,
      totalOnline: onlineUsers.size + this.guestPings.size,
      inExamCount,
      updatedAt: new Date(now).toISOString(),
    };
  }

  async purgeEdgeLiveCountsCache() {
    if (!this.publicOrigin) return;
    try {
      await caches.default.delete(
        new Request(`${this.publicOrigin}/live-quiz-counts`, { method: 'GET' }),
      );
    } catch {
      // non-fatal Edge cache purge failure
    }
  }

  broadcastLiveQuizCounts(snapshot = null, excludeWs = null) {
    const snap = snapshot || this.computeLiveQuizCounts(excludeWs);
    const payloadStr = JSON.stringify({
      type: 'live_quiz_counts',
      counts: snap.counts,
      totalOnline: snap.totalOnline,
      inExamCount: snap.inExamCount,
      updatedAt: snap.updatedAt,
    });
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att?.subscribeLiveCounts) continue;
      try {
        ws.send(payloadStr);
      } catch {
        // ignore stale socket
      }
    }
  }

  async maybeFlushLiveCountsToKv(force = false, excludeWs = null) {
    const snapshot = this.computeLiveQuizCounts(excludeWs);
    if (!this.env?.HNUE_KV) return snapshot;
    const now = Date.now();
    if (!force && now - this.lastKvSyncAt < 60_000) return snapshot;
    this.lastKvSyncAt = now;
    try {
      await this.env.HNUE_KV.put('live:quiz-counts', JSON.stringify(snapshot), {
        expirationTtl: 600,
      });
    } catch {
      // non-fatal KV write error
    }
    return snapshot;
  }

  getPresenceSnapshot(excludeWs = null) {
    const onlineSet = new Set();
    const activeQuizByUser = {};
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att || !att.userId || !att.trackPresence) continue;
      const uid = String(att.userId);
      onlineSet.add(uid);
      if (att.activeQuiz && att.activeQuiz.id && att.activeQuiz.title) {
        activeQuizByUser[uid] = {
          id: String(att.activeQuiz.id),
          title: String(att.activeQuiz.title),
          courseCode: att.activeQuiz.courseCode ? String(att.activeQuiz.courseCode) : null,
        };
      }
    }
    return {
      type: 'presence_state',
      onlineUserIds: Array.from(onlineSet),
      activeQuizByUser,
    };
  }

  broadcastPresence(excludeWs = null) {
    const payloadStr = JSON.stringify(this.getPresenceSnapshot(excludeWs));
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (!att?.subscribePresence) continue;
      try {
        ws.send(payloadStr);
      } catch {
        // ignore stale socket
      }
    }
  }

  async fetch(request) {
    const reqUrl = new URL(request.url);

    if (reqUrl.pathname === '/push' && request.method === 'POST') {
      let body = null;
      try {
        body = await request.json();
      } catch {
        return new Response('Bad JSON', { status: 400 });
      }
      if (!body?.event) return new Response('Missing event', { status: 400 });
      const payloadStr = JSON.stringify(body.event);
      const sentSockets = new Set();

      if (Array.isArray(body.userIds)) {
        for (const uid of body.userIds) {
          if (typeof uid !== 'string' || !uid.trim()) continue;
          for (const ws of this.ctx.getWebSockets(`user:${uid.trim()}`)) {
            if (sentSockets.has(ws)) continue;
            sentSockets.add(ws);
            try {
              ws.send(payloadStr);
            } catch {
              // ignore stale socket
            }
          }
        }
      }

      if (body.broadcastDonations) {
        for (const ws of this.ctx.getWebSockets()) {
          if (sentSockets.has(ws)) continue;
          let att = null;
          try {
            att = ws.deserializeAttachment();
          } catch {
            att = null;
          }
          if (!att?.subscribeDonations) continue;
          sentSockets.add(ws);
          try {
            ws.send(payloadStr);
          } catch {
            // ignore stale socket
          }
        }
      }

      return new Response('ok');
    }

    if (reqUrl.pathname === '/live-ping' && request.method === 'POST') {
      const originHeader = request.headers.get('x-public-origin');
      if (originHeader) this.publicOrigin = originHeader;
      let body = null;
      try {
        body = await request.json();
      } catch {
        return new Response('Bad JSON', { status: 400 });
      }
      const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
      const quizId = typeof body?.quizId === 'string' && body.quizId.trim() ? body.quizId.trim() : null;
      if (sessionId) {
        const prevQuizId = this.guestPings.get(sessionId)?.quizId ?? null;
        if (quizId) {
          this.guestPings.set(sessionId, {
            quizId,
            expiresAt: Date.now() + 120_000,
          });
        } else {
          this.guestPings.delete(sessionId);
        }
        const changed = prevQuizId !== quizId;
        const snapshot = await this.maybeFlushLiveCountsToKv(changed);
        if (changed) {
          await this.purgeEdgeLiveCountsCache();
          this.broadcastLiveQuizCounts(snapshot);
        }
      }
      return new Response('ok');
    }

    if (reqUrl.pathname === '/live-counts' && request.method === 'GET') {
      const originHeader = request.headers.get('x-public-origin');
      if (originHeader) this.publicOrigin = originHeader;
      const snapshot = await this.maybeFlushLiveCountsToKv(false);
      return new Response(JSON.stringify(snapshot), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if ((request.headers.get('Upgrade') || '').toLowerCase() === 'websocket') {
      const originHeader = request.headers.get('x-public-origin');
      if (originHeader) this.publicOrigin = originHeader;
      const userId = (request.headers.get('x-ws-user-id') || '').trim();
      if (!userId) return new Response('Unauthorized', { status: 401 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [`user:${userId}`]);
      server.serializeAttachment({
        userId,
        trackPresence: false,
        subscribePresence: false,
        subscribeDonations: false,
        subscribeLiveCounts: false,
        activeQuiz: null,
      });
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    if (message === 'ping') {
      try {
        ws.send('pong');
      } catch {
        // ignore
      }
      return;
    }

    let data = null;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }
    if (!data || typeof data !== 'object') return;

    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    const userId = typeof att?.userId === 'string' ? att.userId : '';
    if (!userId) return;

    if (data.type === 'presence') {
      const nextTrack =
        typeof data.track === 'boolean' ? data.track : Boolean(att.trackPresence);
      const nextSubscribe =
        typeof data.subscribe === 'boolean' ? data.subscribe : Boolean(att.subscribePresence);

      let nextQuiz = att.activeQuiz || null;
      if (data.activeQuiz !== undefined) {
        if (
          data.activeQuiz &&
          typeof data.activeQuiz === 'object' &&
          typeof data.activeQuiz.id === 'string' &&
          typeof data.activeQuiz.title === 'string'
        ) {
          nextQuiz = {
            id: data.activeQuiz.id.slice(0, 80),
            title: data.activeQuiz.title.slice(0, 60),
            courseCode:
              typeof data.activeQuiz.courseCode === 'string'
                ? data.activeQuiz.courseCode.slice(0, 24)
                : null,
          };
        } else {
          nextQuiz = null;
        }
      }

      const prevQuizKey = att.activeQuiz
        ? `${att.activeQuiz.id}|${att.activeQuiz.title}|${att.activeQuiz.courseCode || ''}`
        : '';
      const nextQuizKey = nextQuiz
        ? `${nextQuiz.id}|${nextQuiz.title}|${nextQuiz.courseCode || ''}`
        : '';

      const visibilityChanged =
        nextTrack !== Boolean(att.trackPresence) || prevQuizKey !== nextQuizKey;
      const newlySubscribed = !att.subscribePresence && nextSubscribe;

      ws.serializeAttachment({
        ...att,
        trackPresence: nextTrack,
        subscribePresence: nextSubscribe,
        activeQuiz: nextQuiz,
      });

      if (visibilityChanged) {
        this.broadcastPresence();
        if (prevQuizKey !== nextQuizKey) {
          const snapshot = await this.maybeFlushLiveCountsToKv(true);
          await this.purgeEdgeLiveCountsCache();
          this.broadcastLiveQuizCounts(snapshot);
        }
      } else if (newlySubscribed) {
        try {
          ws.send(JSON.stringify(this.getPresenceSnapshot()));
        } catch {
          // ignore
        }
      }
      return;
    }

    if (data.type === 'live_counts') {
      const sub = Boolean(data.subscribe);
      ws.serializeAttachment({
        ...att,
        subscribeLiveCounts: sub,
      });
      if (sub) {
        const snap = this.computeLiveQuizCounts();
        try {
          ws.send(
            JSON.stringify({
              type: 'live_quiz_counts',
              counts: snap.counts,
              totalOnline: snap.totalOnline,
              inExamCount: snap.inExamCount,
              updatedAt: snap.updatedAt,
            }),
          );
        } catch {
          // ignore
        }
      }
      return;
    }

    if (data.type === 'donations') {
      ws.serializeAttachment({
        ...att,
        subscribeDonations: Boolean(data.subscribe),
      });
      return;
    }

    if (data.type === 'typing') {
      const toUserId = typeof data.toUserId === 'string' ? data.toUserId.trim() : '';
      if (!toUserId || toUserId === userId) return;
      const payloadStr = JSON.stringify({
        type: 'typing',
        fromUserId: userId,
        toUserId,
        isTyping: Boolean(data.isTyping),
      });
      for (const targetWs of this.ctx.getWebSockets(`user:${toUserId}`)) {
        try {
          targetWs.send(payloadStr);
        } catch {
          // ignore stale socket
        }
      }
    }
  }

  async webSocketClose(ws, code, reason) {
    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
    if (att?.trackPresence) {
      this.broadcastPresence(ws);
    }
    if (att?.activeQuiz?.id) {
      const snapshot = await this.maybeFlushLiveCountsToKv(true, ws);
      await this.purgeEdgeLiveCountsCache();
      this.broadcastLiveQuizCounts(snapshot, ws);
    }
  }

  async webSocketError(ws) {
    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // ignore
    }
    if (att?.trackPresence) {
      this.broadcastPresence(ws);
    }
    if (att?.activeQuiz?.id) {
      const snapshot = await this.maybeFlushLiveCountsToKv(true, ws);
      await this.purgeEdgeLiveCountsCache();
      this.broadcastLiveQuizCounts(snapshot, ws);
    }
  }
}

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

async function deleteVectorsByIds(env, ids) {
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

async function syncVectorForQuiz(env, quizId, removedQuestionIds = []) {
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

async function syncVectorForStudyNote(env, noteId) {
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

async function handleAdminVectorizeSync(request, env) {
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

async function handleSemanticSearch(request, env, ctx, url) {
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

async function handleSemanticRecommend(request, env) {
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

// ============================================================================
// 8. PHASE 3: PRE-BUILT ADMIN METRICS & WEEKLY LEADERBOARD SNAPSHOTS
// ============================================================================

async function computeAdminMetricsSummaryFromD1(env) {
  const thirtyMinAgoIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const [profRes, donRes, draftRes, countRow, repOpenRow, repTotalRow] = await Promise.all([
    env.DB.prepare(
      'SELECT id, created_at, last_seen_at FROM profiles ORDER BY created_at DESC LIMIT 5000',
    ).all(),
    env.DB.prepare(
      'SELECT amount, status, created_at FROM donations ORDER BY created_at DESC LIMIT 1000',
    ).all(),
    env.DB.prepare(
      'SELECT user_id, updated_at FROM quiz_drafts WHERE updated_at >= ? ORDER BY updated_at DESC LIMIT 500',
    )
      .bind(thirtyMinAgoIso)
      .all(),
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM quiz_drafts WHERE updated_at >= ?')
      .bind(thirtyMinAgoIso)
      .first(),
    env.DB.prepare("SELECT COUNT(*) AS cnt FROM question_reports WHERE status = 'open'").first(),
    env.DB.prepare('SELECT COUNT(*) AS cnt FROM question_reports').first(),
  ]);

  const drafts = draftRes?.results ?? [];
  return {
    generatedAt: new Date().toISOString(),
    profiles: profRes?.results ?? [],
    donations: (donRes?.results ?? []).map((d) => ({
      amount: Number(d.amount ?? 0),
      status: d.status || 'pending',
      created_at: d.created_at,
    })),
    activeDraftsCount: Number(countRow?.cnt ?? drafts.length),
    activeDrafts: drafts,
    reportsSummary: {
      openCount: Number(repOpenRow?.cnt ?? 0),
      totalCount: Number(repTotalRow?.cnt ?? 0),
    },
  };
}

async function rebuildR2AdminMetricsSummary(env) {
  if (!env?.DB || !env?.R2_CDN) return null;
  const summary = await computeAdminMetricsSummaryFromD1(env);
  await env.R2_CDN.put('catalog/admin-metrics-summary.json', JSON.stringify(summary), {
    httpMetadata: {
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=60, s-maxage=300',
    },
  });
  return {
    profilesCount: summary.profiles.length,
    donationsCount: summary.donations.length,
    activeDraftsCount: summary.activeDraftsCount,
  };
}

function getVietnamWeekRange(targetWeekOffset = -1) {
  const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const vnNow = new Date(nowMs + VN_OFFSET_MS);
  const y = vnNow.getUTCFullYear();
  const m = vnNow.getUTCMonth();
  const d = vnNow.getUTCDate();
  const dow = vnNow.getUTCDay();
  const diffToMonday = dow === 0 ? 6 : dow - 1;
  const currentWeekMondayMs = Date.UTC(y, m, d - diffToMonday) - VN_OFFSET_MS;
  const startMs = currentWeekMondayMs + targetWeekOffset * 7 * 24 * 60 * 60 * 1000;
  const endMs = startMs + 7 * 24 * 60 * 60 * 1000;

  const vnStart = new Date(startMs + VN_OFFSET_MS);
  const vnEndInclusive = new Date(endMs - 1 + VN_OFFSET_MS);
  const vnThu = new Date(startMs + VN_OFFSET_MS + 3 * 24 * 60 * 60 * 1000);
  const isoYear = vnThu.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7;
  const week1MondayUtc = Date.UTC(isoYear, 0, 4 - (jan4Dow - 1));
  const thuUtcMidnight = Date.UTC(vnThu.getUTCFullYear(), vnThu.getUTCMonth(), vnThu.getUTCDate());
  const weekNum = Math.floor((thuUtcMidnight - week1MondayUtc) / (7 * 24 * 60 * 60 * 1000)) + 1;
  const weekKey = `${isoYear}-W${String(weekNum).padStart(2, '0')}`;

  const fmtDay = (dt) =>
    `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
  const label = `${fmtDay(vnStart)} – ${fmtDay(vnEndInclusive)}/${vnEndInclusive.getUTCFullYear()}`;

  return {
    weekKey,
    label,
    periodStartIso: new Date(startMs).toISOString(),
    periodEndIso: new Date(endMs).toISOString(),
    startMs,
    endMs,
  };
}

function computeQuizWeightFromSummary(summaryRaw, questionCount) {
  let summary = summaryRaw;
  if (typeof summary === 'string') {
    try {
      summary = JSON.parse(summary);
    } catch {
      summary = null;
    }
  }
  if (!summary || typeof summary !== 'object') {
    return Number(questionCount ?? 0);
  }
  let weight = 0;
  let counted = 0;
  for (const [qType, cntRaw] of Object.entries(summary)) {
    const cnt = Number(cntRaw ?? 0);
    if (!Number.isFinite(cnt) || cnt <= 0) continue;
    counted += cnt;
    weight += cnt * (qType === 'true_false' ? 4 : 1);
  }
  return counted > 0 ? weight : Number(questionCount ?? 0);
}

async function captureWeeklyLeaderboardSnapshot(
  env,
  { targetWeekOffset = -1, sendNotifications = true } = {},
  ctx = null,
) {
  if (!env?.DB) throw new Error('D1 binding missing');

  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS leaderboard_weekly_snapshots (
       week_key TEXT PRIMARY KEY,
       period_start TEXT NOT NULL,
       period_end TEXT NOT NULL,
       top_learners_json TEXT NOT NULL DEFAULT '[]',
       top_creators_json TEXT NOT NULL DEFAULT '[]',
       total_attempts INTEGER NOT NULL DEFAULT 0,
       created_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`,
  ).run();

  const { weekKey, label, periodStartIso, periodEndIso } = getVietnamWeekRange(targetWeekOffset);

  const existingSnap = await env.DB.prepare(
    'SELECT week_key FROM leaderboard_weekly_snapshots WHERE week_key = ? LIMIT 1',
  )
    .bind(weekKey)
    .first();

  const [{ results: publicQuizRows }, { results: attemptRows }] = await Promise.all([
    env.DB.prepare(
      "SELECT id, course_id, author_id, visibility, question_count, question_types_summary FROM quizzes WHERE visibility = 'public'",
    ).all(),
    env.DB.prepare(
      `SELECT a.id, a.quiz_id, a.user_id, a.mode, a.score, a.correct_count,
              a.total_questions, a.duration_seconds, a.completed_at,
              q.course_id AS q_course_id, q.author_id AS q_author_id
       FROM attempts a
       INNER JOIN quizzes q ON q.id = a.quiz_id
       WHERE q.visibility = 'public'
         AND a.mode IN ('exam', 'study')
         AND a.completed_at >= ? AND a.completed_at < ?`,
    )
      .bind(periodStartIso, periodEndIso)
      .all(),
  ]);

  const quizMetaMap = new Map();
  const quizzesNeedingWeights = [];
  for (const q of publicQuizRows ?? []) {
    const qCount = Number(q.question_count ?? 0);
    const weight = computeQuizWeightFromSummary(q.question_types_summary, qCount);
    quizMetaMap.set(q.id, {
      id: q.id,
      course_id: q.course_id || null,
      author_id: q.author_id || null,
      questionCount: qCount,
      totalWeight: weight,
    });
    if (qCount === 0 || weight === 0) {
      quizzesNeedingWeights.push(q.id);
    }
  }

  for (let i = 0; i < quizzesNeedingWeights.length; i += 80) {
    const chunk = quizzesNeedingWeights.slice(i, i + 80);
    const ph = chunk.map(() => '?').join(',');
    const { results: qRows } = await env.DB.prepare(
      `SELECT quiz_id, question_type FROM questions WHERE quiz_id IN (${ph})`,
    )
      .bind(...chunk)
      .all();
    const acc = new Map();
    for (const qr of qRows ?? []) {
      const cur = acc.get(qr.quiz_id) ?? { count: 0, weight: 0 };
      cur.count += 1;
      cur.weight += qr.question_type === 'true_false' ? 4 : 1;
      acc.set(qr.quiz_id, cur);
    }
    for (const [qid, vals] of acc.entries()) {
      const meta = quizMetaMap.get(qid);
      if (meta) {
        meta.questionCount = vals.count;
        meta.totalWeight = vals.weight;
      }
    }
  }

  // 1. Learners aggregation (matching LeaderboardPage.tsx formula)
  const bestByUserQuiz = new Map();
  for (const row of attemptRows ?? []) {
    if (row.mode === 'mistakes' || !row.user_id) continue;
    const qMeta = quizMetaMap.get(row.quiz_id);
    if (!qMeta) continue;
    const expectedCount = qMeta.questionCount;
    if (expectedCount > 0 && expectedCount < 10) continue;
    if (expectedCount > 0 && (Number(row.total_questions) || 0) < expectedCount) continue;

    const key = `${row.user_id}::${row.quiz_id}`;
    const score = Number(row.score) || 0;
    const correct = Number(row.correct_count) || 0;
    const duration = Number(row.duration_seconds) || 0;
    const attemptMode = row.mode || 'exam';

    const existing = bestByUserQuiz.get(key);
    if (!existing) {
      bestByUserQuiz.set(key, {
        quizId: row.quiz_id,
        userId: row.user_id,
        bestScore: score,
        bestCorrectCount: correct,
        bestDuration: duration,
        bestMode: attemptMode,
      });
    } else {
      const isBetter =
        score > existing.bestScore ||
        (score === existing.bestScore && correct > existing.bestCorrectCount) ||
        (score === existing.bestScore &&
          correct === existing.bestCorrectCount &&
          duration < existing.bestDuration) ||
        (score === existing.bestScore &&
          correct === existing.bestCorrectCount &&
          duration === existing.bestDuration &&
          attemptMode === 'exam' &&
          existing.bestMode !== 'exam');
      if (isBetter) {
        bestByUserQuiz.set(key, {
          quizId: row.quiz_id,
          userId: row.user_id,
          bestScore: score,
          bestCorrectCount: correct,
          bestDuration: duration,
          bestMode: attemptMode,
        });
      }
    }
  }

  const perUser = new Map();
  for (const item of bestByUserQuiz.values()) {
    const qMeta = quizMetaMap.get(item.quizId);
    const quizTotalWeight = qMeta?.totalWeight ?? 0;
    const weightedCorrect =
      quizTotalWeight > 0 ? (item.bestScore / 10) * quizTotalWeight : item.bestCorrectCount;
    const modeMultiplier = item.bestMode === 'study' ? 0.75 : 1;
    const xp = Math.round(item.bestScore * weightedCorrect * 10 * modeMultiplier);

    const agg = perUser.get(item.userId) ?? {
      userId: item.userId,
      quizzesCompleted: 0,
      scoreSum: 0,
      totalXp: 0,
    };
    agg.quizzesCompleted += 1;
    agg.scoreSum += item.bestScore;
    agg.totalXp += xp;
    perUser.set(item.userId, agg);
  }

  const topLearnersRaw = Array.from(perUser.values())
    .map((u) => ({
      userId: u.userId,
      quizzesCompleted: u.quizzesCompleted,
      avgScore: u.quizzesCompleted > 0 ? Number((u.scoreSum / u.quizzesCompleted).toFixed(2)) : 0,
      totalXp: u.totalXp,
    }))
    .filter((entry) => entry.avgScore >= 4)
    .sort((a, b) => {
      if (b.totalXp !== a.totalXp) return b.totalXp - a.totalXp;
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
      return b.quizzesCompleted - a.quizzesCompleted;
    })
    .slice(0, 100);

  // 2. Creators aggregation (matching buildCreatorLeaderboard)
  const perAuthor = new Map();
  for (const q of quizMetaMap.values()) {
    if (!q.author_id) continue;
    const agg = perAuthor.get(q.author_id) ?? {
      authorId: q.author_id,
      publicQuizzesCount: 0,
      otherLearners: new Set(),
      otherAttemptsCount: 0,
    };
    agg.publicQuizzesCount += 1;
    perAuthor.set(q.author_id, agg);
  }

  for (const row of attemptRows ?? []) {
    const qMeta = quizMetaMap.get(row.quiz_id);
    const authorId = qMeta?.author_id ?? row.q_author_id;
    if (!authorId || !row.user_id || row.user_id === authorId) continue;
    const agg = perAuthor.get(authorId) ?? {
      authorId,
      publicQuizzesCount: 1,
      otherLearners: new Set(),
      otherAttemptsCount: 0,
    };
    agg.otherAttemptsCount += 1;
    agg.otherLearners.add(row.user_id);
    perAuthor.set(authorId, agg);
  }

  const topCreatorsRaw = Array.from(perAuthor.values())
    .filter((u) => u.otherAttemptsCount > 0)
    .map((u) => ({
      authorId: u.authorId,
      publicQuizzesCount: u.publicQuizzesCount,
      uniqueLearnersCount: u.otherLearners.size,
      otherAttemptsCount: u.otherAttemptsCount,
    }))
    .sort((a, b) => {
      if (b.otherAttemptsCount !== a.otherAttemptsCount) {
        return b.otherAttemptsCount - a.otherAttemptsCount;
      }
      if (b.uniqueLearnersCount !== a.uniqueLearnersCount) {
        return b.uniqueLearnersCount - a.uniqueLearnersCount;
      }
      return b.publicQuizzesCount - a.publicQuizzesCount;
    })
    .slice(0, 50);

  // Enrich display profiles for all snapshot entries
  const profileIds = Array.from(
    new Set([
      ...topLearnersRaw.map((l) => l.userId),
      ...topCreatorsRaw.map((c) => c.authorId),
    ]),
  );
  const profilesMap = new Map();
  for (let i = 0; i < profileIds.length; i += 80) {
    const chunk = profileIds.slice(i, i + 80);
    const ph = chunk.map(() => '?').join(',');
    const { results: pRows } = await env.DB.prepare(
      `SELECT id, full_name, avatar_url, student_class, faculty, school, equipped_badge_id
       FROM profiles WHERE id IN (${ph})`,
    )
      .bind(...chunk)
      .all();
    for (const p of pRows ?? []) {
      if (p?.id) profilesMap.set(p.id, p);
    }
  }
  const missingPids = profileIds.filter((pid) => !profilesMap.has(pid));
  for (let i = 0; i < missingPids.length; i += 80) {
    const chunk = missingPids.slice(i, i + 80);
    const ph = chunk.map(() => '?').join(',');
    const { results: pubRows } = await env.DB.prepare(
      `SELECT id, full_name, avatar_url, student_class, school
       FROM profiles_public WHERE id IN (${ph})`,
    )
      .bind(...chunk)
      .all();
    for (const p of pubRows ?? []) {
      if (p?.id && !profilesMap.has(p.id)) {
        profilesMap.set(p.id, { ...p, faculty: '', equipped_badge_id: null });
      }
    }
  }

  const pickProfileMeta = (uid) => {
    const p = profilesMap.get(uid);
    return {
      full_name: p?.full_name || 'Thành viên HNUE',
      avatar_url: p?.avatar_url || '',
      student_class: p?.student_class || '',
      faculty: p?.faculty || '',
      school: p?.school || '',
      equipped_badge_id: p?.equipped_badge_id || null,
    };
  };

  const topLearners = topLearnersRaw.map((l, idx) => ({
    rank: idx + 1,
    ...l,
    ...pickProfileMeta(l.userId),
  }));
  const topCreators = topCreatorsRaw.map((c, idx) => ({
    rank: idx + 1,
    ...c,
    ...pickProfileMeta(c.authorId),
  }));
  const totalAttempts = (attemptRows ?? []).length;
  const createdAt = new Date().toISOString();

  await env.DB.prepare(
    `INSERT OR REPLACE INTO leaderboard_weekly_snapshots (
       week_key, period_start, period_end, top_learners_json, top_creators_json, total_attempts, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      weekKey,
      periodStartIso,
      periodEndIso,
      JSON.stringify(topLearners),
      JSON.stringify(topCreators),
      totalAttempts,
      createdAt,
    )
    .run();

  // Export 12 most recent snapshots to R2 CDN
  if (env.R2_CDN) {
    const { results: snapRows } = await env.DB.prepare(
      'SELECT * FROM leaderboard_weekly_snapshots ORDER BY period_start DESC LIMIT 12',
    ).all();
    const snapshots = (snapRows ?? []).map((row) => {
      let top_learners = [];
      let top_creators = [];
      try {
        top_learners = JSON.parse(row.top_learners_json || '[]');
      } catch {
        top_learners = [];
      }
      try {
        top_creators = JSON.parse(row.top_creators_json || '[]');
      } catch {
        top_creators = [];
      }
      const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
      const sMs = new Date(row.period_start).getTime();
      const eMs = new Date(row.period_end).getTime();
      const sVn = new Date(sMs + VN_OFFSET_MS);
      const eVn = new Date(eMs - 1 + VN_OFFSET_MS);
      const fmt = (dt) =>
        `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      return {
        week_key: row.week_key,
        week_label: `${fmt(sVn)} – ${fmt(eVn)}/${eVn.getUTCFullYear()}`,
        period_start: row.period_start,
        period_end: row.period_end,
        total_attempts: Number(row.total_attempts ?? 0),
        top_learners: Array.isArray(top_learners) ? top_learners : [],
        top_creators: Array.isArray(top_creators) ? top_creators : [],
        created_at: row.created_at,
      };
    });

    await env.R2_CDN.put(
      'catalog/leaderboard-snapshots.json',
      JSON.stringify({ generatedAt: new Date().toISOString(), snapshots }),
      {
        httpMetadata: {
          contentType: 'application/json; charset=utf-8',
          cacheControl: 'public, max-age=60, s-maxage=300',
        },
      },
    );
  }

  // Send weekly_leaderboard_award notifications ONLY on first capture for this weekKey
  let notificationsSent = 0;
  if (!existingSnap && sendNotifications) {
    const notifyTasks = [];
    for (const learner of topLearners.slice(0, 5)) {
      notifyTasks.push(
        insertD1Notification(
          env,
          {
            targetUserId: learner.userId,
            type: 'weekly_leaderboard_award',
            metadata: {
              week_key: weekKey,
              week_label: label,
              category: 'learner',
              rank: learner.rank,
              total_xp: learner.totalXp,
              shield_bonus: 1,
            },
          },
          ctx,
        ),
      );
      notificationsSent += 1;
    }
    for (const creator of topCreators.slice(0, 3)) {
      notifyTasks.push(
        insertD1Notification(
          env,
          {
            targetUserId: creator.authorId,
            type: 'weekly_leaderboard_award',
            metadata: {
              week_key: weekKey,
              week_label: label,
              category: 'creator',
              rank: creator.rank,
              other_attempts_count: creator.otherAttemptsCount,
              unique_learners_count: creator.uniqueLearnersCount,
            },
          },
          ctx,
        ),
      );
      notificationsSent += 1;
    }
    await Promise.all(notifyTasks);
  }

  return {
    week_key: weekKey,
    week_label: label,
    period_start: periodStartIso,
    period_end: periodEndIso,
    total_attempts: totalAttempts,
    learners_count: topLearners.length,
    creators_count: topCreators.length,
    already_existed: Boolean(existingSnap),
    notificationsSent,
  };
}

// ============================================================================
// 9. PHASE 6: ARENA LIVE ROOM DURABLE OBJECT (QuizRoomDO - Hibernation API)
// ============================================================================

function arenaNormalizeShortAnswer(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(',', '.');
}

function arenaShortAnswerMatch(userInput, acceptedList) {
  const norm = arenaNormalizeShortAnswer(userInput);
  if (!norm) return false;
  for (const acc of acceptedList) {
    const normAcc = arenaNormalizeShortAnswer(acc);
    if (!normAcc) continue;
    if (norm === normAcc) return true;
    const uNum = Number(norm);
    const aNum = Number(normAcc);
    if (Number.isFinite(uNum) && Number.isFinite(aNum) && Math.abs(uNum - aNum) <= 1e-6) {
      return true;
    }
  }
  return false;
}

function arenaTrueFalseRatioByCount(matched) {
  if (matched >= 4) return 1;
  if (matched === 3) return 0.5;
  if (matched === 2) return 0.25;
  if (matched === 1) return 0.1;
  return 0;
}

function evaluateArenaQuestionResponse(question, response) {
  const qType = String(question?.question_type || 'mcq');
  const resp = response && typeof response === 'object' ? response : {};

  if (qType === 'true_false') {
    const expected = Array.isArray(question.tf_answers)
      ? question.tf_answers.map((v) => Boolean(v))
      : [];
    const totalSub = expected.length;
    const picked = Array.isArray(resp.tfSelected) ? resp.tfSelected : [];
    let matched = 0;
    let answered = 0;
    for (let i = 0; i < totalSub; i += 1) {
      const val = picked[i];
      if (val === true || val === false) {
        answered += 1;
        if (val === expected[i]) matched += 1;
      }
    }
    const earnedRatio =
      totalSub === 4
        ? arenaTrueFalseRatioByCount(matched)
        : totalSub > 0
          ? Number((matched / totalSub).toFixed(4))
          : 0;
    return {
      questionType: 'true_false',
      earnedRatio,
      isFullyCorrect: totalSub > 0 && matched === totalSub,
      isAnswered: answered > 0,
    };
  }

  if (qType === 'short_answer') {
    const accepted = Array.isArray(question.short_answers) ? question.short_answers : [];
    const text = String(resp.shortAnswerText ?? '').trim();
    const isRight = text.length > 0 && arenaShortAnswerMatch(text, accepted);
    return {
      questionType: 'short_answer',
      earnedRatio: isRight ? 1 : 0,
      isFullyCorrect: isRight,
      isAnswered: text.length > 0,
    };
  }

  if (qType === 'multi_select') {
    const expected = Array.isArray(question.correct_indices)
      ? Array.from(new Set(question.correct_indices.map((n) => Number(n)).filter(Number.isInteger)))
      : [];
    const pickedSet = new Set(
      (Array.isArray(resp.selectedIndices) ? resp.selectedIndices : [])
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0),
    );
    const isRight =
      expected.length > 0 &&
      pickedSet.size === expected.length &&
      expected.every((idx) => pickedSet.has(idx));
    return {
      questionType: 'multi_select',
      earnedRatio: isRight ? 1 : 0,
      isFullyCorrect: isRight,
      isAnswered: pickedSet.size > 0,
    };
  }

  if (qType === 'dropdown_match') {
    const items = Array.isArray(question.match_items) ? question.match_items : [];
    const totalSub = items.length;
    const rawMap = resp.matchAnswers;
    let matched = 0;
    let answered = 0;
    for (let i = 0; i < totalSub; i += 1) {
      const item = items[i] || {};
      const pickedRaw = Array.isArray(rawMap)
        ? rawMap[i]
        : rawMap && typeof rawMap === 'object'
          ? rawMap[String(i)] ?? rawMap[item.label]
          : '';
      const picked = String(pickedRaw ?? '').trim();
      if (picked.length > 0) {
        answered += 1;
        if (picked === String(item.answer ?? '').trim()) matched += 1;
      }
    }
    const isRight = totalSub > 0 && matched === totalSub && answered === totalSub;
    return {
      questionType: 'dropdown_match',
      earnedRatio: isRight ? 1 : 0,
      isFullyCorrect: isRight,
      isAnswered: answered > 0,
    };
  }

  const sel = resp.selectedIndex;
  const hasPicked = sel !== null && sel !== undefined && Number.isInteger(Number(sel)) && Number(sel) >= 0;
  const isRight = hasPicked && Number(sel) === Number(question.correct_index ?? 0);
  return {
    questionType: 'mcq',
    earnedRatio: isRight ? 1 : 0,
    isFullyCorrect: isRight,
    isAnswered: hasPicked,
  };
}

function shuffleArenaQuestionOptions(q) {
  const qType = String(q?.question_type || 'mcq');
  const opts = Array.isArray(q?.options) ? [...q.options] : [];
  if ((qType !== 'mcq' && qType !== 'multi_select') || opts.length <= 1) {
    return q;
  }

  const n = opts.length;
  const order = Array.from({ length: n }, (_, i) => i);
  const rand = new Uint32Array(n);
  crypto.getRandomValues(rand);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = rand[i] % (i + 1);
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }

  const oldToNew = new Map();
  const shuffledOptions = order.map((oldIdx, newIdx) => {
    oldToNew.set(oldIdx, newIdx);
    return opts[oldIdx];
  });

  const nextQuestion = {
    ...q,
    options: shuffledOptions,
  };

  if (qType === 'mcq') {
    const oldCorrect = Number(q.correct_index ?? 0);
    nextQuestion.correct_index = oldToNew.get(oldCorrect) ?? 0;
  } else if (qType === 'multi_select') {
    const oldIndices = Array.isArray(q.correct_indices) ? q.correct_indices : [];
    nextQuestion.correct_indices = Array.from(
      new Set(
        oldIndices
          .map((oldIdx) => oldToNew.get(Number(oldIdx)))
          .filter((val) => Number.isInteger(val)),
      ),
    ).sort((a, b) => a - b);
  }

  return nextQuestion;
}

function computeArenaRaceScore(allMyAns, questionCount, timing = null) {
  const n = Math.max(1, Number(questionCount) || 1);
  const perQ = 10000 / n;
  let scoreSum = 0;
  let correctCount = 0;
  let answeredCount = 0;

  for (const a of Object.values(allMyAns || {})) {
    if (!a || typeof a !== 'object') continue;
    const answered = a.isAnswered !== undefined ? Boolean(a.isAnswered) : true;
    if (!answered) continue;
    answeredCount += 1;
    const ratio = Number(a.earnedRatio || 0);
    if (ratio > 0) {
      const mult = a.doubleApplied ? 2 : 1;
      scoreSum += perQ * ratio * mult;
    } else if (!a.forgiven) {
      scoreSum -= perQ * 0.25;
    }
    if (a.isFullyCorrect) correctCount += 1;
  }

  const baseScore = Math.round(scoreSum);
  let speedBonus = 0;
  if (timing && baseScore > 0 && timing.finishedAtMs) {
    const totalDur = Math.max(1000, timing.raceEndsAtMs - timing.raceStartedAtMs);
    const remainingRatio = Math.max(
      0,
      Math.min(1, (timing.raceEndsAtMs - timing.finishedAtMs) / totalDur),
    );
    speedBonus = Math.round(
      remainingRatio * 1000 * Math.min(1, Math.max(0, scoreSum / 10000)),
    );
  }

  return {
    answeredCount,
    correctCount,
    baseScore,
    score: baseScore + speedBonus,
  };
}

function stripArenaQuestion(q, includeSecrets = false) {
  if (!q) return null;
  const matchItems = Array.isArray(q.match_items) ? q.match_items : [];
  const tfList = Array.isArray(q.tf_answers) ? q.tf_answers : [];
  const base = {
    index: q.index,
    id: q.id,
    question_type: q.question_type || 'mcq',
    passage: q.passage || '',
    content: q.content || '',
    options: Array.isArray(q.options) ? q.options : [],
    tf_count: tfList.length,
    match_prompts: matchItems.map((m, idx) => ({
      key: String(idx),
      label: String(m?.label || `Ý ${idx + 1}`),
    })),
    match_choices: Array.from(
      new Set(matchItems.map((m) => String(m?.answer || '').trim()).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, 'vi')),
    image_url: q.image_url || null,
    difficulty: q.difficulty || 'medium',
  };
  if (includeSecrets) {
    return {
      ...base,
      correct_index: Number(q.correct_index ?? 0),
      correct_indices: Array.isArray(q.correct_indices) ? q.correct_indices : [],
      tf_answers: tfList,
      short_answers: Array.isArray(q.short_answers) ? q.short_answers : [],
      match_items: matchItems,
      explanation: q.explanation || '',
    };
  }
  return base;
}

const ARENA_POWER_UP_DEFS = [
  { type: 'double_points', kind: 'buff', label: 'Nhân Đôi Điểm', weight: 16 },
  { type: 'fifty_fifty', kind: 'buff', label: 'Loại Bỏ 50/50', weight: 16 },
  { type: 'streak_saver', kind: 'buff', label: 'Bảo Vệ Chuỗi', weight: 14 },
  { type: 'mirror_shield', kind: 'buff', label: 'Khiên Phản Đòn', weight: 14 },
  { type: 'freeze', kind: 'attack', label: 'Đóng Băng', weight: 14 },
  { type: 'ink_blur', kind: 'attack', label: 'Mực Mù', weight: 14 },
  { type: 'steal_points', kind: 'attack', label: 'Cướp Điểm', weight: 12 },
];

function drawRandomArenaPowerUp() {
  const totalWeight = ARENA_POWER_UP_DEFS.reduce((acc, item) => acc + item.weight, 0);
  const randArr = new Uint32Array(1);
  crypto.getRandomValues(randArr);
  let pick = randArr[0] % Math.max(1, totalWeight);
  for (const def of ARENA_POWER_UP_DEFS) {
    if (pick < def.weight) return def;
    pick -= def.weight;
  }
  return ARENA_POWER_UP_DEFS[0];
}

let arenaPublicTableReady = false;

async function ensureArenaPublicRoomsTable(env) {
  if (!env?.DB || arenaPublicTableReady) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS arena_public_rooms (
       room_code TEXT PRIMARY KEY,
       quiz_id TEXT NOT NULL,
       quiz_title TEXT NOT NULL,
       course_code TEXT NOT NULL DEFAULT '',
       course_name TEXT NOT NULL DEFAULT '',
       study_track TEXT NOT NULL DEFAULT 'university',
       host_name TEXT NOT NULL DEFAULT 'Chủ phòng',
       mode TEXT NOT NULL DEFAULT 'kahoot',
       status TEXT NOT NULL DEFAULT 'lobby',
       current_index INTEGER NOT NULL DEFAULT 0,
       question_count INTEGER NOT NULL DEFAULT 0,
       player_count INTEGER NOT NULL DEFAULT 0,
       guest_allowed INTEGER NOT NULL DEFAULT 1,
       allow_late_join INTEGER NOT NULL DEFAULT 1,
       enable_power_ups INTEGER NOT NULL DEFAULT 1,
       question_ends_at_ms INTEGER NOT NULL DEFAULT 0,
       race_ends_at_ms INTEGER NOT NULL DEFAULT 0,
       updated_at_ms INTEGER NOT NULL DEFAULT 0
     )`,
  ).run();
  await env.DB.prepare(
    'ALTER TABLE arena_public_rooms ADD COLUMN enable_power_ups INTEGER NOT NULL DEFAULT 1',
  )
    .run()
    .catch(() => {});
  await env.DB.prepare(
    "ALTER TABLE arena_public_rooms ADD COLUMN study_track TEXT NOT NULL DEFAULT 'university'",
  )
    .run()
    .catch(() => {});
  arenaPublicTableReady = true;
}

async function cleanupExpiredArenaPublicRooms(env) {
  if (!env?.DB) return;
  const cutoffMs = Date.now() - 2 * 60 * 60 * 1000;
  await env.DB.prepare(
    "DELETE FROM arena_public_rooms WHERE status = 'finished' OR updated_at_ms < ?",
  )
    .bind(cutoffMs)
    .run()
    .catch(() => {});
}

async function deletePublicArenaRoomFromD1(env, roomCode) {
  if (!env?.DB || !roomCode) return;
  try {
    await ensureArenaPublicRoomsTable(env);
    await env.DB.prepare('DELETE FROM arena_public_rooms WHERE room_code = ?')
      .bind(String(roomCode).toUpperCase())
      .run();
  } catch {
    // non-fatal directory cleanup
  }
}

async function syncPublicArenaRoomToD1(env, meta, playerCount = 0) {
  if (!env?.DB || !meta?.roomCode) return;
  try {
    await ensureArenaPublicRoomsTable(env);
    if (
      meta.visibility !== 'public' ||
      meta.status === 'finished' ||
      (meta.cleanupAtMs && Date.now() >= meta.cleanupAtMs)
    ) {
      await env.DB.prepare('DELETE FROM arena_public_rooms WHERE room_code = ?')
        .bind(String(meta.roomCode).toUpperCase())
        .run();
      return;
    }
    const resolvedTrack =
      meta.studyTrack === 'thpt' ||
      String(meta.courseCode || '').trim().toUpperCase().startsWith('THPT-')
        ? 'thpt'
        : 'university';
    await env.DB.prepare(
      `INSERT OR REPLACE INTO arena_public_rooms (
         room_code, quiz_id, quiz_title, course_code, course_name, study_track, host_name,
         mode, status, current_index, question_count, player_count,
         guest_allowed, allow_late_join, enable_power_ups,
         question_ends_at_ms, race_ends_at_ms, updated_at_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        String(meta.roomCode).toUpperCase(),
        String(meta.quizId || ''),
        String(meta.quizTitle || 'Đấu Trường HNUE Quiz'),
        String(meta.courseCode || ''),
        String(meta.courseName || ''),
        resolvedTrack,
        String(meta.hostName || 'Chủ phòng'),
        meta.mode === 'race' ? 'race' : 'kahoot',
        String(meta.status || 'lobby'),
        Number(meta.currentIndex ?? 0),
        Number(meta.questionCount ?? 0),
        Math.max(0, Number(playerCount ?? 0)),
        meta.guestAllowed !== false ? 1 : 0,
        meta.allowLateJoin !== false ? 1 : 0,
        meta.enablePowerUps !== false ? 1 : 0,
        Number(meta.questionEndsAtMs ?? 0),
        Number(meta.raceEndsAtMs ?? 0),
        Date.now(),
      )
      .run();
  } catch {
    // non-fatal directory sync
  }
}

export class QuizRoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.tablesReady = false;
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  ensureTables() {
    if (this.tablesReady) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS arena_kv (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS arena_questions (
        idx INTEGER PRIMARY KEY,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS arena_players (
        pid TEXT PRIMARY KEY,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS arena_answers (
        q_idx INTEGER NOT NULL,
        pid TEXT NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (q_idx, pid)
      );
    `);
    this.tablesReady = true;
  }

  getMeta() {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec("SELECT v FROM arena_kv WHERE k = 'meta' LIMIT 1")
      .toArray();
    if (!rows || rows.length === 0) return null;
    try {
      const meta = JSON.parse(String(rows[0].v));
      if (!meta || (meta.cleanupAtMs && Date.now() >= meta.cleanupAtMs)) {
        return null;
      }
      return meta;
    } catch {
      return null;
    }
  }

  saveMeta(meta) {
    this.ensureTables();
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO arena_kv (k, v) VALUES ('meta', ?)",
      JSON.stringify(meta),
    );
  }

  getQuestion(idx) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM arena_questions WHERE idx = ? LIMIT 1', idx)
      .toArray();
    if (!rows || rows.length === 0) return null;
    try {
      return JSON.parse(String(rows[0].payload));
    } catch {
      return null;
    }
  }

  getAllQuestions() {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM arena_questions ORDER BY idx ASC')
      .toArray();
    const list = [];
    for (const r of rows) {
      try {
        list.push(JSON.parse(String(r.payload)));
      } catch {
        // skip corrupted row
      }
    }
    return list;
  }

  getPlayer(pid) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM arena_players WHERE pid = ? LIMIT 1', pid)
      .toArray();
    if (!rows || rows.length === 0) return null;
    try {
      return JSON.parse(String(rows[0].payload));
    } catch {
      return null;
    }
  }

  savePlayer(player) {
    this.ensureTables();
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO arena_players (pid, payload) VALUES (?, ?)',
      player.id,
      JSON.stringify(player),
    );
  }

  getAllPlayers() {
    this.ensureTables();
    const rows = this.ctx.storage.sql.exec('SELECT payload FROM arena_players').toArray();
    const list = [];
    for (const r of rows) {
      try {
        list.push(JSON.parse(String(r.payload)));
      } catch {
        // ignore
      }
    }
    return list;
  }

  getConnectedPidSet(excludeWs = null) {
    const set = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      let att = null;
      try {
        att = ws.deserializeAttachment();
      } catch {
        att = null;
      }
      if (att?.pid) set.add(String(att.pid));
    }
    return set;
  }

  getAnswersForQuestion(qIdx) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT pid, payload FROM arena_answers WHERE q_idx = ?', qIdx)
      .toArray();
    const map = {};
    for (const r of rows) {
      try {
        map[String(r.pid)] = JSON.parse(String(r.payload));
      } catch {
        // ignore
      }
    }
    return map;
  }

  getAnswer(qIdx, pid) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT payload FROM arena_answers WHERE q_idx = ? AND pid = ? LIMIT 1', qIdx, pid)
      .toArray();
    if (!rows || rows.length === 0) return null;
    try {
      return JSON.parse(String(rows[0].payload));
    } catch {
      return null;
    }
  }

  getPlayerAnswers(pid) {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec('SELECT q_idx, payload FROM arena_answers WHERE pid = ? ORDER BY q_idx ASC', pid)
      .toArray();
    const out = {};
    for (const r of rows) {
      try {
        out[Number(r.q_idx)] = JSON.parse(String(r.payload));
      } catch {
        // ignore
      }
    }
    return out;
  }

  saveAnswer(qIdx, pid, payload) {
    this.ensureTables();
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO arena_answers (q_idx, pid, payload) VALUES (?, ?, ?)',
      qIdx,
      pid,
      JSON.stringify(payload),
    );
  }

  async scheduleNextAlarm(meta) {
    if (!meta) return;
    const candidates = [];
    if (meta.cleanupAtMs > 0) candidates.push(meta.cleanupAtMs);
    if (meta.status === 'question' && meta.questionEndsAtMs > 0) {
      candidates.push(meta.questionEndsAtMs);
    }
    if (meta.status === 'reveal' && meta.revealEndsAtMs > 0) {
      candidates.push(meta.revealEndsAtMs);
    }
    if (meta.status === 'racing' && meta.raceEndsAtMs > 0) {
      candidates.push(meta.raceEndsAtMs);
    }
    const valid = candidates.filter((t) => Number.isFinite(t) && t > 0);
    if (valid.length === 0) return;
    const nextAt = Math.min(...valid);
    await this.ctx.storage.setAlarm(nextAt);
  }

  buildPrivatePowerUpState(player) {
    if (!player) {
      return {
        mysteryBoxes: 0,
        powerUps: [],
        doubleNextActive: false,
        streakSaverActive: false,
        shieldUntilMs: 0,
        bonusScore: 0,
      };
    }
    return {
      mysteryBoxes: Number(player.mysteryBoxes || 0),
      powerUps: Array.isArray(player.powerUps) ? player.powerUps : [],
      doubleNextActive: Boolean(player.doubleNextActive),
      streakSaverActive: Boolean(player.streakSaverActive),
      shieldUntilMs: Number(player.shieldUntilMs || 0),
      bonusScore: Number(player.bonusScore || 0),
    };
  }

  sendToPlayer(pid, payload) {
    if (!pid) return;
    const str = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets(`pid:${pid}`)) {
      try {
        ws.send(str);
      } catch {
        // ignore closed socket
      }
    }
  }

  sendPrivatePowerUpState(pid) {
    const player = this.getPlayer(pid);
    if (!player) return;
    this.sendToPlayer(pid, {
      type: 'arena_my_powerups',
      ...this.buildPrivatePowerUpState(player),
    });
  }

  buildRankedPlayers(connectedSet) {
    const players = this.getAllPlayers().map((p) => ({
      id: p.id,
      name: p.name,
      avatarUrl: p.avatarUrl || null,
      isGuest: Boolean(p.isGuest),
      isHost: Boolean(p.isHost),
      connected: connectedSet.has(p.id),
      score: Number(p.score || 0),
      bonusScore: Number(p.bonusScore || 0),
      correctCount: Number(p.correctCount || 0),
      answeredCount: Number(p.answeredCount || 0),
      streak: Number(p.streak || 0),
      lastDeltaPoints: Number(p.lastDeltaPoints || 0),
      lastCorrect: p.lastCorrect ?? null,
      mysteryBoxes: Number(p.mysteryBoxes || 0),
      powerUpCount: Array.isArray(p.powerUps) ? p.powerUps.length : 0,
      doubleNextActive: Boolean(p.doubleNextActive),
      streakSaverActive: Boolean(p.streakSaverActive),
      finishedAtMs: p.finishedAtMs ?? null,
      joinedAtMs: Number(p.joinedAtMs || 0),
    }));
    players.sort((a, b) => {
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      if ((b.correctCount || 0) !== (a.correctCount || 0)) {
        return (b.correctCount || 0) - (a.correctCount || 0);
      }
      const aFin = a.finishedAtMs ?? Number.MAX_SAFE_INTEGER;
      const bFin = b.finishedAtMs ?? Number.MAX_SAFE_INTEGER;
      if (aFin !== bFin) return aFin - bFin;
      return (a.joinedAtMs || 0) - (b.joinedAtMs || 0);
    });
    return players;
  }

  buildPublicState(meta, { includeRaceQuestions = false, excludeWs = null } = {}) {
    const connectedSet = this.getConnectedPidSet(excludeWs);
    const players = this.buildRankedPlayers(connectedSet);

    let currentQuestion = null;
    let lockedPlayerIds = [];
    let roundDistribution = null;

    if (meta.mode === 'kahoot' && (meta.status === 'question' || meta.status === 'reveal')) {
      const q = this.getQuestion(meta.currentIndex);
      currentQuestion = stripArenaQuestion(q, meta.status === 'reveal');
      const roundAns = this.getAnswersForQuestion(meta.currentIndex);
      lockedPlayerIds = Object.keys(roundAns);
      if (meta.status === 'reveal' && q && (q.question_type === 'mcq' || !q.question_type)) {
        const optLen = Array.isArray(q.options) ? q.options.length : 4;
        const counts = new Array(optLen).fill(0);
        for (const ans of Object.values(roundAns)) {
          const sel = Number(ans?.response?.selectedIndex);
          if (Number.isInteger(sel) && sel >= 0 && sel < optLen) {
            counts[sel] += 1;
          }
        }
        roundDistribution = counts;
      }
    }

    let raceQuestions = null;
    if (includeRaceQuestions && meta.mode === 'race' && meta.status === 'racing') {
      raceQuestions = this.getAllQuestions()
        .slice(0, meta.questionCount)
        .map((q) => stripArenaQuestion(q, false));
    }

    let reviewQuestions = null;
    if (meta.status === 'finished') {
      reviewQuestions = this.getAllQuestions()
        .slice(0, meta.questionCount)
        .map((q) => stripArenaQuestion(q, true));
    }

    return {
      roomCode: meta.roomCode,
      status: meta.status,
      mode: meta.mode,
      visibility: meta.visibility === 'public' ? 'public' : 'private',
      quizId: meta.quizId,
      quizTitle: meta.quizTitle,
      courseCode: meta.courseCode,
      courseName: meta.courseName,
      hostId: meta.hostId,
      hostName: meta.hostName,
      hostAvatar: meta.hostAvatar,
      guestAllowed: Boolean(meta.guestAllowed),
      allowLateJoin: meta.allowLateJoin !== false,
      enablePowerUps: meta.enablePowerUps !== false,
      timePerQuestionSec: meta.timePerQuestionSec,
      raceMinutes: meta.raceMinutes,
      questionCount: meta.questionCount,
      totalQuestionCount: meta.totalQuestionCount ?? meta.questionCount,
      questionLimit: meta.questionLimit ?? 0,
      currentIndex: meta.currentIndex,
      questionStartedAtMs: meta.questionStartedAtMs || 0,
      questionEndsAtMs: meta.questionEndsAtMs || 0,
      revealEndsAtMs: meta.revealEndsAtMs || 0,
      raceStartedAtMs: meta.raceStartedAtMs || 0,
      raceEndsAtMs: meta.raceEndsAtMs || 0,
      createdAtMs: meta.createdAtMs,
      serverNowMs: Date.now(),
      players,
      currentQuestion,
      lockedPlayerIds,
      readyPlayerIds: Array.isArray(meta.readyNextPids) ? meta.readyNextPids : [],
      roundDistribution,
      raceQuestions,
      reviewQuestions,
    };
  }

  broadcastEvent(eventObj, excludeWs = null) {
    const str = JSON.stringify(eventObj);
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      try {
        ws.send(str);
      } catch {
        // ignore closed socket
      }
    }
  }

  broadcastState(meta, options = {}) {
    const state = this.buildPublicState(meta, options);
    this.broadcastEvent({ type: 'arena_state', state }, options.excludeWs || null);
  }

  broadcastPlayers(meta, excludeWs = null) {
    const connectedSet = this.getConnectedPidSet(excludeWs);
    const players = this.buildRankedPlayers(connectedSet);
    this.broadcastEvent(
      {
        type: 'arena_players',
        status: meta.status,
        serverNowMs: Date.now(),
        players,
      },
      excludeWs,
    );
  }

  async syncDirectory(meta) {
    if (!meta?.roomCode) return;
    const playerCount = this.getAllPlayers().length;
    await syncPublicArenaRoomToD1(this.env, meta, playerCount);
  }

  async revealKahootRound(meta) {
    if (!meta || meta.mode !== 'kahoot' || meta.status !== 'question') return meta;
    const now = Date.now();
    meta.status = 'reveal';
    meta.questionEndsAtMs = now;
    meta.revealEndsAtMs = now + 12_000;
    meta.readyNextPids = [];

    const roundAns = this.getAnswersForQuestion(meta.currentIndex);
    for (const p of this.getAllPlayers()) {
      if (!roundAns[p.id]) {
        p.lastDeltaPoints = 0;
        p.lastCorrect = null;
        p.streak = 0;
        this.savePlayer(p);
      }
    }

    this.saveMeta(meta);
    await this.scheduleNextAlarm(meta);
    this.ctx.waitUntil(this.syncDirectory(meta));
    this.broadcastState(meta);
    return meta;
  }

  async advanceKahootNextOrFinish(meta) {
    if (!meta || meta.mode !== 'kahoot' || meta.status !== 'reveal') return meta;
    const nextIdx = (meta.currentIndex || 0) + 1;
    if (nextIdx >= meta.questionCount) {
      return await this.finishArena(meta);
    }
    const now = Date.now();
    meta.status = 'question';
    meta.currentIndex = nextIdx;
    meta.questionStartedAtMs = now;
    meta.questionEndsAtMs = now + meta.timePerQuestionSec * 1000;
    meta.revealEndsAtMs = 0;
    meta.readyNextPids = [];
    this.saveMeta(meta);
    await this.scheduleNextAlarm(meta);
    this.ctx.waitUntil(this.syncDirectory(meta));
    this.broadcastState(meta);
    return meta;
  }

  async checkReadyConsensus(meta, excludeWs = null) {
    if (!meta || meta.mode !== 'kahoot' || meta.status !== 'reveal') return false;
    const connectedPids = this.getConnectedPidSet(excludeWs);
    if (connectedPids.size === 0) return false;
    const readySet = new Set(Array.isArray(meta.readyNextPids) ? meta.readyNextPids : []);
    const allReady = Array.from(connectedPids).every((pid) => readySet.has(pid));
    if (allReady) {
      await this.advanceKahootNextOrFinish(meta);
      return true;
    }
    return false;
  }

  async finishArena(meta) {
    if (!meta || meta.status === 'finished') return meta;
    const now = Date.now();
    meta.status = 'finished';
    meta.revealEndsAtMs = 0;
    meta.readyNextPids = [];
    meta.cleanupAtMs = now + 2 * 60 * 60 * 1000;
    this.saveMeta(meta);
    await Promise.all([
      this.scheduleNextAlarm(meta),
      deletePublicArenaRoomFromD1(this.env, meta.roomCode),
    ]);
    this.broadcastState(meta);
    return meta;
  }

  async alarm() {
    this.ensureTables();
    let rawRoomCode = '';
    try {
      const rawRows = this.ctx.storage.sql
        .exec("SELECT v FROM arena_kv WHERE k = 'meta' LIMIT 1")
        .toArray();
      if (rawRows?.[0]?.v) {
        rawRoomCode = String(JSON.parse(String(rawRows[0].v))?.roomCode || '');
      }
    } catch {
      rawRoomCode = '';
    }
    const meta = this.getMeta();
    const now = Date.now();
    if (!meta || (meta.cleanupAtMs && now >= meta.cleanupAtMs)) {
      await deletePublicArenaRoomFromD1(this.env, meta?.roomCode || rawRoomCode);
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(1000, 'Arena room expired');
        } catch {
          // ignore
        }
      }
      try {
        this.ctx.storage.sql.exec('DROP TABLE IF EXISTS arena_kv');
        this.ctx.storage.sql.exec('DROP TABLE IF EXISTS arena_questions');
        this.ctx.storage.sql.exec('DROP TABLE IF EXISTS arena_players');
        this.ctx.storage.sql.exec('DROP TABLE IF EXISTS arena_answers');
      } catch {
        // ignore
      }
      this.tablesReady = false;
      await this.ctx.storage.deleteAll();
      return;
    }

    if (meta.mode === 'kahoot' && meta.status === 'question' && meta.questionEndsAtMs <= now) {
      await this.revealKahootRound(meta);
      return;
    }

    if (
      meta.mode === 'kahoot' &&
      meta.status === 'reveal' &&
      meta.revealEndsAtMs > 0 &&
      meta.revealEndsAtMs <= now
    ) {
      await this.advanceKahootNextOrFinish(meta);
      return;
    }

    if (meta.mode === 'race' && meta.status === 'racing' && meta.raceEndsAtMs <= now) {
      await this.finishArena(meta);
      return;
    }

    await this.scheduleNextAlarm(meta);
  }

  async fetch(request) {
    const reqUrl = new URL(request.url);

    if (reqUrl.pathname === '/init' && request.method === 'POST') {
      const existing = this.getMeta();
      if (existing && existing.status !== 'finished') {
        return new Response(JSON.stringify({ error: 'Room code already active' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }

      const body = await request.json();
      const questions = Array.isArray(body?.questions) ? body.questions : [];
      if (!body?.roomCode || !body?.quizId || questions.length < 3) {
        return new Response(JSON.stringify({ error: 'Invalid room init payload' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }

      this.ensureTables();
      this.ctx.storage.sql.exec('DELETE FROM arena_questions');
      this.ctx.storage.sql.exec('DELETE FROM arena_players');
      this.ctx.storage.sql.exec('DELETE FROM arena_answers');

      for (let i = 0; i < questions.length; i += 1) {
        const q = shuffleArenaQuestionOptions({ ...questions[i], index: i });
        this.ctx.storage.sql.exec(
          'INSERT INTO arena_questions (idx, payload) VALUES (?, ?)',
          i,
          JSON.stringify(q),
        );
      }

      const now = Date.now();
      const totalQuestionCount = questions.length;
      const rawLimit = Math.trunc(Number(body.questionLimit ?? body.maxQuestions ?? 0) || 0);
      const questionLimit = rawLimit >= 3 ? Math.min(rawLimit, totalQuestionCount) : 0;
      const meta = {
        roomCode: String(body.roomCode).toUpperCase(),
        status: 'lobby',
        mode: body.mode === 'race' ? 'race' : 'kahoot',
        visibility: body.visibility === 'public' ? 'public' : 'private',
        studyTrack:
          body.studyTrack === 'thpt' ||
          String(body.courseCode || '').trim().toUpperCase().startsWith('THPT-')
            ? 'thpt'
            : 'university',
        quizId: String(body.quizId),
        quizTitle: String(body.quizTitle || 'Đấu Trường HNUE Quiz'),
        courseCode: String(body.courseCode || ''),
        courseName: String(body.courseName || ''),
        hostId: String(body.hostId),
        hostName: String(body.hostName || 'Chủ phòng'),
        hostAvatar: body.hostAvatar ? String(body.hostAvatar) : null,
        guestAllowed: body.guestAllowed !== false,
        allowLateJoin: body.allowLateJoin !== false,
        enablePowerUps: body.enablePowerUps !== false,
        timePerQuestionSec: Math.min(180, Math.max(5, Number(body.timePerQuestionSec) || 20)),
        raceMinutes: Math.min(180, Math.max(1, Number(body.raceMinutes) || 15)),
        totalQuestionCount,
        questionLimit,
        questionCount: questionLimit >= 3 ? questionLimit : totalQuestionCount,
        currentIndex: 0,
        questionStartedAtMs: 0,
        questionEndsAtMs: 0,
        revealEndsAtMs: 0,
        readyNextPids: [],
        raceStartedAtMs: 0,
        raceEndsAtMs: 0,
        createdAtMs: now,
        cleanupAtMs: now + 2 * 60 * 60 * 1000,
      };
      this.saveMeta(meta);
      await Promise.all([this.scheduleNextAlarm(meta), this.syncDirectory(meta)]);

      return new Response(JSON.stringify({ ok: true, roomCode: meta.roomCode }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if (reqUrl.pathname === '/state' && request.method === 'GET') {
      const meta = this.getMeta();
      if (!meta) {
        return new Response(JSON.stringify({ error: 'Room not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      const state = this.buildPublicState(meta, { includeRaceQuestions: false });
      return new Response(JSON.stringify(state), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if ((request.headers.get('Upgrade') || '').toLowerCase() === 'websocket') {
      const meta = this.getMeta();
      if (!meta) {
        return new Response('Room not found', { status: 404 });
      }
      const userId = (request.headers.get('x-arena-user-id') || '').trim();
      const rawName = request.headers.get('x-arena-user-name') || '';
      let decodedName = '';
      try {
        decodedName = decodeURIComponent(rawName).trim();
      } catch {
        decodedName = rawName.trim();
      }
      const avatarUrl = (request.headers.get('x-arena-avatar') || '').trim() || null;
      const guestId = (request.headers.get('x-arena-guest-id') || '').trim();

      if (!userId && !meta.guestAllowed) {
        return new Response('Room requires signed-in account', { status: 401 });
      }

      const pid = userId || (guestId ? `guest:${guestId}` : `guest:${randomHex32().slice(0, 12)}`);
      const isHost = Boolean(userId && userId === meta.hostId);
      const displayName = (decodedName || (isHost ? meta.hostName : 'Sinh viên HNUE')).slice(0, 48);

      const existingPlayer = this.getPlayer(pid);
      if (meta.status === 'finished' && !existingPlayer) {
        return new Response('Trận đấu đã kết thúc.', { status: 410 });
      }
      if (meta.status !== 'lobby' && !existingPlayer && meta.allowLateJoin === false) {
        return new Response('Phòng đã bắt đầu và chủ phòng không cho phép vào muộn.', {
          status: 403,
        });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [`pid:${pid}`]);
      server.serializeAttachment({
        pid,
        isHost,
        userId: userId || null,
      });

      const now = Date.now();
      const player = existingPlayer
        ? {
            ...existingPlayer,
            name: displayName,
            avatarUrl: avatarUrl || existingPlayer.avatarUrl || null,
            isHost,
          }
        : {
            id: pid,
            name: displayName,
            avatarUrl,
            isGuest: !userId,
            isHost,
            score: 0,
            bonusScore: 0,
            correctCount: 0,
            answeredCount: 0,
            streak: 0,
            lastDeltaPoints: 0,
            lastCorrect: null,
            mysteryBoxes: 0,
            powerUps: [],
            doubleNextActive: false,
            streakSaverActive: false,
            shieldUntilMs: 0,
            raceEarnedBoxes: 0,
            finishedAtMs: null,
            joinedAtMs: now,
          };
      this.savePlayer(player);
      this.ctx.waitUntil(this.syncDirectory(meta));

      const fullState = this.buildPublicState(meta, { includeRaceQuestions: true });
      const myAnswers = this.getPlayerAnswers(pid);
      try {
        server.send(
          JSON.stringify({
            type: 'arena_welcome',
            pid,
            isHost,
            state: fullState,
            myAnswers,
            myPowerUps: this.buildPrivatePowerUpState(player),
          }),
        );
      } catch {
        // ignore
      }

      this.broadcastPlayers(meta, server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    if (message === 'ping') {
      try {
        ws.send('pong');
      } catch {
        // ignore
      }
      return;
    }

    let data = null;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }
    if (!data || typeof data.type !== 'string') return;

    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    const pid = typeof att?.pid === 'string' ? att.pid : '';
    if (!pid) return;

    const meta = this.getMeta();
    if (!meta) {
      try {
        ws.close(1000, 'Room expired');
      } catch {
        // ignore
      }
      return;
    }

    const isHost = pid === meta.hostId;
    const now = Date.now();

    if (data.type === 'update_settings') {
      if (!isHost || meta.status !== 'lobby') return;
      if (data.mode === 'kahoot' || data.mode === 'race') {
        meta.mode = data.mode;
      }
      if (Number.isFinite(Number(data.timePerQuestionSec))) {
        meta.timePerQuestionSec = Math.min(
          180,
          Math.max(5, Math.trunc(Number(data.timePerQuestionSec))),
        );
      }
      if (Number.isFinite(Number(data.raceMinutes))) {
        meta.raceMinutes = Math.min(180, Math.max(1, Math.trunc(Number(data.raceMinutes))));
      }
      if (data.questionLimit !== undefined || data.maxQuestions !== undefined) {
        const total = Math.max(3, Number(meta.totalQuestionCount ?? meta.questionCount) || 3);
        const rawLim = Math.trunc(Number(data.questionLimit ?? data.maxQuestions ?? 0) || 0);
        const nextLim = rawLim >= 3 ? Math.min(rawLim, total) : 0;
        meta.questionLimit = nextLim;
        meta.questionCount = nextLim >= 3 ? nextLim : total;
      }
      if (typeof data.guestAllowed === 'boolean') {
        meta.guestAllowed = data.guestAllowed;
      }
      if (data.visibility === 'public' || data.visibility === 'private') {
        meta.visibility = data.visibility;
      }
      if (typeof data.allowLateJoin === 'boolean') {
        meta.allowLateJoin = data.allowLateJoin;
      }
      if (typeof data.enablePowerUps === 'boolean') {
        meta.enablePowerUps = data.enablePowerUps;
      }
      this.saveMeta(meta);
      await this.syncDirectory(meta);
      this.broadcastState(meta);
      return;
    }

    if (data.type === 'open_mystery_box') {
      if (meta.enablePowerUps === false) return;
      if (meta.status === 'lobby' || meta.status === 'finished') return;
      const player = this.getPlayer(pid);
      if (!player || player.finishedAtMs) return;
      const boxes = Number(player.mysteryBoxes || 0);
      if (boxes <= 0) return;

      const hand = Array.isArray(player.powerUps) ? [...player.powerUps] : [];
      if (hand.length >= 2) {
        this.sendToPlayer(pid, {
          type: 'arena_error',
          message: 'Bạn đang giữ tối đa 2 thẻ kỹ năng. Hãy dùng bớt 1 thẻ trước khi mở túi mới!',
        });
        return;
      }

      const def = drawRandomArenaPowerUp();
      const card = {
        id: randomHex32().slice(0, 10),
        type: def.type,
        kind: def.kind,
        label: def.label,
      };
      player.mysteryBoxes = Math.max(0, boxes - 1);
      hand.push(card);
      player.powerUps = hand;
      this.savePlayer(player);

      this.sendToPlayer(pid, {
        type: 'arena_mystery_result',
        card,
        choiceIndex: Number(data.choiceIndex ?? 0),
      });
      this.sendPrivatePowerUpState(pid);
      this.broadcastPlayers(meta);
      return;
    }

    if (data.type === 'use_power_up') {
      if (meta.enablePowerUps === false) return;
      if (meta.status === 'lobby' || meta.status === 'finished') return;
      const player = this.getPlayer(pid);
      if (!player || player.finishedAtMs) return;

      const hand = Array.isArray(player.powerUps) ? [...player.powerUps] : [];
      const cardIdx = hand.findIndex((c) => c && c.id === String(data.powerUpId || ''));
      if (cardIdx < 0) return;
      const card = hand[cardIdx];

      if (card.type === 'fifty_fifty') {
        const targetQIdx = meta.mode === 'kahoot' ? meta.currentIndex : Number(data.qIdx);
        if (meta.mode === 'kahoot') {
          if (meta.status !== 'question' || this.getAnswer(targetQIdx, pid)) {
            this.sendToPlayer(pid, {
              type: 'arena_error',
              message: 'Thẻ 50/50 chỉ dùng khi đang làm câu hiện tại!',
            });
            return;
          }
        } else if (!Number.isInteger(targetQIdx) || targetQIdx < 0 || targetQIdx >= meta.questionCount) {
          return;
        }
        const q = this.getQuestion(targetQIdx);
        const qType = q?.question_type || 'mcq';
        const opts = Array.isArray(q?.options) ? q.options : [];
        if (!q || qType !== 'mcq' || opts.length < 4) {
          this.sendToPlayer(pid, {
            type: 'arena_error',
            message: 'Thẻ 50/50 chỉ dùng được cho câu trắc nghiệm 4 đáp án!',
          });
          return;
        }
        const correctIdx = Number(q.correct_index ?? 0);
        const wrongIndices = [];
        for (let i = 0; i < opts.length; i += 1) {
          if (i !== correctIdx) wrongIndices.push(i);
        }
        for (let i = wrongIndices.length - 1; i > 0; i -= 1) {
          const rArr = new Uint32Array(1);
          crypto.getRandomValues(rArr);
          const j = rArr[0] % (i + 1);
          [wrongIndices[i], wrongIndices[j]] = [wrongIndices[j], wrongIndices[i]];
        }
        const eliminateIndices = wrongIndices.slice(0, 2);

        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        this.savePlayer(player);
        this.sendToPlayer(pid, {
          type: 'arena_powerup_hint',
          qIdx: targetQIdx,
          eliminateIndices,
        });
        this.sendPrivatePowerUpState(pid);
        this.broadcastPlayers(meta);
        this.broadcastEvent({
          type: 'arena_powerup_event',
          id: randomHex32().slice(0, 10),
          skillType: 'fifty_fifty',
          actorId: player.id,
          actorName: player.name,
          reflected: false,
          atMs: now,
        });
        return;
      }

      if (card.type === 'double_points') {
        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        player.doubleNextActive = true;
        this.savePlayer(player);
        this.sendPrivatePowerUpState(pid);
        this.broadcastPlayers(meta);
        this.broadcastEvent({
          type: 'arena_powerup_event',
          id: randomHex32().slice(0, 10),
          skillType: 'double_points',
          actorId: player.id,
          actorName: player.name,
          reflected: false,
          atMs: now,
        });
        return;
      }

      if (card.type === 'streak_saver') {
        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        player.streakSaverActive = true;
        this.savePlayer(player);
        this.sendPrivatePowerUpState(pid);
        this.broadcastPlayers(meta);
        this.broadcastEvent({
          type: 'arena_powerup_event',
          id: randomHex32().slice(0, 10),
          skillType: 'streak_saver',
          actorId: player.id,
          actorName: player.name,
          reflected: false,
          atMs: now,
        });
        return;
      }

      if (card.type === 'mirror_shield') {
        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        player.shieldUntilMs = now + 25_000;
        this.savePlayer(player);
        this.sendPrivatePowerUpState(pid);
        this.sendToPlayer(pid, {
          type: 'arena_powerup_hint',
          shieldActivated: true,
          shieldUntilMs: player.shieldUntilMs,
        });
        this.broadcastPlayers(meta);
        return;
      }

      if (card.type === 'freeze' || card.type === 'ink_blur' || card.type === 'steal_points') {
        const targetPid = String(data.targetPid || '').trim();
        const targetPlayer = targetPid ? this.getPlayer(targetPid) : null;
        if (!targetPlayer || targetPid === pid) {
          this.sendToPlayer(pid, {
            type: 'arena_error',
            message: 'Vui lòng chọn 1 đối thủ hợp lệ để tung chiêu!',
          });
          return;
        }
        if (meta.mode === 'race' && targetPlayer.finishedAtMs) {
          this.sendToPlayer(pid, {
            type: 'arena_error',
            message: 'Đối thủ này đã nộp bài xong rồi, hãy chọn mục tiêu khác!',
          });
          return;
        }

        hand.splice(cardIdx, 1);
        player.powerUps = hand;
        this.savePlayer(player);

        const reflected = Number(targetPlayer.shieldUntilMs || 0) > now;
        let actualAttacker = player;
        let actualVictim = targetPlayer;
        if (reflected) {
          targetPlayer.shieldUntilMs = 0;
          this.savePlayer(targetPlayer);
          this.sendPrivatePowerUpState(targetPid);
          actualAttacker = targetPlayer;
          actualVictim = player;
        }

        let stealAmt = 0;
        if (card.type === 'freeze') {
          this.sendToPlayer(actualVictim.id, {
            type: 'arena_attack_effect',
            skillType: 'freeze',
            durationMs: 4000,
            expiresAtMs: now + 4000,
            fromName: actualAttacker.name,
            reflected,
          });
        } else if (card.type === 'ink_blur') {
          this.sendToPlayer(actualVictim.id, {
            type: 'arena_attack_effect',
            skillType: 'ink_blur',
            durationMs: 5000,
            expiresAtMs: now + 5000,
            fromName: actualAttacker.name,
            reflected,
          });
        } else if (card.type === 'steal_points') {
          const freshVictim = this.getPlayer(actualVictim.id) || actualVictim;
          const freshAttacker = this.getPlayer(actualAttacker.id) || actualAttacker;
          stealAmt = Math.min(200, Math.max(0, Number(freshVictim.score || 0)));
          if (stealAmt > 0) {
            freshVictim.bonusScore = Number(freshVictim.bonusScore || 0) - stealAmt;
            freshVictim.score = Number(freshVictim.score || 0) - stealAmt;
            freshAttacker.bonusScore = Number(freshAttacker.bonusScore || 0) + stealAmt;
            freshAttacker.score = Number(freshAttacker.score || 0) + stealAmt;
            this.savePlayer(freshVictim);
            this.savePlayer(freshAttacker);
            this.sendPrivatePowerUpState(freshVictim.id);
            this.sendPrivatePowerUpState(freshAttacker.id);
            this.ctx.waitUntil(this.syncDirectory(meta));
          }
        }

        this.broadcastEvent({
          type: 'arena_powerup_event',
          id: randomHex32().slice(0, 10),
          skillType: card.type,
          actorId: player.id,
          actorName: player.name,
          targetId: targetPlayer.id,
          targetName: targetPlayer.name,
          reflected,
          amount: card.type === 'steal_points' ? stealAmt : undefined,
          atMs: now,
        });
        this.sendPrivatePowerUpState(pid);
        this.broadcastPlayers(meta);
        return;
      }
      return;
    }

    if (data.type === 'start') {
      if (!isHost || meta.status !== 'lobby') return;
      if (meta.mode === 'kahoot') {
        meta.status = 'question';
        meta.currentIndex = 0;
        meta.questionStartedAtMs = now;
        meta.questionEndsAtMs = now + meta.timePerQuestionSec * 1000;
        meta.revealEndsAtMs = 0;
        meta.readyNextPids = [];
        this.saveMeta(meta);
        await Promise.all([this.scheduleNextAlarm(meta), this.syncDirectory(meta)]);
        this.broadcastState(meta);
      } else {
        meta.status = 'racing';
        meta.raceStartedAtMs = now;
        meta.raceEndsAtMs = now + meta.raceMinutes * 60_000;
        meta.revealEndsAtMs = 0;
        meta.readyNextPids = [];
        this.saveMeta(meta);
        await Promise.all([this.scheduleNextAlarm(meta), this.syncDirectory(meta)]);
        this.broadcastState(meta, { includeRaceQuestions: true });
      }
      return;
    }

    if (data.type === 'ready_next') {
      if (meta.mode !== 'kahoot' || meta.status !== 'reveal') return;
      const readySet = new Set(Array.isArray(meta.readyNextPids) ? meta.readyNextPids : []);
      if (!readySet.has(pid)) {
        readySet.add(pid);
        meta.readyNextPids = Array.from(readySet);
        this.saveMeta(meta);
      }
      const advanced = await this.checkReadyConsensus(meta);
      if (!advanced) {
        this.broadcastEvent({
          type: 'arena_ready_ack',
          readyPlayerIds: meta.readyNextPids,
        });
      }
      return;
    }

    if (data.type === 'finish') {
      if (!isHost) return;
      await this.finishArena(meta);
      return;
    }

    if (data.type === 'answer') {
      if (meta.mode !== 'kahoot' || meta.status !== 'question') return;
      const qIdx = Number(data.questionIndex);
      if (qIdx !== meta.currentIndex) return;
      const existingAns = this.getAnswer(qIdx, pid);
      if (existingAns) return;

      const q = this.getQuestion(qIdx);
      const player = this.getPlayer(pid);
      if (!q || !player) return;

      const evalRes = evaluateArenaQuestionResponse(q, data.response);
      if (!evalRes.isAnswered) return;

      const durationMs = Math.max(1000, meta.questionEndsAtMs - meta.questionStartedAtMs);
      const remainingMs = Math.max(0, meta.questionEndsAtMs - now);
      const remainingRatio = Math.min(1, Math.max(0, remainingMs / durationMs));
      const basePoints =
        evalRes.earnedRatio > 0
          ? Math.round((500 + 500 * remainingRatio) * evalRes.earnedRatio)
          : -250;

      const powerEnabled = meta.enablePowerUps !== false;
      let earnedPoints = basePoints;
      let streakSaved = false;
      let earnedBox = false;
      let powerStateDirty = false;

      if (powerEnabled && basePoints > 0 && player.doubleNextActive) {
        earnedPoints = basePoints * 2;
        player.doubleNextActive = false;
        powerStateDirty = true;
      } else if (powerEnabled && basePoints <= 0 && player.streakSaverActive) {
        earnedPoints = 0;
        player.streakSaverActive = false;
        streakSaved = true;
        powerStateDirty = true;
      }

      player.score = (player.score || 0) + earnedPoints;
      player.answeredCount = (player.answeredCount || 0) + 1;
      if (evalRes.isFullyCorrect) {
        player.correctCount = (player.correctCount || 0) + 1;
        player.streak = (player.streak || 0) + 1;
        if (powerEnabled && player.streak > 0 && player.streak % 2 === 0) {
          const curBoxes = Number(player.mysteryBoxes || 0);
          if (curBoxes < 2) {
            player.mysteryBoxes = curBoxes + 1;
            earnedBox = true;
            powerStateDirty = true;
          }
        }
      } else if (earnedPoints > 0) {
        player.streak = 0;
      } else if (!streakSaved) {
        player.streak = 0;
      }
      player.lastDeltaPoints = earnedPoints;
      player.lastCorrect = streakSaved ? null : earnedPoints > 0;
      this.savePlayer(player);
      this.ctx.waitUntil(this.syncDirectory(meta));

      if (powerStateDirty) {
        this.sendPrivatePowerUpState(pid);
        if (earnedBox) {
          this.sendToPlayer(pid, {
            type: 'arena_box_earned',
            mysteryBoxes: player.mysteryBoxes,
            reason: 'streak',
            streak: player.streak,
          });
        }
      }

      this.saveAnswer(qIdx, pid, {
        response: data.response || {},
        earnedPoints,
        isFullyCorrect: evalRes.isFullyCorrect,
        earnedRatio: evalRes.earnedRatio,
        isAnswered: true,
        answeredAtMs: now,
      });

      const roundAns = this.getAnswersForQuestion(qIdx);
      const lockedPlayerIds = Object.keys(roundAns);
      const connectedPids = this.getConnectedPidSet();
      const allConnectedAnswered =
        connectedPids.size > 0 &&
        Array.from(connectedPids).every((connectedPid) => Boolean(roundAns[connectedPid]));

      if (allConnectedAnswered) {
        await this.revealKahootRound(meta);
      } else {
        this.broadcastEvent({
          type: 'arena_round_ack',
          qIdx,
          lockedPlayerIds,
        });
      }
      return;
    }

    if (data.type === 'race_progress') {
      if (meta.mode !== 'race' || meta.status !== 'racing') return;
      const qIdx = Number(data.questionIndex);
      if (!Number.isInteger(qIdx) || qIdx < 0 || qIdx >= meta.questionCount) return;
      const player = this.getPlayer(pid);
      const q = this.getQuestion(qIdx);
      if (!player || !q || player.finishedAtMs) return;

      const powerEnabled = meta.enablePowerUps !== false;
      const existingAns = this.getAnswer(qIdx, pid);
      const evalRes = evaluateArenaQuestionResponse(q, data.response);
      let powerStateDirty = false;
      if (evalRes.isAnswered) {
        let doubleApplied = Boolean(existingAns?.doubleApplied);
        let forgiven = Boolean(existingAns?.forgiven);
        if (powerEnabled) {
          if (!doubleApplied && player.doubleNextActive) {
            doubleApplied = true;
            player.doubleNextActive = false;
            powerStateDirty = true;
          }
          if (evalRes.earnedRatio <= 0 && !forgiven && player.streakSaverActive) {
            forgiven = true;
            player.streakSaverActive = false;
            powerStateDirty = true;
          }
        }
        this.saveAnswer(qIdx, pid, {
          response: data.response || {},
          earnedRatio: evalRes.earnedRatio,
          isFullyCorrect: evalRes.isFullyCorrect,
          isAnswered: true,
          doubleApplied,
          forgiven,
          answeredAtMs: now,
        });
      } else {
        this.ensureTables();
        this.ctx.storage.sql.exec(
          'DELETE FROM arena_answers WHERE q_idx = ? AND pid = ?',
          qIdx,
          pid,
        );
      }

      const allMyAns = this.getPlayerAnswers(pid);
      const raceScore = computeArenaRaceScore(allMyAns, meta.questionCount);
      player.answeredCount = raceScore.answeredCount;
      player.correctCount = raceScore.correctCount;
      player.score = raceScore.score + Number(player.bonusScore || 0);

      let earnedBox = false;
      if (powerEnabled) {
        const milestones = Math.floor((raceScore.correctCount || 0) / 2);
        const prevMilestones = Number(player.raceEarnedBoxes || 0);
        if (milestones > prevMilestones) {
          const gain = milestones - prevMilestones;
          player.raceEarnedBoxes = milestones;
          const curBoxes = Number(player.mysteryBoxes || 0);
          if (curBoxes < 2) {
            player.mysteryBoxes = Math.min(2, curBoxes + gain);
            earnedBox = true;
            powerStateDirty = true;
          }
        }
      }

      this.savePlayer(player);
      this.ctx.waitUntil(this.syncDirectory(meta));

      if (powerStateDirty) {
        this.sendPrivatePowerUpState(pid);
        if (earnedBox) {
          this.sendToPlayer(pid, {
            type: 'arena_box_earned',
            mysteryBoxes: player.mysteryBoxes,
            reason: 'race_correct',
            correctCount: player.correctCount,
          });
        }
      }

      this.broadcastPlayers(meta);
      return;
    }

    if (data.type === 'race_submit') {
      if (meta.mode !== 'race' || meta.status !== 'racing') return;
      const player = this.getPlayer(pid);
      if (!player || player.finishedAtMs) return;

      const powerEnabled = meta.enablePowerUps !== false;
      let powerStateDirty = false;
      if (data.answers && typeof data.answers === 'object') {
        const questions = this.getAllQuestions().slice(0, meta.questionCount);
        for (const [k, resp] of Object.entries(data.answers)) {
          const qIdx = Number(k);
          const q = questions[qIdx];
          if (!q) continue;
          const existingAns = this.getAnswer(qIdx, pid);
          const evalRes = evaluateArenaQuestionResponse(q, resp);
          if (evalRes.isAnswered) {
            let doubleApplied = Boolean(existingAns?.doubleApplied);
            let forgiven = Boolean(existingAns?.forgiven);
            if (powerEnabled) {
              if (!doubleApplied && player.doubleNextActive) {
                doubleApplied = true;
                player.doubleNextActive = false;
                powerStateDirty = true;
              }
              if (evalRes.earnedRatio <= 0 && !forgiven && player.streakSaverActive) {
                forgiven = true;
                player.streakSaverActive = false;
                powerStateDirty = true;
              }
            }
            this.saveAnswer(qIdx, pid, {
              response: resp,
              earnedRatio: evalRes.earnedRatio,
              isFullyCorrect: evalRes.isFullyCorrect,
              isAnswered: true,
              doubleApplied,
              forgiven,
              answeredAtMs: now,
            });
          } else {
            this.ensureTables();
            this.ctx.storage.sql.exec(
              'DELETE FROM arena_answers WHERE q_idx = ? AND pid = ?',
              qIdx,
              pid,
            );
          }
        }
      }

      const allMyAns = this.getPlayerAnswers(pid);
      const raceScore = computeArenaRaceScore(allMyAns, meta.questionCount, {
        raceStartedAtMs: meta.raceStartedAtMs,
        raceEndsAtMs: meta.raceEndsAtMs,
        finishedAtMs: now,
      });

      player.answeredCount = raceScore.answeredCount;
      player.correctCount = raceScore.correctCount;
      player.score = raceScore.score + Number(player.bonusScore || 0);
      player.finishedAtMs = now;
      this.savePlayer(player);
      this.ctx.waitUntil(this.syncDirectory(meta));
      if (powerStateDirty) {
        this.sendPrivatePowerUpState(pid);
      }

      try {
        ws.send(
          JSON.stringify({
            type: 'arena_personal_submitted',
            score: player.score,
            correctCount: player.correctCount,
            finishedAtMs: player.finishedAtMs,
          }),
        );
      } catch {
        // ignore
      }

      const connectedPids = this.getConnectedPidSet();
      const allPlayers = this.getAllPlayers();
      const playerById = new Map(allPlayers.map((p) => [p.id, p]));
      const allConnectedFinished =
        connectedPids.size > 0 &&
        Array.from(connectedPids).every((cpid) => Boolean(playerById.get(cpid)?.finishedAtMs));

      if (allConnectedFinished) {
        await this.finishArena(meta);
      } else {
        this.broadcastPlayers(meta);
      }
    }
  }

  async handleDisconnectCheck(ws) {
    const meta = this.getMeta();
    if (!meta) return;
    const connectedPids = this.getConnectedPidSet(ws);

    if (meta.mode === 'kahoot' && meta.status === 'question' && connectedPids.size > 0) {
      const roundAns = this.getAnswersForQuestion(meta.currentIndex);
      const allAnswered = Array.from(connectedPids).every((cpid) => Boolean(roundAns[cpid]));
      if (allAnswered) {
        await this.revealKahootRound(meta);
        return;
      }
    }

    if (meta.mode === 'kahoot' && meta.status === 'reveal') {
      const advanced = await this.checkReadyConsensus(meta, ws);
      if (advanced) return;
    }

    if (meta.mode === 'race' && meta.status === 'racing' && connectedPids.size > 0) {
      const allPlayers = this.getAllPlayers();
      const playerById = new Map(allPlayers.map((p) => [p.id, p]));
      const allFinished = Array.from(connectedPids).every((cpid) =>
        Boolean(playerById.get(cpid)?.finishedAtMs),
      );
      if (allFinished) {
        await this.finishArena(meta);
        return;
      }
    }

    this.ctx.waitUntil(this.syncDirectory(meta));
    this.broadcastPlayers(meta, ws);
  }

  async webSocketClose(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
    await this.handleDisconnectCheck(ws);
  }

  async webSocketError(ws) {
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // ignore
    }
    await this.handleDisconnectCheck(ws);
  }
}
