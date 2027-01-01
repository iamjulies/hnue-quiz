import { lintQuizDraftDetailed, type QuizTroubleshootIssue } from '../../lib/editorTroubleshoot';
import { moderateQuizForPublish } from '../../lib/quizModeration';
import { getQuestionMaxWeight, isMatrixTheoryCourseContext } from '../../lib/scoring';
import type { DraftQuestion, Visibility } from '../../types/database';

export function runCombinedQuizLint(params: {
  title: string;
  description: string;
  courseId: string;
  courseCode?: string | null;
  courseName?: string | null;
  questions: DraftQuestion[];
  visibility: Visibility;
}): QuizTroubleshootIssue[] {
  const baseIssues = lintQuizDraftDetailed({
    title: params.title,
    courseId: params.courseId,
    questions: params.questions,
    visibility: params.visibility,
  });
  const mod = moderateQuizForPublish({
    title: params.title,
    description: params.description,
    questions: params.questions,
    visibility: params.visibility,
    courseCode: params.courseCode,
    courseName: params.courseName,
  });
  const merged: QuizTroubleshootIssue[] = [...baseIssues];
  mod.issues.forEach((mIssue, mIdx) => {
    const mTempId = mIssue.tempId || 'quiz';
    const alreadyListed = merged.some(
      (b) =>
        b.tempId === mTempId &&
        (b.message === mIssue.message ||
          (mIssue.category === 'structure' &&
            (b.kind === 'latex' || b.kind === 'duplicate_option' || b.kind === 'structure'))),
    );
    if (!alreadyListed) {
      merged.push({
        id: `mod-${mTempId}-${mIdx}`,
        tempId: mTempId,
        qIndex: Math.max(0, (mIssue.questionNumber ?? 1) - 1),
        severity: mIssue.category === 'structure' ? 'error' : 'warning',
        kind: mIssue.category === 'structure' ? 'structure' : 'metadata',
        message: mIssue.message,
      });
    }
  });
  merged.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    return a.qIndex - b.qIndex;
  });
  return merged;
}

export function computeLintHighlightsByTempId(
  inspectIssuesMode: boolean,
  lintIssues: QuizTroubleshootIssue[] | null,
): Map<string, { hasIssue: boolean; optionWarnings: Record<number, string> }> {
  const map = new Map<string, { hasIssue: boolean; optionWarnings: Record<number, string> }>();
  if (!inspectIssuesMode || !lintIssues || lintIssues.length === 0) return map;

  for (const issue of lintIssues) {
    if (!issue.tempId || issue.tempId === 'quiz') continue;
    const entry = map.get(issue.tempId) ?? { hasIssue: true, optionWarnings: {} };
    entry.hasIssue = true;

    const cleanMsg = issue.message.replace(/^Câu\s+\d+\s*:\s*/i, '');
    if (
      typeof issue.optionIndex === 'number' &&
      issue.optionIndex >= 0 &&
      issue.optionIndex < 10 &&
      !entry.optionWarnings[issue.optionIndex]
    ) {
      entry.optionWarnings[issue.optionIndex] = cleanMsg;
    }
    const optMatches = [...issue.message.matchAll(/Phương\s+án\s+([A-F])\b/gi)];
    for (const m of optMatches) {
      const idx = m[1].toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < 6 && !entry.optionWarnings[idx]) {
        entry.optionWarnings[idx] = cleanMsg;
      }
    }
    const tfMatches = [...issue.message.matchAll(/(?:Ý|Mệnh\s+đề)\s+([a-j])\)?/gi)];
    for (const m of tfMatches) {
      const idx = m[1].toLowerCase().charCodeAt(0) - 97;
      if (idx >= 0 && idx < 10 && !entry.optionWarnings[idx]) {
        entry.optionWarnings[idx] = cleanMsg;
      }
    }
    map.set(issue.tempId, entry);
  }
  return map;
}

export interface QuizQuestionSummary {
  total: number;
  mcq: number;
  multiSelect: number;
  tf: number;
  short: number;
  dropdown: number;
  writing: number;
  totalWeight: number;
}

export function computeQuizQuestionSummary(
  questions: DraftQuestion[],
  courseCode: string | undefined,
  courseName: string,
  title: string,
): QuizQuestionSummary {
  let mcq = 0;
  let multiSelect = 0;
  let tf = 0;
  let short = 0;
  let dropdown = 0;
  let writing = 0;
  let totalWeight = 0;
  const isMatrixTheoryCourse = isMatrixTheoryCourseContext({
    courseCode,
    courseName,
    title,
  });

  for (const q of questions) {
    if (q.question_type === 'true_false') tf += 1;
    else if (q.question_type === 'short_answer') short += 1;
    else if (q.question_type === 'multi_select') multiSelect += 1;
    else if (q.question_type === 'dropdown_match') dropdown += 1;
    else if (q.question_type === 'writing') writing += 1;
    else mcq += 1;

    totalWeight +=
      q.question_type === 'short_answer' && isMatrixTheoryCourse
        ? 2
        : getQuestionMaxWeight({
            question_type: q.question_type,
            options: q.options,
          });
  }
  return { total: questions.length, mcq, multiSelect, tf, short, dropdown, writing, totalWeight };
}
