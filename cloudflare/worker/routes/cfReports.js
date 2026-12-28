import { isAdminUser } from '../lib/auth.js';
import { parseAttemptAnswersJson, parseRowFields, parseUserRowFields } from '../lib/d1Helpers.js';
import { jsonResponse, readJsonBodySafe } from '../lib/http.js';
import { insertD1Notification } from '../lib/notifications.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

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

export async function handleCfReports(request, env, url, userId, authUser, method) {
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
