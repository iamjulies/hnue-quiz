/**
 * Cloudflare Worker: hnue-quiz-cache (D1 Read-Replica + PostgREST Edge Cache + Edge TTS + Site Notice)
 * Bindings expected in Cloudflare Dashboard:
 *   - D1 Database binding: DB (pointing to `hnue-quiz-public`)
 *   - Optional Secrets / Env Vars:
 *       SUPABASE_ORIGIN (default: https://tmkhcachbvsrzfvisrub.supabase.co)
 *       SUPABASE_SERVICE_ROLE_KEY (for /d1/sync & cron stats sync)
 *       SYNC_SECRET (for webhook / direct sync calls)
 *       USE_D1_READ (default: 'true'; set 'false' for instant rollback to SUPABASE_ORIGIN)
 */

const DEFAULT_SUPABASE_ORIGIN = 'https://tmkhcachbvsrzfvisrub.supabase.co';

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
]);

const D1_TABLES = new Set([
  'courses',
  'quizzes',
  'questions',
  'study_notes',
  'quiz_collections',
  'quiz_collection_items',
  'preset_messages',
]);

const TABLE_CACHE_CONTROL = {
  courses: 'public, s-maxage=3600, stale-while-revalidate=300',
  quizzes: 'public, s-maxage=600, stale-while-revalidate=120',
  questions: 'public, s-maxage=1800, stale-while-revalidate=300',
  study_notes: 'public, s-maxage=1800, stale-while-revalidate=300',
  quiz_collections: 'public, s-maxage=600, stale-while-revalidate=120',
  quiz_collection_items: 'public, s-maxage=600, stale-while-revalidate=120',
  preset_messages: 'public, s-maxage=3600, stale-while-revalidate=300',
  donations: 'public, s-maxage=300, stale-while-revalidate=60',
  quiz_ratings: 'public, s-maxage=300, stale-while-revalidate=60',
  app_reviews: 'public, s-maxage=300, stale-while-revalidate=60',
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
]);

