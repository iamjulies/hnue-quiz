import { supabase } from '../../lib/supabase';
import { cfContent, isCfPrimaryActive } from '../../lib/cfDataApi';
import {
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
} from '../../lib/scoring';
import type { QuizPurpose } from '../../lib/ai';
import type {
  Difficulty,
  DraftQuestion,
  GradeLevel,
  QuizLanguage,
  Visibility,
} from '../../types/database';
import { makeShareCode } from './quizDraftHelpers';

export type PreparedQuestionRow = Record<string, unknown>;

export function prepareQuestionRowsForSave(questions: DraftQuestion[]): PreparedQuestionRow[] {
  return questions.map((q, idx) => {
    const isTf = q.question_type === 'true_false';
    const isShort = q.question_type === 'short_answer';
    const isMulti = q.question_type === 'multi_select';
    const isDropdown = q.question_type === 'dropdown_match';
    const isWriting = q.question_type === 'writing';
    const sanitizeImageUrl = (): string | null => {
      const trimmed = q.image_url?.trim() || null;
      if (trimmed && /^data:image\//i.test(trimmed)) {
        throw new Error(
          `Câu ${idx + 1}: không hỗ trợ lưu ảnh dạng base64 trực tiếp; vui lòng dán link URL ảnh ngoài để tránh nặng dữ liệu.`,
        );
      }
      return trimmed;
    };

    if (isWriting) {
      return {
        question_type: 'writing',
        passage: (q.passage?.trim() || '').normalize('NFC'),
        content: (q.content.trim() || `Writing Task ${idx + 1}`).normalize('NFC'),
        options: [],
        correct_index: 0,
        correct_indices: null,
        tf_answers: null,
        short_answers: null,
        match_items: null,
        explanation: q.explanation.trim().normalize('NFC'),
        difficulty: q.difficulty,
        image_url: sanitizeImageUrl(),
        order_index: idx,
      };
    }

    if (isShort) {
      const cleanShorts = getNormalizedShortAnswers({ short_answers: q.short_answers });
      if (cleanShorts.length === 0) {
        throw new Error(`Câu ${idx + 1} (Trả lời ngắn): vui lòng nhập ít nhất 1 đáp án chuẩn.`);
      }
      return {
        question_type: 'short_answer',
        passage: (q.passage?.trim() || '').normalize('NFC'),
        content: (q.content.trim() || `Câu hỏi ${idx + 1}`).normalize('NFC'),
        options: [],
        correct_index: 0,
        correct_indices: null,
        tf_answers: null,
        short_answers: cleanShorts,
        match_items: null,
        explanation: q.explanation.trim().normalize('NFC'),
        difficulty: q.difficulty,
        image_url: sanitizeImageUrl(),
        order_index: idx,
      };
    }

    if (isDropdown) {
      const cleanItems = getNormalizedMatchItems({ match_items: q.match_items }).map((m) => ({
        label: m.label.normalize('NFC'),
        choices: m.choices.map((c) => c.normalize('NFC')),
        answer: m.answer.normalize('NFC'),
      }));
      if (
        cleanItems.length < 2 ||
        cleanItems.some((m) => !m.label || m.choices.length < 2 || !m.choices.includes(m.answer))
      ) {
        throw new Error(
          `Câu ${idx + 1} (Dropdown): cần ít nhất 2 dòng hợp lệ, mỗi dòng có nhãn, ≥ 2 lựa chọn và đáp án nằm trong lựa chọn.`,
        );
      }
      return {
        question_type: 'dropdown_match',
        passage: (q.passage?.trim() || '').normalize('NFC'),
        content: (q.content.trim() || `Câu hỏi ${idx + 1}`).normalize('NFC'),
        options: [],
        correct_index: 0,
        correct_indices: null,
        tf_answers: null,
        short_answers: null,
        match_items: cleanItems,
        explanation: q.explanation.trim().normalize('NFC'),
        difficulty: q.difficulty,
        image_url: sanitizeImageUrl(),
        order_index: idx,
      };
    }

    const cleanOpts = q.options.map((o, oi) =>
      (
        o.trim() ||
        (isTf ? `Nhận định ${getTrueFalseSubLabel(oi)})` : `Phương án ${oi + 1}`)
      ).normalize('NFC'),
    );
    const cleanCorrectIndices = isMulti
      ? getNormalizedCorrectIndices({
          correct_indices: q.correct_indices,
          options: cleanOpts,
        })
      : null;
    if (isMulti && (!cleanCorrectIndices || cleanCorrectIndices.length === 0)) {
      throw new Error(`Câu ${idx + 1} (Chọn nhiều): vui lòng chọn ít nhất 1 đáp án đúng.`);
    }

    const cleanOptionImages =
      !isTf && !isMulti && Array.isArray(q.option_images)
        ? cleanOpts.map((_, oi) => {
            const rawUrl = q.option_images?.[oi];
            if (typeof rawUrl !== 'string') return null;
            const trimmed = rawUrl.trim();
            return trimmed && !/^data:image\//i.test(trimmed) ? trimmed : null;
          })
        : null;
    const hasCleanOptionImages = Boolean(cleanOptionImages?.some(Boolean));

    const cleanOptionImagePrompts =
      !isTf && !isMulti && Array.isArray(q.option_image_prompts)
        ? cleanOpts.map((_, oi) => String(q.option_image_prompts?.[oi] ?? '').trim().normalize('NFC'))
        : null;
    const hasCleanOptionImagePrompts = Boolean(cleanOptionImagePrompts?.some(Boolean));

    return {
      question_type: isTf ? 'true_false' : isMulti ? 'multi_select' : 'mcq',
      passage: (q.passage?.trim() || '').normalize('NFC'),
      content: (q.content.trim() || `Câu hỏi ${idx + 1}`).normalize('NFC'),
      options: cleanOpts,
      option_images: hasCleanOptionImages ? cleanOptionImages : null,
      option_image_prompts: hasCleanOptionImagePrompts ? cleanOptionImagePrompts : null,
      correct_index: isTf ? 0 : isMulti ? (cleanCorrectIndices?.[0] ?? 0) : q.correct_index,
      correct_indices: isMulti ? cleanCorrectIndices : null,
      tf_answers: isTf
        ? getNormalizedTrueFalseAnswers({ tf_answers: q.tf_answers, options: cleanOpts })
        : null,
      short_answers: null,
      match_items: null,
      explanation: q.explanation.trim().normalize('NFC'),
      difficulty: q.difficulty,
      image_url: sanitizeImageUrl(),
      order_index: idx,
    };
  });
}

