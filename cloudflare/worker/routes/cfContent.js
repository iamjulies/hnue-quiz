import { isAdminUser } from '../lib/auth.js';
import { normalizeGradeLevelWorker, parseRowFields, parseUserRowFields } from '../lib/d1Helpers.js';
import { jsonResponse, purgeEdgeCacheForTable, readJsonBodySafe } from '../lib/http.js';
import { insertD1Notification, pushRealtimeEvent, resolveAdminUserIdsForD1 } from '../lib/notifications.js';
import {
  rebuildR2CollectionsCatalog,
  rebuildR2QuizzesCatalog,
  rebuildR2StudyNotesCatalog,
  syncR2AfterMutation,
  syncSingleQuizR2,
} from '../lib/r2Catalog.js';
import { deleteVectorsByIds, syncVectorForQuiz, syncVectorForStudyNote } from './vectorize.js';

export async function handleCfContent(request, env, ctx, url, userId, authUser, method) {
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
                COALESCE(NULLIF(pr.full_name, ''), pp.full_name, '') AS a_full_name,
                COALESCE(NULLIF(pr.student_class, ''), pp.student_class, '') AS a_student_class,
                COALESCE(NULLIF(pr.school, ''), pp.school, '') AS a_school,
                COALESCE(NULLIF(pr.avatar_url, ''), pp.avatar_url, '') AS a_avatar_url,
                (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id) AS live_attempt_count
         FROM quizzes q
         LEFT JOIN courses c ON c.id = q.course_id
         LEFT JOIN profiles pr ON pr.id = q.author_id
         LEFT JOIN profiles_public pp ON pp.id = q.author_id
         WHERE q.author_id = ?
         ORDER BY q.created_at DESC
         LIMIT ?`,
      )
        .bind(userId, limit)
        .all();
      const quizzes = (results ?? []).map((raw) => {
        const {
          c_id,
          c_code,
          c_name,
          c_category,
          c_icon,
          c_color,
          c_school,
          a_full_name,
          a_student_class,
          a_school,
          a_avatar_url,
          live_attempt_count,
          ...rest
        } = raw;
        const parsed = parseRowFields(rest);
        return {
          ...parsed,
          attempt_count: Math.max(Number(parsed.attempt_count ?? 0), Number(live_attempt_count ?? 0)),
          course: c_id
            ? { id: c_id, code: c_code, name: c_name, category: c_category, icon: c_icon, color: c_color, school: c_school }
            : null,
          author: parsed.author_id
            ? {
                id: parsed.author_id,
                full_name: a_full_name || '',
                student_class: a_student_class || '',
                school: a_school || '',
                avatar_url: a_avatar_url || null,
              }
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
               id, quiz_id, question_type, passage, content, options, option_images, option_image_prompts,
               correct_index, correct_indices, tf_answers, short_answers, match_items, explanation,
               difficulty, image_url, order_index, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            qId,
            quizId,
            q.question_type || 'mcq',
            q.passage || '',
            q.content || '',
            JSON.stringify(Array.isArray(q.options) ? q.options : []),
            Array.isArray(q.option_images) ? JSON.stringify(q.option_images) : null,
            Array.isArray(q.option_image_prompts)
              ? JSON.stringify(q.option_image_prompts)
              : null,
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

      await Promise.all([
        syncR2AfterMutation(env, 'quizzes', quizId),
        purgeEdgeCacheForTable('quizzes'),
        purgeEdgeCacheForTable('questions'),
      ]).catch(() => {});

      ctx.waitUntil(syncVectorForQuiz(env, quizId, removedQuestionIds).catch(() => {}));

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
      await Promise.all([
        syncR2AfterMutation(env, 'quizzes', quizId),
        purgeEdgeCacheForTable('quizzes'),
      ]).catch(() => {});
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

      await Promise.all([
        rebuildR2QuizzesCatalog(env),
        rebuildR2CollectionsCatalog(env),
        purgeEdgeCacheForTable('quizzes'),
      ]).catch(() => {});

      ctx.waitUntil(Promise.all(quizIds.map((qid) => syncVectorForQuiz(env, qid))).catch(() => {}));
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

      await Promise.all([
        ...(env.R2_CDN ? allowedIds.map((qid) => env.R2_CDN.delete(`quizzes/${qid}.json`)) : []),
        rebuildR2QuizzesCatalog(env),
        rebuildR2CollectionsCatalog(env),
        purgeEdgeCacheForTable('quizzes'),
      ]).catch(() => {});

      ctx.waitUntil(deleteVectorsByIds(env, doomedVectorIds).catch(() => {}));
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
                COALESCE(NULLIF(pr.full_name, ''), pp.full_name, '') AS a_full_name,
                COALESCE(NULLIF(pr.student_class, ''), pp.student_class, '') AS a_student_class,
                COALESCE(NULLIF(pr.school, ''), pp.school, '') AS a_school,
                COALESCE(NULLIF(pr.avatar_url, ''), pp.avatar_url, '') AS a_avatar_url
         FROM study_notes n
         LEFT JOIN courses c ON c.id = n.course_id
         LEFT JOIN profiles pr ON pr.id = n.author_id
         LEFT JOIN profiles_public pp ON pp.id = n.author_id
         WHERE n.id = ?`,
      )
        .bind(noteId)
        .first();

      await Promise.all([
        syncR2AfterMutation(env, 'study_notes', noteId),
        purgeEdgeCacheForTable('study_notes'),
      ]).catch(() => {});
      ctx.waitUntil(syncVectorForStudyNote(env, noteId).catch(() => {}));

      const {
        c_id,
        c_code,
        c_name,
        c_category,
        c_icon,
        c_color,
        c_school,
        a_full_name,
        a_student_class,
        a_school,
        a_avatar_url,
        ...rest
      } = savedRow;
      return jsonResponse({
        ok: true,
        note: {
          ...parseRowFields(rest),
          course: c_id ? { id: c_id, code: c_code, name: c_name, category: c_category, icon: c_icon, color: c_color, school: c_school } : null,
          author: savedRow.author_id
            ? {
                id: savedRow.author_id,
                full_name: a_full_name,
                student_class: a_student_class,
                school: a_school,
                avatar_url: a_avatar_url || null,
              }
            : null,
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
      await Promise.all([
        ...(env.R2_CDN ? [env.R2_CDN.delete(`notes/${noteId}.json`)] : []),
        rebuildR2StudyNotesCatalog(env),
        purgeEdgeCacheForTable('study_notes'),
      ]).catch(() => {});
      ctx.waitUntil(deleteVectorsByIds(env, [`note:${noteId}`]).catch(() => {}));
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
      await Promise.all([
        syncR2AfterMutation(env, 'courses', courseId),
        purgeEdgeCacheForTable('courses'),
      ]).catch(() => {});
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
      await Promise.all([
        syncR2AfterMutation(env, 'courses', targetId),
        purgeEdgeCacheForTable('courses'),
      ]).catch(() => {});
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
      const ownerProfile =
        (await env.DB.prepare(
          'SELECT id, full_name, student_class, school, avatar_url FROM profiles WHERE id = ?',
        )
          .bind(userId)
          .first()
          .catch(() => null)) ||
        (await env.DB.prepare(
          'SELECT id, full_name, student_class, school, avatar_url FROM profiles_public WHERE id = ?',
        )
          .bind(userId)
          .first()
          .catch(() => null));
      const resolvedOwnerAuthor = ownerProfile
        ? {
            id: ownerProfile.id,
            full_name: ownerProfile.full_name || '',
            student_class: ownerProfile.student_class || '',
            school: ownerProfile.school || '',
            avatar_url: ownerProfile.avatar_url || null,
          }
        : null;

      const collections = (cols ?? []).map((raw) => {
        const parsed = parseRowFields(raw);
        return {
          ...parsed,
          price_vnd: Math.max(0, Number(parsed.price_vnd ?? 0)),
          preview_quiz_count: Math.max(0, Number(parsed.preview_quiz_count ?? 1)),
          author: resolvedOwnerAuthor,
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
          existing?.author_id || userId,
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
  if (entity === 'donations_admin' && method === 'GET') {
    if (!isAdm) return jsonResponse({ error: 'Forbidden' }, 403);
    if (!env.DB) return jsonResponse({ error: 'D1 database binding missing' }, 500);
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 60) || 60));
    const { results } = await env.DB.prepare(
      `SELECT id, user_id, donor_name, is_anonymous, amount, package_code, transfer_code, sepay_tx_id, status, source, note, created_at, paid_at
       FROM donations
       ORDER BY created_at DESC
       LIMIT ?`,
    )
      .bind(limit)
      .all();
    const donations = (results ?? []).map((raw) => ({
      ...raw,
      is_anonymous: Boolean(raw.is_anonymous),
      amount: Number(raw.amount ?? 0),
    }));
    return jsonResponse({ donations }, 200, { 'Cache-Control': 'no-store' });
  }

  if (entity === 'donations_paid' && method === 'GET') {
    if (!env.DB) return jsonResponse({ error: 'D1 database binding missing' }, 500);
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit') || 150) || 150));
    const { results } = await env.DB.prepare(
      `SELECT d.id, d.user_id, d.donor_name, d.is_anonymous, d.amount, d.package_code,
              d.transfer_code, d.sepay_tx_id, d.status, d.source, d.note, d.created_at, d.paid_at,
              COALESCE(p.id, pp.id) AS p_id,
              COALESCE(NULLIF(p.full_name, ''), pp.full_name, '') AS p_full_name,
              COALESCE(NULLIF(p.student_class, ''), pp.student_class, '') AS p_student_class,
              COALESCE(p.faculty, '') AS p_faculty,
              COALESCE(NULLIF(p.school, ''), pp.school, '') AS p_school,
              COALESCE(NULLIF(p.avatar_url, ''), pp.avatar_url, '') AS p_avatar_url,
              p.equipped_badge_id AS p_equipped_badge_id,
              p.last_seen_at AS p_last_seen_at,
              p.show_active_status AS p_show_active_status
       FROM donations d
       LEFT JOIN profiles p ON p.id = d.user_id
       LEFT JOIN profiles_public pp ON pp.id = d.user_id
       WHERE d.status = 'paid'
       ORDER BY COALESCE(d.paid_at, d.created_at) DESC, d.created_at DESC
       LIMIT ?`,
    )
      .bind(limit)
      .all();
    const donations = (results ?? []).map((raw) => {
      const isAnon = Boolean(raw.is_anonymous);
      return {
        id: raw.id,
        user_id: raw.user_id ?? null,
        donor_name: raw.donor_name || '',
        is_anonymous: isAnon,
        amount: Number(raw.amount ?? 0),
        package_code: raw.package_code || 'mi_tre_em',
        transfer_code: raw.transfer_code || '',
        sepay_tx_id: raw.sepay_tx_id ?? null,
        status: raw.status || 'paid',
        source: raw.source || 'sepay',
        note: raw.note || '',
        created_at: raw.created_at,
        paid_at: raw.paid_at ?? null,
        profile:
          !isAnon && raw.user_id && raw.p_id
            ? {
                id: raw.p_id,
                full_name: raw.p_full_name || '',
                student_class: raw.p_student_class || '',
                faculty: raw.p_faculty || '',
                school: raw.p_school || '',
                avatar_url: raw.p_avatar_url || '',
                equipped_badge_id: raw.p_equipped_badge_id ?? null,
                last_seen_at: raw.p_last_seen_at ?? null,
                show_active_status:
                  raw.p_show_active_status === undefined || raw.p_show_active_status === null
                    ? true
                    : Boolean(raw.p_show_active_status),
              }
            : null,
      };
    });
    return jsonResponse({ donations }, 200, { 'Cache-Control': 'no-store' });
  }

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
      const updateRes = await env.DB.prepare(
        "UPDATE donations SET status = 'paid', source = 'manual', paid_at = ? WHERE id = ?",
      )
        .bind(new Date().toISOString(), id)
        .run();
      if (Number(updateRes?.meta?.changes ?? 0) === 0) {
        return jsonResponse({ error: 'Không tìm thấy giao dịch trong D1 để duyệt.' }, 404);
      }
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
      const delRes = await env.DB.prepare('DELETE FROM donations WHERE id = ?').bind(id).run();
      if (Number(delRes?.meta?.changes ?? 0) === 0) {
        return jsonResponse({ error: 'Không tìm thấy giao dịch trong D1 để xóa.' }, 404);
      }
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
