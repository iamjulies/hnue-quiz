import {
  BOOLEAN_COLUMNS,
  JSON_COLUMNS,
  USER_BOOLEAN_COLUMNS,
  USER_JSON_COLUMNS,
} from './constants.js';

export function parseValueLiteral(raw) {
  if (raw === 'true') return 1;
  if (raw === 'false') return 0;
  if (raw === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
}

export function splitTopLevelCommas(str) {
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

export function parseRowFields(row) {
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

export function pickColumns(obj, colList) {
  if (!obj || typeof obj !== 'object') return obj;
  if (!colList || colList.includes('*')) return obj;
  const out = {};
  for (const c of colList) {
    if (c in obj) out[c] = obj[c];
  }
  return out;
}

export function expandQuestionTypesSummary(summary, fallbackCount = 0) {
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

export function parseUserRowFields(row) {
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

export function normalizeCompactAttemptAnswers(rawAnswers, attemptId, fallbackCreatedAt) {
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

export function parseAttemptAnswersJson(rawAnswersJson, fallbackAttemptId = '') {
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

export function normalizeGradeLevelWorker(val) {
  if (typeof val !== 'string') return null;
  const clean = val.trim().toLowerCase();
  if (clean === '10' || clean === '11' || clean === '12' || clean === 'thptqg') return clean;
  return null;
}

export function isThptWorkerCourseRow(course) {
  if (!course) return false;
  const code = String(course.code || '').trim().toUpperCase();
  const school = String(course.school || '').trim();
  return school === 'Ôn thi THPT Quốc gia' || code.startsWith('THPT-');
}

export function isEnglishWorkerCourseRow(course) {
  if (!course) return false;
  const code = String(course.code || '').trim().toUpperCase();
  const school = String(course.school || '').trim();
  return school === 'Ôn thi Tiếng Anh Quốc tế' || code.startsWith('ENG-');
}

export function isBridgedEnglishWorkerCourseCode(courseCode) {
  const code = String(courseCode || '').trim().replace(/\s+/g, '').toUpperCase();
  return /^ENGL10[1-5]E?$/.test(code);
}

export function resolveWorkerCourseStudyTrack(course) {
  if (isThptWorkerCourseRow(course)) return 'thpt';
  if (isEnglishWorkerCourseRow(course)) return 'english';
  return 'university';
}

export function matchesWorkerStudyTrack(course, track) {
  if (!track) return true;
  if (track === 'thpt') return isThptWorkerCourseRow(course);
  if (track === 'english') {
    return isEnglishWorkerCourseRow(course) || isBridgedEnglishWorkerCourseCode(course?.code);
  }
  return !isThptWorkerCourseRow(course) && !isEnglishWorkerCourseRow(course);
}
