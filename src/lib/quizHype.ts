import { invalidateCache } from './cache';
import { markR2CatalogJustUpdated, supabase } from './supabase';
import { cfContent, isCfPrimaryActive } from './cfDataApi';
import type { Quiz } from '../types/database';

export function canQuizBeHyped(
  quiz: Pick<Quiz, 'visibility' | 'is_archived' | 'question_count'>,
): boolean {
  return quiz.visibility === 'public' && !quiz.is_archived && (quiz.question_count ?? 0) >= 10;
}

export function applyQuizHypeState<T extends Pick<Quiz, 'id' | 'course_id' | 'is_author_featured'>>(
  items: T[],
  quiz: Pick<Quiz, 'id' | 'course_id'>,
  nextFeatured: boolean,
): T[] {
  return items.map((item) => {
    if (item.id === quiz.id) {
      return { ...item, is_author_featured: nextFeatured };
    }
    if (nextFeatured && quiz.course_id && item.course_id === quiz.course_id) {
      return { ...item, is_author_featured: false };
    }
    return item;
  });
}

export async function toggleQuizAuthorHype(
  quiz: Pick<
    Quiz,
    'id' | 'course_id' | 'visibility' | 'is_archived' | 'question_count' | 'is_author_featured'
  >,
  userId: string,
): Promise<boolean> {
  const nextFeatured = !Boolean(quiz.is_author_featured);
  if (nextFeatured && !canQuizBeHyped(quiz)) {
    throw new Error('Chỉ có thể Hype bộ đề Công khai, chưa lưu trữ và có ít nhất 10 câu.');
  }

  if (isCfPrimaryActive()) {
    await cfContent.hypeQuiz(quiz.id, nextFeatured);
    markR2CatalogJustUpdated();
    invalidateCache('dashboard:');
    invalidateCache('quizzes:');
    invalidateCache('courses:');
    return nextFeatured;
  }

  if (nextFeatured && quiz.course_id) {
    const { error: clearErr } = await supabase
      .from('quizzes')
      .update({ is_author_featured: false })
      .eq('author_id', userId)
      .eq('course_id', quiz.course_id)
      .eq('is_author_featured', true)
      .neq('id', quiz.id);
    if (clearErr) throw clearErr;
  }

  const { error } = await supabase
    .from('quizzes')
    .update({ is_author_featured: nextFeatured, updated_at: new Date().toISOString() })
    .eq('id', quiz.id);
  if (error) throw error;

  markR2CatalogJustUpdated();
  invalidateCache('dashboard:');
  invalidateCache('quizzes:');
  invalidateCache('courses:');

  return nextFeatured;
}