const BOOLEAN_COLUMNS = new Set([
  'is_official',
  'is_archived',
  'is_author_featured',
  'shuffle_questions',
  'shuffle_options',
  'is_active',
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
      // Basic support for PostgREST or=(col1.eq.val1,col2.ilike.*val2*)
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
      // Unsupported filter operator -> fallback to Supabase
      return null;
    }
  }

  // Enforce public-only safety on D1 reads for quizzes & quiz_collections
  if (table === 'quizzes' && !searchParams.has('visibility')) {
    clauses.push(`visibility = 'public'`);
  }
  if (table === 'quiz_collections' && !searchParams.has('visibility')) {
    clauses.push(`visibility = 'public'`);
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

async function handleD1PostgrestGet(request, env, table, url) {
  if (!env.DB || !D1_TABLES.has(table)) return null;

  const where = buildWhereClause(url.searchParams, table);
  if (!where) return null;

  const selectSpec = parseSelectSpec(url.searchParams.get('select') || '*');

  // Build ORDER BY
  let orderSql = '';
  const orderParam = url.searchParams.get('order');
  if (orderParam) {
    const orderParts = [];
    for (const part of orderParam.split(',')) {
      const segs = part.trim().split('.');
      const col = segs[0];
      if (!VALID_COL_RE.test(col)) return null;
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

  const sql = `SELECT * FROM ${table} ${where.sql} ${orderSql} ${limitSql} ${offsetSql}`;
  const { results } = await env.DB.prepare(sql).bind(...where.bindings).all();

  if (!results) return null;

  const parsedRows = results.map(parseRowFields);

  // Resolve embedded relations in batch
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
    } else if (embed.targetTable === 'profiles') {
      const authorIds = Array.from(new Set(parsedRows.map((r) => r.author_id).filter(Boolean)));
      const profMap = new Map();
      if (authorIds.length > 0) {
        const { results: pRows } = await env.DB.prepare(
          `SELECT * FROM profiles_public WHERE id IN (${authorIds.map(() => '?').join(',')})`,
        )
          .bind(...authorIds)
          .all();
        for (const p of pRows ?? []) {
          profMap.set(p.id, pickColumns(p, embed.cols));
        }
      }
      for (const r of parsedRows) {
        r[embed.alias] = r.author_id ? (profMap.get(r.author_id) ?? null) : null;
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
        // Serve question_type summary directly from quizzes.question_types_summary (0 reads on questions table!)
        for (const r of parsedRows) {
          const summary =
            r.question_types_summary && typeof r.question_types_summary === 'object'
              ? r.question_types_summary
              : {};
          const expanded = [];
          for (const [qType, cnt] of Object.entries(summary)) {
            const n = Number(cnt) || 0;
            for (let i = 0; i < n; i++) expanded.push({ question_type: qType });
          }
          if (expanded.length === 0 && Number(r.question_count ?? 0) > 0) {
            const fallbackCount = Number(r.question_count ?? 0);
            for (let i = 0; i < fallbackCount; i++) expanded.push({ question_type: 'mcq' });
          }
          r[embed.alias] = expanded;
        }
      } else if (quizIds.length > 0) {
        const qCols = embed.cols.filter((c) => VALID_COL_RE.test(c));
        const selectQCols = qCols.length > 0 ? Array.from(new Set(['quiz_id', ...qCols])).join(',') : '*';
        const qMap = new Map();
        // Batch in chunks of 80 to stay well below SQLite bind limit
        for (let i = 0; i < quizIds.length; i += 80) {
          const chunk = quizIds.slice(i, i + 80);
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
          r[embed.alias] = qMap.get(r.id) ?? [];
        }
      }
    } else if (embed.targetTable === 'quizzes' && table === 'quiz_collection_items') {
      // Nested quiz embed inside quiz_collection_items -> fallback to Supabase if nested courses/profiles needed, or hydrate basic quiz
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
      // Unsupported embed -> fallback to Supabase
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

async function upsertRowToD1(env, table, id, supabaseOrigin) {
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey || !env.DB) return { skipped: true };

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };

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
    const rows = await fetchSupa(`quizzes?id=eq.${encodeURIComponent(id)}&select=*`);
    if (!rows.length || rows[0].visibility !== 'public') {
      await env.DB.prepare('DELETE FROM questions WHERE quiz_id = ?').bind(id).run();
      await env.DB.prepare('DELETE FROM quizzes WHERE id = ?').bind(id).run();
      return { deleted: true };
    }
    const r = rows[0];
    const qRows = await fetchSupa(
      `questions?quiz_id=eq.${encodeURIComponent(id)}&select=*&order=order_index.asc`,
    );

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
    for (const q of qRows) {
      const t = q.question_type || 'mcq';
      qTypesSummary[t] = (qTypesSummary[t] ?? 0) + 1;
    }

    await env.DB.prepare(
      `INSERT OR REPLACE INTO quizzes (id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, is_official, is_archived, is_author_featured, question_count, question_types_summary, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        qRows.length,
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
    return { synced: 'quiz', id, questions: qRows.length };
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
      `quiz_collection_items?collection_id=eq.${encodeURIComponent(id)}&select=*&order=sort_order.asc`,
    );
    await env.DB.prepare(
      `INSERT OR REPLACE INTO quiz_collections (id, title, description, course_id, author_id, visibility, is_official, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        r.id,
        r.title,
        r.description || '',
        r.course_id || null,
        r.author_id,
        r.visibility,
        r.is_official ? 1 : 0,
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
    return { synced: 'quiz_collection', id, items: items.length };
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

    // 3. D1 Sync endpoint (POST /d1/sync)
    if (url.pathname === '/d1/sync' && request.method === 'POST') {
      const secretHeader = request.headers.get('x-sync-secret');
      const authHeader = request.headers.get('authorization');
      let authorized = Boolean(env.SYNC_SECRET && secretHeader === env.SYNC_SECRET);

      if (!authorized && authHeader?.startsWith('Bearer ')) {
        const userRes = await fetch(`${supabaseOrigin}/auth/v1/user`, {
          headers: {
            apikey: env.SUPABASE_ANON_KEY || request.headers.get('apikey') || '',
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
        const purged = await purgeEdgeCacheForTable(table);
        return jsonResponse({ ok: true, purged, ...result });
      } catch (err) {
        return jsonResponse({ error: String(err) }, 500);
      }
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

      const upstreamUrl = `${supabaseOrigin}${url.pathname}${url.search}`;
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
};
