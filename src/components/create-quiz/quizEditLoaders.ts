import { isAdminEmail } from '../../lib/admin';
import { invalidateCache } from '../../lib/cache';
import { cfContent, cfReports, isCfPrimaryActive } from '../../lib/cfDataApi';
import { HNUE_SCHOOL_NAME } from '../../lib/courses';
import {
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from '../../lib/scoring';
import { supabase } from '../../lib/supabase';
import type {
  Course,
  DraftQuestion,
  Question,
  QuestionReport,
  Quiz,
} from '../../types/database';

export async function createQuickCourseRecord(params: {
  codeClean: string;
  nameClean: string;
  category: string;
  description: string;
  school?: string | null;
  userId: string;
}): Promise<Course> {
  const cleanSchool = params.school?.trim() || HNUE_SCHOOL_NAME;
  if (isCfPrimaryActive()) {
    return await cfContent.saveCourse({
      code: params.codeClean,
      name: params.nameClean,
      category: params.category,
      description: params.description.trim(),
      school: cleanSchool,
    });
  }

  const { data, error: insertError } = await supabase
    .from('courses')
    .insert({
      code: params.codeClean,
      name: params.nameClean,
      category: params.category,
      description: params.description.trim(),
      school: cleanSchool,
      created_by: params.userId,
      is_official: false,
    })
    .select('*')
    .single();

  if (insertError) {
    throw new Error(
      insertError.code === '23505'
        ? `Mã học phần "${params.codeClean}" đã tồn tại trong hệ thống.`
        : insertError.message,
    );
  }
  if (!data) {
    throw new Error('Không thể tạo học phần.');
  }
  return data as Course;
}

export function mapQuestionRowsToDraft(rows: Question[]): DraftQuestion[] {
  return rows.map((item) => {
    const opts = Array.isArray(item.options) ? [...item.options] : [];
    const isTf = item.question_type === 'true_false';
    const isShort = item.question_type === 'short_answer';
    const isMulti = item.question_type === 'multi_select';
    const isDropdown = item.question_type === 'dropdown_match';
    if (isShort) {
      const shorts = getNormalizedShortAnswers({ short_answers: item.short_answers });
      return {
        tempId: item.id,
        question_type: 'short_answer',
        passage: item.passage || '',
        content: item.content,
        options: [],
        correct_index: 0,
        short_answers: shorts.length > 0 ? shorts : ['0'],
        explanation: item.explanation || '',
        difficulty: item.difficulty,
        image_url: item.image_url || null,
      };
    }
    if (isDropdown) {
      const matchItems = getNormalizedMatchItems({ match_items: item.match_items });
      return {
        tempId: item.id,
        question_type: 'dropdown_match',
        passage: item.passage || '',
        content: item.content,
        options: [],
        correct_index: 0,
        match_items:
          matchItems.length >= 2
            ? matchItems
            : [
                { label: 'Mục 1', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
                { label: 'Mục 2', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
              ],
        explanation: item.explanation || '',
        difficulty: item.difficulty,
        image_url: item.image_url || null,
      };
    }
    if (isMulti) {
      while (opts.length < 2) opts.push('');
      const cappedMulti = opts.slice(0, 6);
      const correctIndices = getNormalizedCorrectIndices({
        correct_indices: item.correct_indices,
        options: cappedMulti,
      });
      return {
        tempId: item.id,
        question_type: 'multi_select',
        passage: item.passage || '',
        content: item.content,
        options: cappedMulti,
        correct_index: correctIndices[0] ?? 0,
        correct_indices: correctIndices.length > 0 ? correctIndices : [0],
        explanation: item.explanation || '',
        difficulty: item.difficulty,
        image_url: item.image_url || null,
      };
    }
    const minOpts = isTf ? TRUE_FALSE_MIN_SUB_ITEMS : 4;
    while (opts.length < minOpts) opts.push('');
    return {
      tempId: item.id,
      question_type: isTf ? 'true_false' : 'mcq',
      passage: item.passage || '',
      content: item.content,
      options: isTf ? opts.slice(0, TRUE_FALSE_MAX_SUB_ITEMS) : opts.slice(0, 4),
      correct_index: item.correct_index,
      ...(isTf
        ? {
            tf_answers: getNormalizedTrueFalseAnswers({
              tf_answers: item.tf_answers,
              options: opts.slice(0, TRUE_FALSE_MAX_SUB_ITEMS),
            }),
          }
        : {}),
      explanation: item.explanation || '',
      difficulty: item.difficulty,
      image_url: item.image_url || null,
    };
  });
}

export async function fetchQuizAndQuestionsForEdit(quizId: string): Promise<{
  quiz: Quiz | null;
  questions: Question[] | null;
}> {
  const [qRes, qsRes]: [
    { data: Quiz | null; error: unknown },
    { data: Question[] | null; error: unknown },
  ] = isCfPrimaryActive()
    ? await cfContent
        .getQuizForEdit(quizId)
        .then(
          (res): [
            { data: Quiz | null; error: unknown },
            { data: Question[] | null; error: unknown },
          ] => [
            { data: res.quiz, error: null },
            { data: res.questions, error: null },
          ],
        )
        .catch(
          (err): [
            { data: Quiz | null; error: unknown },
            { data: Question[] | null; error: unknown },
          ] => [
            { data: null, error: err },
            { data: null, error: err },
          ],
        )
    : await Promise.all([
        supabase.from('quizzes').select('*').eq('id', quizId).single(),
        supabase.from('questions').select('*').eq('quiz_id', quizId).order('order_index'),
      ]);

  return { quiz: qRes.data, questions: qsRes.data };
}

export async function fetchQuizReportsForEdit(params: {
  quizId: string;
  quizAuthorId?: string | null;
  userId?: string | null;
  userEmail?: string | null;
  questionIds: string[];
}): Promise<QuestionReport[]> {
  if (!params.userId || params.questionIds.length === 0) return [];
  if (params.quizAuthorId !== params.userId && !isAdminEmail(params.userEmail)) {
    return [];
  }
  if (isCfPrimaryActive()) {
    return await cfReports.listByQuiz(params.quizId).catch(() => []);
  }
  const { data: repData } = await supabase
    .from('question_reports')
    .select('*, reporter:profiles(id, full_name, student_class)')
    .in('question_id', params.questionIds)
    .order('created_at', { ascending: false });
  return (repData as QuestionReport[] | null) ?? [];
}

export async function resolveQuizReportRecord(
  reportId: string,
  resolutionNote: string | null,
): Promise<boolean> {
  if (isCfPrimaryActive()) {
    try {
      await cfReports.resolve(reportId, resolutionNote);
      invalidateCache('dashboard:');
      invalidateCache('admin:');
      window.dispatchEvent(
        new CustomEvent('hnue:reports-updated', {
          detail: { type: 'report_resolved', reportId },
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
  const { error: uErr } = await supabase
    .from('question_reports')
    .update({
      status: 'resolved',
      resolution_note: resolutionNote,
    })
    .eq('id', reportId);
  if (!uErr) {
    invalidateCache('dashboard:');
    invalidateCache('admin:');
    window.dispatchEvent(
      new CustomEvent('hnue:reports-updated', {
        detail: { type: 'report_resolved', reportId },
      }),
    );
  }
  return !uErr;
}
