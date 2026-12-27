/**
 * Cloudflare Worker: hnue-quiz-cache (D1 Read-Replica + R2 JSON CDN Sync + PostgREST Edge Cache + Edge TTS + Site Notice)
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
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'apikey, authorization, content-type, x-client-info, prefer, range, accept-profile, x-d1-bypass, x-sync-secret',
  'Access-Control-Expose-Headers': 'content-range, x-cache, x-data-source',
};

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
      key === 'on_conflict'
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

async function ensureDailyContent(env, options = {}) {
  if (!env.R2_CDN) {
    return { ok: false, skipped: true, reason: 'missing_r2_binding' };
  }
  const todayVN = getTodayVietnamDateStr();
  const force = Boolean(options.force);

  if (!force) {
    try {
      const existingObj = await env.R2_CDN.get('catalog/daily-content.json');
      if (existingObj) {
        const existingData = await existingObj.json();
        if (existingData?.date === todayVN) {
          return { ok: true, skipped: true, reason: 'already_up_to_date', date: todayVN };
        }
      }
    } catch {
      // Proceed to regenerate if existing object cannot be read/parsed
    }
  }

  const apiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  if (!apiKey) {
    return { ok: false, skipped: true, reason: 'missing_gemini_api_key', date: todayVN };
  }

  const geminiPrompt = `Bạn là giảng viên Đại học Sư phạm Hà Nội (HNUE). Hôm nay là ngày ${todayVN} (giờ Việt Nam). Hãy tạo bộ nội dung ôn tập hằng ngày (Daily Content) cho trang chủ HNUE Quiz ở định dạng JSON thuần theo đúng schema sau:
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
      console.error(`Gemini daily content HTTP ${res.status}:`, errText.slice(0, 300));
      return { ok: false, error: `Gemini HTTP ${res.status}`, date: todayVN };
    }

    const body = await res.json();
    const rawText = body?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      console.error('Gemini daily content returned empty text');
      return { ok: false, error: 'Empty Gemini response', date: todayVN };
    }

    const parsed = JSON.parse(stripJsonFence(rawText));
    const validated = validateDailyContentPayload(parsed, todayVN);

    await env.R2_CDN.put('catalog/daily-content.json', JSON.stringify(validated), {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'public, max-age=3600',
      },
    });

    return {
      ok: true,
      regenerated: true,
      date: todayVN,
      dailyQuote: validated.daily_quote,
      questionsCount: validated.mini_questions.length,
      trapCardsCount: validated.trap_cards.length,
    };
  } catch (err) {
    console.error('ensureDailyContent failed:', err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      date: todayVN,
    };
  }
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

async function rebuildR2QuizzesCatalog(env) {
  if (!env.DB || !env.R2_CDN) {
    return { count: 0, statsSynced: false, quizzesWithAttempts: 0, quizzesWithRatings: 0 };
  }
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

async function rebuildR2LeaderboardAttempts(env, options = {}) {
  if (!env.R2_CDN) return { count: 0, profilesCount: 0, fetchedCount: 0, mode: 'skipped' };
  const supaKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
  if (!supaKey) return { count: 0, profilesCount: 0, fetchedCount: 0, mode: 'skipped' };

  const forceFull = Boolean(options.full);
  const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');
  const headers = buildSupabaseHeaders(supaKey);
  const pageSize = 1000;
  const maxPages = 10;

  let existingAttempts = [];
  let sinceIso = null;

  if (!forceFull) {
    try {
      const existingObj = await env.R2_CDN.get('catalog/leaderboard-attempts.json');
      if (existingObj) {
        const existingData = await existingObj.json();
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

  const profiles = {};
  for (let offset = 0; offset < 5000; offset += 1000) {
    const pUrl = `${supabaseOrigin}/rest/v1/profiles?select=id,full_name,student_class,faculty,school,avatar_url,equipped_badge_id,last_seen_at,show_active_status&order=id.asc`;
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

  const payload = {
    generatedAt: new Date().toISOString(),
    attempts,
    profiles,
  };
  await env.R2_CDN.put('catalog/leaderboard-attempts.json', JSON.stringify(payload), {
    httpMetadata: {
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=60, s-maxage=300',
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
  const [courseRow, authorRow, qRes] = await Promise.all([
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
  ]);

  quiz.course = courseRow ? parseRowFields(courseRow) : null;
  quiz.author = authorRow ?? null;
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
    env.DB.prepare('SELECT id, title, summary, course_id, language, is_official, author_id, created_at, updated_at FROM study_notes ORDER BY is_official DESC, created_at DESC').all(),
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

async function syncR2AfterMutation(env, table, id) {
  if (!env.R2_CDN || !env.DB) return;
  if (table === 'courses') {
    await Promise.all([
      rebuildR2CoursesCatalog(env),
      rebuildR2QuizzesCatalog(env),
      rebuildR2CollectionsCatalog(env),
    ]);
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
      `INSERT OR REPLACE INTO quizzes (id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, is_official, is_archived, is_author_featured, question_count, attempt_count, question_types_summary, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      `INSERT OR REPLACE INTO study_notes (id, course_id, title, summary, content, author_id, is_official, language, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const supabaseOrigin = (env.SUPABASE_ORIGIN || DEFAULT_SUPABASE_ORIGIN).replace(/\/+$/, '');

    // 1. Edge Neural TTS (/tts?text=...&voice=...&rate=...)
    if (url.pathname === '/tts') {
      const text = (url.searchParams.get('text') || '').trim();
      const voice = url.searchParams.get('voice') || 'vi-VN-HoaiMyNeural';
      const rate = url.searchParams.get('rate') || '+0%';
      if (!text) return jsonResponse({ error: 'Missing text' }, 400);

      try {
        const ttsRes = await fetch(
          `https://tts.travisvn.com/tts?text=${encodeURIComponent(text)}&voice=${encodeURIComponent(voice)}&rate=${encodeURIComponent(rate)}`,
        );
        if (!ttsRes.ok) return jsonResponse({ error: `TTS upstream ${ttsRes.status}` }, 502);
        return withCors(ttsRes, { 'Cache-Control': 'public, max-age=86400' });
      } catch (err) {
        return jsonResponse({ error: String(err) }, 502);
      }
    }

    // 2. Site-wide Notice (/site-notice)
    if (url.pathname === '/site-notice') {
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) return withCors(cached, { 'X-Cache': 'HIT' });
      const res = jsonResponse(
        { enabled: false, message: '' },
        200,
        { 'Cache-Control': 'public, s-maxage=60' },
      );
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
      return res;
    }

    // 2b. Cached Paid Collection Unlock Counts (/paid-collection-counts, s-maxage=300)
    if (url.pathname === '/paid-collection-counts' && (request.method === 'GET' || request.method === 'HEAD')) {
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) return withCors(cached, { 'X-Cache': 'HIT' });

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
      const authorized = Boolean(
        (env.SYNC_SECRET && secretHeader === env.SYNC_SECRET) ||
          (env.SUPABASE_SERVICE_ROLE_KEY && secretHeader === env.SUPABASE_SERVICE_ROLE_KEY),
      );
      if (!authorized) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (!env.DB || !env.R2_CDN) {
        return jsonResponse({ error: 'Missing DB or R2_CDN binding' }, 500);
      }

      try {
        const scope = (url.searchParams.get('scope') || 'catalog').toLowerCase();
        const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
        const limit = Math.min(30, Math.max(1, Number(url.searchParams.get('limit') || 30) || 30));

        if (scope === 'quizzes') {
          const lockedIds = await getPaidLockedQuizIdsFromD1(env);
          const { results: qzIds } = await env.DB.prepare(
            "SELECT id FROM quizzes WHERE visibility = 'public' ORDER BY created_at DESC LIMIT ? OFFSET ?",
          )
            .bind(limit, offset)
            .all();
          for (const row of qzIds ?? []) {
            await syncSingleQuizR2(env, row.id, lockedIds);
          }
          const processed = (qzIds ?? []).length;
          return jsonResponse({
            ok: true,
            scope: 'quizzes',
            offset,
            limit,
            processed,
            nextOffset: processed === limit ? offset + limit : null,
          });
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

    // 4. Public PostgREST Read Cache + D1 Read-Replica (/rest/v1/<table>)
    if (url.pathname.startsWith('/rest/v1/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const table = url.pathname.replace('/rest/v1/', '').split('/')[0];
      if (!ALLOWED_PUBLIC_TABLES.has(table)) {
        return jsonResponse({ error: 'Table not allowed on public cache' }, 403);
      }

      const bypassD1 = request.headers.get('x-d1-bypass') === '1' || env.USE_D1_READ === 'false';
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });

      if (!bypassD1) {
        const cached = await cache.match(cacheKey);
        if (cached) return withCors(cached, { 'X-Cache': 'HIT' });

        try {
          const d1Resp = await handleD1PostgrestGet(request, env, table, url);
          if (d1Resp) {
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

  async scheduled(_event, env, ctx) {
    if (!env.DB || !env.R2_CDN) return;
    ctx.waitUntil(
      (async () => {
        try {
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
          ]);
          await purgeEdgeCacheForTable('quizzes');
        } catch (err) {
          console.error('Scheduled R2 catalog rebuild failed:', err);
        }
      })(),
    );
  },
};
