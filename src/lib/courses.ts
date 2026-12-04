import { supabase } from './supabase';
import type { Course } from '../types/database';

export const COURSES_CACHE_KEY = 'courses:all';

/** Fetch all courses ordered by official flag then code. */
export async function fetchAllCourses(): Promise<Course[]> {
  const { data, error } = await supabase
    .from('courses')
    .select('*')
    .order('is_official', { ascending: false })
    .order('code');
  if (error) throw error;
  return (data as Course[]) ?? [];
}

export const ARCHIVED_LEGACY_CATEGORY = 'Lưu trữ (Mã cũ)';

export const COURSE_CATEGORIES = [
  'Chuyên ngành Hóa học',
  'Nghiệp vụ Sư phạm',
  'Lý luận & Môn chung',
  'Toán - Tin & Ngoại ngữ',
  'GD Quốc phòng',
  'Tự chọn / Ngành & Trường khác',
] as const;

export const CUSTOM_COURSE_DEFAULT_CATEGORY = 'Tự chọn / Ngành & Trường khác';

export const COURSE_FILTER_TABS = ['Tất cả', ...COURSE_CATEGORIES] as const;

export function filterVisibleCourses(
  courses: Course[],
  keepCourseIds: Array<string | null | undefined> = [],
): Course[] {
  const keepSet = new Set(keepCourseIds.filter((id): id is string => Boolean(id)));
  return courses.filter((c) => c.category !== ARCHIVED_LEGACY_CATEGORY || keepSet.has(c.id));
}

export function groupCoursesByCategory(
  courses: Course[],
): Array<{ category: string; items: Course[] }> {
  const map = new Map<string, Course[]>();
  for (const cat of COURSE_CATEGORIES) {
    map.set(cat, []);
  }
  for (const c of courses) {
    const key = map.has(c.category) ? c.category : CUSTOM_COURSE_DEFAULT_CATEGORY;
    map.get(key)!.push(c);
  }
  return Array.from(map.entries())
    .filter(([, items]) => items.length > 0)
    .map(([category, items]) => ({ category, items }));
}

export function validateNewCourse(
  params: { code: string; name: string },
  existingCourses: Course[],
  customCoursesCount: number,
): string | null {
  const codeClean = params.code.trim().toUpperCase();
  const nameClean = params.name.trim();

  if (customCoursesCount >= 5) {
    return 'Bạn đã đạt giới hạn tối đa 5 học phần tự thêm.';
  }
  if (codeClean.length < 3 || codeClean.length > 15) {
    return 'Mã học phần phải dài từ 3 đến 15 ký tự (VD: CHEM463E, BIO101).';
  }
  if (nameClean.length < 3 || nameClean.length > 80) {
    return 'Tên học phần phải dài từ 3 đến 80 ký tự.';
  }
  if (existingCourses.some((c) => c.code.trim().toUpperCase() === codeClean)) {
    return `Mã học phần "${codeClean}" đã tồn tại trong danh sách.`;
  }
  if (existingCourses.some((c) => c.name.trim().toLowerCase() === nameClean.toLowerCase())) {
    return `Học phần "${nameClean}" đã tồn tại trong danh sách.`;
  }
  return null;
}