export async function persistQuizWithQuestions(params: {
  isEditing: boolean;
  quizId?: string;
  userId: string;
  courseId: string;
  cleanTitle: string;
  cleanDescription: string;
  effectiveVisibility: Visibility;
  quizDifficulty: Difficulty;
  quizLanguage: QuizLanguage;
  quizPurpose: QuizPurpose;
  isThptCourse: boolean;
  gradeLevel: GradeLevel;
  isArchived: boolean;
  timeLimit: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  activeTab: 'ai' | 'prompt' | 'manual';
  questions: DraftQuestion[];
  preparedQuestionRows: PreparedQuestionRow[];
}): Promise<{ savedQuizId: string; useCfPrimary: boolean }> {
  const {
    isEditing,
    quizId,
    userId,
    courseId,
    cleanTitle,
    cleanDescription,
    effectiveVisibility,
    quizDifficulty,
    quizLanguage,
    quizPurpose,
    isThptCourse,
    gradeLevel,
    isArchived,
    timeLimit,
    shuffleQuestions,
    shuffleOptions,
    activeTab,
    questions,
    preparedQuestionRows,
  } = params;

  let savedQuizId = quizId;
  let newlyCreatedQuizId: string | null = null;
  let existingQuestionIdSet = new Set<string>();
  const useCfPrimary = isCfPrimaryActive();

  if (useCfPrimary) {
    const cfResult = await cfContent.saveQuizWithQuestions({
      quiz: {
        ...(isEditing && quizId ? { id: quizId } : {}),
        course_id: courseId || null,
        title: cleanTitle,
        description: cleanDescription,
        visibility: effectiveVisibility,
        difficulty: quizDifficulty,
        language: quizLanguage,
        purpose: quizPurpose,
        grade_level: isThptCourse ? gradeLevel : null,
        is_archived: isArchived,
        ...(isEditing ? {} : { share_code: makeShareCode() }),
        time_limit_minutes: timeLimit,
        shuffle_questions: shuffleQuestions,
        shuffle_options: shuffleOptions,
        source_type: activeTab === 'ai' ? 'ai' : activeTab === 'prompt' ? 'prompt' : 'manual',
      },
      questions: preparedQuestionRows.map((row, idx) => ({
        ...row,
        id: questions[idx]?.tempId,
      })),
    });
    savedQuizId = cfResult.id;
    return { savedQuizId: savedQuizId!, useCfPrimary };
  }

  try {
    if (isEditing && quizId) {
      const { error: uErr } = await supabase
        .from('quizzes')
        .update({
          course_id: courseId || null,
          title: cleanTitle,
          description: cleanDescription,
          visibility: effectiveVisibility,
          difficulty: quizDifficulty,
          language: quizLanguage,
          purpose: quizPurpose,
          grade_level: isThptCourse ? gradeLevel : null,
          is_archived: isArchived,
          time_limit_minutes: timeLimit,
          shuffle_questions: shuffleQuestions,
          shuffle_options: shuffleOptions,
          updated_at: new Date().toISOString(),
        })
        .eq('id', quizId);
      if (uErr) throw uErr;

      const { data: existingRows, error: exErr } = await supabase
        .from('questions')
        .select('id')
        .eq('quiz_id', quizId);
      if (exErr) throw exErr;
      existingQuestionIdSet = new Set((existingRows ?? []).map((r) => r.id));
    } else {
      const { data: created, error: cErr } = await supabase
        .from('quizzes')
        .insert({
          course_id: courseId || null,
          title: cleanTitle,
          description: cleanDescription,
          author_id: userId,
          visibility: effectiveVisibility,
          difficulty: quizDifficulty,
          language: quizLanguage,
          purpose: quizPurpose,
          grade_level: isThptCourse ? gradeLevel : null,
          is_archived: isArchived,
          share_code: makeShareCode(),
          time_limit_minutes: timeLimit,
          shuffle_questions: shuffleQuestions,
          shuffle_options: shuffleOptions,
          source_type: activeTab === 'ai' ? 'ai' : activeTab === 'prompt' ? 'prompt' : 'manual',
          is_official: false,
        })
        .select('id')
        .single();

      if (cErr || !created) throw cErr || new Error('Không thể tạo bộ đề.');
      savedQuizId = created.id;
      newlyCreatedQuizId = created.id;
    }

    const rows = preparedQuestionRows.map((row) => {
      const { option_images: _oi, option_image_prompts: _oip, ...supaSafeRow } = row;
      return {
        quiz_id: savedQuizId!,
        ...supaSafeRow,
      };
    });

    const retainedIds = new Set<string>();
    const rowsToUpdate: Array<Record<string, unknown>> = [];
    const rowsToInsert: Array<Record<string, unknown>> = [];

    rows.forEach((row, idx) => {
      const candidateId = questions[idx]?.tempId;
      if (
        isEditing &&
        candidateId &&
        existingQuestionIdSet.has(candidateId) &&
        !retainedIds.has(candidateId)
      ) {
        retainedIds.add(candidateId);
        rowsToUpdate.push({ id: candidateId, ...row });
      } else {
        rowsToInsert.push(row);
      }
    });

    if (isEditing && quizId) {
      const idsToDelete = Array.from(existingQuestionIdSet).filter(
        (id) => !retainedIds.has(id),
      );
      if (idsToDelete.length > 0) {
        const { error: delErr } = await supabase
          .from('questions')
          .delete()
          .eq('quiz_id', quizId)
          .in('id', idsToDelete);
        if (delErr) throw delErr;
      }
      if (rowsToUpdate.length > 0) {
        const { error: upErr } = await supabase
          .from('questions')
          .upsert(rowsToUpdate, { onConflict: 'id' });
        if (upErr) throw upErr;
      }
      if (rowsToInsert.length > 0) {
        const { error: insErr } = await supabase.from('questions').insert(rowsToInsert);
        if (insErr) throw insErr;
      }
    } else if (rowsToInsert.length > 0) {
      const { error: qErr } = await supabase.from('questions').insert(rowsToInsert);
      if (qErr) throw qErr;
    }
  } catch (persistErr) {
    if (newlyCreatedQuizId) {
      try {
        await supabase.from('quizzes').delete().eq('id', newlyCreatedQuizId);
      } catch {
        // ignore rollback cleanup failure so original error is surfaced
      }
    }
    throw persistErr;
  }

  return { savedQuizId: savedQuizId!, useCfPrimary };
}

export function formatQuizSaveError(err: unknown): string {
  let msg = 'Có lỗi khi lưu bộ đề vào Supabase.';
  if (err instanceof Error && err.message) {
    msg = err.message;
  } else if (err && typeof err === 'object') {
    const pgErr = err as { message?: unknown; details?: unknown; hint?: unknown };
    const parts = [
      typeof pgErr.message === 'string' ? pgErr.message.trim() : '',
      typeof pgErr.details === 'string' ? pgErr.details.trim() : '',
      typeof pgErr.hint === 'string' ? pgErr.hint.trim() : '',
    ].filter(Boolean);
    if (parts.length > 0) {
      msg = parts.join(' — ');
    }
  }
  return msg;
}
