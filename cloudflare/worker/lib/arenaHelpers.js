// ============================================================================
// 9. PHASE 6: ARENA LIVE ROOM DURABLE OBJECT (QuizRoomDO - Hibernation API)
// ============================================================================

import { resolveWorkerCourseStudyTrack } from './d1Helpers.js';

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

export function evaluateArenaQuestionResponse(question, response) {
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

const ARENA_FIXED_LETTER_OPT_RE =
  /^(?:(?:picture|image|photo|drawing|figure|diagram|option|panel|sentence|text|person|passage|notice|tranh|hình|ảnh|khung|đoạn|câu)\s+)?[A-H](?:[.)])?$/i;

function shouldLockArenaOptionShuffle(q) {
  const opts = Array.isArray(q?.options) ? q.options : [];
  if (opts.length === 0) return false;
  if (Array.isArray(q?.option_images) && q.option_images.some(Boolean)) return false;
  if (opts.some((opt) => /```svg\b|<svg\b/i.test(String(opt || '')))) return false;
  if (opts.length >= 7) {
    return true;
  }
  if (opts.every((opt) => ARENA_FIXED_LETTER_OPT_RE.test(String(opt || '').trim()))) {
    return true;
  }
  const combined = `${q?.passage || ''}\n${q?.content || ''}`;
  if (/```svg\b|<svg\b/i.test(combined) && />A<[\s\S]*>B<[\s\S]*>C</.test(combined)) {
    return true;
  }
  return false;
}

export function shuffleArenaQuestionOptions(q) {
  const qType = String(q?.question_type || 'mcq');
  const opts = Array.isArray(q?.options) ? [...q.options] : [];
  if ((qType !== 'mcq' && qType !== 'multi_select') || opts.length <= 1 || shouldLockArenaOptionShuffle(q)) {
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
    ...(Array.isArray(q.option_images)
      ? { option_images: order.map((oldIdx) => q.option_images[oldIdx] ?? null) }
      : {}),
    ...(Array.isArray(q.option_image_prompts)
      ? { option_image_prompts: order.map((oldIdx) => q.option_image_prompts[oldIdx] ?? '') }
      : {}),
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

export function computeArenaRaceScore(allMyAns, questionCount, timing = null) {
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

export function stripArenaQuestion(q, includeSecrets = false) {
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
    option_images: Array.isArray(q.option_images) ? q.option_images : null,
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

export function drawRandomArenaPowerUp() {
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

export async function ensureArenaPublicRoomsTable(env) {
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

export async function cleanupExpiredArenaPublicRooms(env) {
  if (!env?.DB) return;
  const cutoffMs = Date.now() - 2 * 60 * 60 * 1000;
  await env.DB.prepare(
    "DELETE FROM arena_public_rooms WHERE status = 'finished' OR updated_at_ms < ?",
  )
    .bind(cutoffMs)
    .run()
    .catch(() => {});
}

export async function deletePublicArenaRoomFromD1(env, roomCode) {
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

export async function syncPublicArenaRoomToD1(env, meta, playerCount = 0) {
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
      meta.studyTrack === 'thpt' || meta.studyTrack === 'english' || meta.studyTrack === 'university'
        ? meta.studyTrack
        : resolveWorkerCourseStudyTrack({ code: meta.courseCode });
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
