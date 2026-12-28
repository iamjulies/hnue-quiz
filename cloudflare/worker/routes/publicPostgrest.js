import {
  ALLOWED_PUBLIC_TABLES,
  D1_TABLES,
  PROFILES_PUBLIC_COLS,
  PROFILES_PUBLIC_COL_SET,
  TABLE_CACHE_CONTROL,
} from '../lib/constants.js';
import {
  expandQuestionTypesSummary,
  parseRowFields,
  parseValueLiteral,
  pickColumns,
  splitTopLevelCommas,
} from '../lib/d1Helpers.js';
import { jsonResponse, rememberCacheUrl, withCors } from '../lib/http.js';
import { getPaidLockedQuizIdsFromD1 } from '../lib/r2Catalog.js';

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

export async function handlePublicRestRoute(request, env, ctx, url, supabaseOrigin) {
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
  return null;
}
