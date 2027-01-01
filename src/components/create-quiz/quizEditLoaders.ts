import { isAdminEmail } from '../../lib/admin';
import { invalidateCache } from '../../lib/cache';
import { cfContent, cfReports, isCfPrimaryActive } from '../../lib/cfDataApi';
import { HNUE_SCHOOL_NAME } from '../../lib/courses';
import {
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  hasOptionImages,
  hasSvgInQuestionOptions,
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
    const isWriting = item.question_type === 'writing';
    if (isWriting) {
      return {
        tempId: item.id,
        question_type: 'writing',
        passage: item.passage || '',
        content: item.content,
        options: [],
        correct_index: 0,
        explanation: item.explanation || '',
        difficulty: item.difficulty,
        image_url: item.image_url || null,
      };
    }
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
    const keepThreeMcq =
      !isTf &&
      opts.length === 3 &&
      (opts.every((o) => o.trim().length > 0) ||
        hasSvgInQuestionOptions(opts) ||
        hasOptionImages(item.option_images) ||
        (Array.isArray(item.option_image_prompts) && item.option_image_prompts.length === 3) ||
        /```audio\b/i.test(item.passage || ''));
    const minOpts = isTf ? TRUE_FALSE_MIN_SUB_ITEMS : keepThreeMcq ? 3 : 4;
    while (opts.length < minOpts) opts.push('');
    const finalOpts = isTf
      ? opts.slice(0, TRUE_FALSE_MAX_SUB_ITEMS)
      : opts.slice(0, Math.max(minOpts, Math.min(8, opts.length)));
    return {
      tempId: item.id,
      question_type: isTf ? 'true_false' : 'mcq',
      passage: item.passage || '',
      content: item.content,
      options: finalOpts,
      ...(Array.isArray(item.option_images) && item.option_images.some(Boolean)
        ? { option_images: item.option_images.slice(0, finalOpts.length) }
        : {}),
      ...(Array.isArray(item.option_image_prompts) && item.option_image_prompts.some((p) => p?.trim())
        ? { option_image_prompts: item.option_image_prompts.slice(0, finalOpts.length) }
        : {}),
      correct_index: item.correct_index,
      ...(isTf
        ? {
            tf_answers: getNormalizedTrueFalseAnswers({
              tf_answers: item.tf_answers,
              options: finalOpts,
            }),
          }
        : {}),
      explanation: item.explanation || '',
      difficulty: item.difficulty,
      image_url: item.image_url || null,
    };
  });
}

function extractEditLoadErrorMessage(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (
    typeof err === 'object' &&
    'message' in err &&
    typeof (err as { message?: unknown }).message === 'string'
  ) {
    return (err as { message: string }).message;
  }
  return String(err);
}

function formatEditLoadError(
  cfError: unknown,
  supabaseQuizError: unknown,
  supabaseQuestionsError: unknown,
): string {
  const raw =
    extractEditLoadErrorMessage(cfError) ||
    extractEditLoadErrorMessage(supabaseQuizError) ||
    extractEditLoadErrorMessage(supabaseQuestionsError);
  const lower = raw.toLowerCase();

  if (lower.includes('forbidden') || lower.includes('403') || lower.includes('permission')) {
    return 'Bạn không có quyền chỉnh sửa bộ đề này (403 Forbidden).';
  }
  if (
    lower.includes('missing authenticated supabase session token') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('jwt')
  ) {
    return 'Phiên đăng nhập đã hết hạn hoặc chưa đăng nhập. Vui lòng đăng nhập lại để chỉnh sửa bộ đề.';
  }
  if (
    lower.includes('not found') ||
    lower.includes('404') ||
    lower.includes('pgrst116') ||
    lower.includes('no rows')
  ) {
    return 'Không tìm thấy bộ đề này (404). Có thể đề đã bị xóa hoặc đường dẫn không đúng.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('err_')
  ) {
    return `Lỗi kết nối mạng khi tải bộ đề (${raw}). Vui lòng thử lại.`;
  }
  if (raw) {
    return `Không thể tải bộ đề để chỉnh sửa (${raw}).`;
  }
  return 'Không tìm thấy bộ đề hoặc không thể tải dữ liệu chỉnh sửa.';
}

export async function fetchQuizAndQuestionsForEdit(quizId: string): Promise<{
  quiz: Quiz | null;
  questions: Question[] | null;
  error?: string | null;
}> {
  let cfError: unknown = null;

  if (isCfPrimaryActive()) {
    try {
      const res = await cfContent.getQuizForEdit(quizId);
      if (res?.quiz) {
        const d1Questions = Array.isArray(res.questions) ? res.questions : [];
        if (d1Questions.length > 0 || Number(res.quiz.question_count ?? 0) === 0) {
          return { quiz: res.quiz, questions: d1Questions, error: null };
        }
        // D1 có metadata đề nhưng chưa đồng bộ bảng questions: thử đọc bổ sung từ Supabase
        try {
          const sbQsRes = await supabase
            .from('questions')
            .select('*')
            .eq('quiz_id', quizId)
            .order('order_index');
          if (!sbQsRes.error && Array.isArray(sbQsRes.data) && sbQsRes.data.length > 0) {
            return {
              quiz: res.quiz,
              questions: sbQsRes.data as Question[],
              error: null,
            };
          }
        } catch {
          // ignore fallback questions lookup failure and return D1 payload
        }
        return { quiz: res.quiz, questions: d1Questions, error: null };
      }
      cfError = new Error('Quiz not found in D1');
    } catch (err) {
      cfError = err;
      console.warn('[fetchQuizAndQuestionsForEdit] CF D1 fallback to Supabase:', err);
    }
  }

  try {
    const [qRes, qsRes] = await Promise.all([
      supabase.from('quizzes').select('*').eq('id', quizId).single(),
      supabase.from('questions').select('*').eq('quiz_id', quizId).order('order_index'),
    ]);

    if (qRes.data && !qsRes.error) {
      return {
        quiz: qRes.data as Quiz,
        questions: (qsRes.data ?? []) as Question[],
        error: null,
      };
    }

    return {
      quiz: null,
      questions: null,
      error: formatEditLoadError(cfError, qRes.error, qsRes.error),
    };
  } catch (sbErr) {
    return {
      quiz: null,
      questions: null,
      error: formatEditLoadError(cfError, sbErr, null),
    };
  }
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
