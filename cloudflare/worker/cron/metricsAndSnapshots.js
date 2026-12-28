import { insertD1Notification } from '../lib/notifications.js';

// ============================================================================
// 8. PHASE 3: PRE-BUILT ADMIN METRICS & WEEKLY LEADERBOARD SNAPSHOTS
// ============================================================================

export async function computeAdminMetricsSummaryFromD1(env) {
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

export async function rebuildR2AdminMetricsSummary(env) {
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

export async function captureWeeklyLeaderboardSnapshot(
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
