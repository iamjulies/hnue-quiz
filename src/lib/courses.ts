import { fetchFromR2Cdn, queryPublicWithFallback, supabase } from './supabase';
import type { Course } from '../types/database';

export const COURSES_CACHE_KEY = 'courses:all';
export const COURSES_CACHE_TTL_MS = 30 * 1000;
export const COURSE_MATERIAL_COUNTS_CACHE_KEY = 'courses:material-counts';
export const COURSE_MATERIAL_COUNTS_CACHE_TTL_MS = 20 * 1000;
export const HNUE_SCHOOL_NAME = 'Trường Đại học Sư phạm Hà Nội';
export const THPT_SCHOOL_NAME = 'Ôn thi THPT Quốc gia';
export const ENGLISH_SCHOOL_NAME = 'Ôn thi Tiếng Anh Quốc tế';
export const SHARED_OTHER_SCHOOL_NAME = 'Dùng chung / Trường khác';

export type CourseSchoolScope = 'my_school' | 'hnue' | 'thpt' | 'english' | 'all';

export function isThptCourseContext(params?: {
  courseCode?: string | null;
  courseSchool?: string | null;
} | null): boolean {
  if (!params) return false;
  const code = (params.courseCode || '').trim().toUpperCase();
  const school = (params.courseSchool || '').trim();
  return school === THPT_SCHOOL_NAME || code.startsWith('THPT-');
}

export function isEnglishCourseContext(params?: {
  courseCode?: string | null;
  courseSchool?: string | null;
} | null): boolean {
  if (!params) return false;
  const code = (params.courseCode || '').trim().toUpperCase();
  const school = (params.courseSchool || '').trim();
  return school === ENGLISH_SCHOOL_NAME || code.startsWith('ENG-');
}

export function isBridgedEnglishCourseCode(courseCode?: string | null): boolean {
  const code = (courseCode || '').replace(/\s+/g, '').toUpperCase();
  return /^ENGL10[1-5]E?$/.test(code);
}

export function formatShortSchoolName(school?: string | null): string | null {
  const trimmed = school?.trim();
  if (!trimmed || trimmed === HNUE_SCHOOL_NAME) return null;
  if (trimmed === THPT_SCHOOL_NAME) return 'THPT Quốc gia';
  if (trimmed === ENGLISH_SCHOOL_NAME) return 'Tiếng Anh Quốc tế';
  return trimmed
    .replace(/^Trường Đại học\s+/i, 'ĐH ')
    .replace(/^Đại học\s+/i, 'ĐH ')
    .replace(/^Học viện\s+/i, 'HV ');
}

export function matchesCourseSchoolScope(
  courseSchool: string | null | undefined,
  scope: CourseSchoolScope,
  userSchool?: string | null,
): boolean {
  if (scope === 'all') return true;
  const normalizedCourseSchool = courseSchool?.trim() || HNUE_SCHOOL_NAME;
  if (normalizedCourseSchool === SHARED_OTHER_SCHOOL_NAME) return true;
  if (scope === 'hnue') {
    return normalizedCourseSchool === HNUE_SCHOOL_NAME;
  }
  if (scope === 'thpt') {
    return normalizedCourseSchool === THPT_SCHOOL_NAME;
  }
  if (scope === 'english') {
    return normalizedCourseSchool === ENGLISH_SCHOOL_NAME;
  }
  const targetSchool = userSchool?.trim() || HNUE_SCHOOL_NAME;
  return normalizedCourseSchool === targetSchool;
}

export interface CourseMaterialCount {
  quizzesCount: number;
  notesCount: number;
}

export type CourseMaterialCountsMap = Record<string, CourseMaterialCount>;

/** Fetch all courses ordered by official flag then code. */
export async function fetchAllCourses(options?: { bypassCache?: boolean }): Promise<Course[]> {
  if (!options?.bypassCache) {
    const cdnCourses = await fetchFromR2Cdn<Course[]>('catalog/courses.json');
    if (Array.isArray(cdnCourses) && cdnCourses.length > 0) {
      return cdnCourses;
    }
  }

  const runQuery = (client: typeof supabase) =>
    client
      .from('courses')
      .select('id, code, name, category, description, icon, color, is_official, school, created_by, created_at')
      .order('is_official', { ascending: false })
      .order('code');

  const { data, error } = options?.bypassCache
    ? await runQuery(supabase)
    : await queryPublicWithFallback(runQuery);
  if (error) throw error;
  return (data as Course[]) ?? [];
}

/** Counts public quizzes and study notes per course_id. */
export async function fetchCourseMaterialCounts(): Promise<CourseMaterialCountsMap> {
  const [quizzesRes, notesRes] = await Promise.all([
    queryPublicWithFallback((client) =>
      client
        .from('quizzes')
        .select('course_id')
        .eq('visibility', 'public')
        .not('course_id', 'is', null)
        .limit(1000),
    ),
    queryPublicWithFallback((client) =>
      client
        .from('study_notes')
        .select('course_id')
        .not('course_id', 'is', null)
        .limit(1000),
    ),
  ]);

  if (quizzesRes.error) throw quizzesRes.error;
  if (notesRes.error) throw notesRes.error;

  const counts: CourseMaterialCountsMap = {};

  for (const row of (quizzesRes.data as Array<{ course_id: string | null }>) ?? []) {
    if (!row.course_id) continue;
    if (!counts[row.course_id]) {
      counts[row.course_id] = { quizzesCount: 0, notesCount: 0 };
    }
    counts[row.course_id].quizzesCount += 1;
  }

  for (const row of (notesRes.data as Array<{ course_id: string | null }>) ?? []) {
    if (!row.course_id) continue;
    if (!counts[row.course_id]) {
      counts[row.course_id] = { quizzesCount: 0, notesCount: 0 };
    }
    counts[row.course_id].notesCount += 1;
  }

  return counts;
}

export function getCourseMaterialCount(
  counts: CourseMaterialCountsMap,
  courseId: string,
): CourseMaterialCount {
  return counts[courseId] ?? { quizzesCount: 0, notesCount: 0 };
}

/**
 * Sorts courses by:
 * 1) Total materials (public quizzes + study notes) descending
 * 2) Public quizzes count descending
 * 3) Official flag descending
 * 4) Course code ascending
 */
export function sortCoursesByMaterials(
  courses: Course[],
  counts: CourseMaterialCountsMap,
): Course[] {
  return [...courses].sort((a, b) => {
    const ca = getCourseMaterialCount(counts, a.id);
    const cb = getCourseMaterialCount(counts, b.id);
    const totalA = ca.quizzesCount + ca.notesCount;
    const totalB = cb.quizzesCount + cb.notesCount;
    if (totalB !== totalA) return totalB - totalA;
    if (cb.quizzesCount !== ca.quizzesCount) return cb.quizzesCount - ca.quizzesCount;
    if (a.is_official !== b.is_official) return a.is_official ? -1 : 1;
    return a.code.localeCompare(b.code);
  });
}

export const ARCHIVED_LEGACY_CATEGORY = 'Lưu trữ (Mã cũ)';

export const COURSE_CATEGORIES = [
  'Chuyên ngành Hóa học',
  'Nghiệp vụ Sư phạm',
  'Lý luận & Môn chung',
  'Toán - Tin & Ngoại ngữ',
  'GD Quốc phòng',
  'THPT • Toán & KHTN',
  'THPT • Văn & KHXH',
  'THPT • Ngoại ngữ - Tin - CN',
  'Tiếng Anh • Chứng chỉ Quốc tế',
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
  _customCoursesCount: number,
  options?: { excludeCourseId?: string },
): string | null {
  const codeClean = params.code.trim().toUpperCase();
  const nameClean = params.name.trim();
  const excludeId = options?.excludeCourseId;

  if (codeClean.length < 3 || codeClean.length > 15) {
    return 'Mã học phần phải dài từ 3 đến 15 ký tự (VD: CHEM463E, BIO101).';
  }
  if (nameClean.length < 3 || nameClean.length > 80) {
    return 'Tên học phần phải dài từ 3 đến 80 ký tự.';
  }
  const others = excludeId
    ? existingCourses.filter((c) => c.id !== excludeId)
    : existingCourses;
  const codeMatch = others.find((c) => c.code.trim().toUpperCase() === codeClean);
  if (codeMatch) {
    if (codeMatch.category === ARCHIVED_LEGACY_CATEGORY) {
      return `Mã học phần "${codeClean}" (${codeMatch.name}) đang nằm trong mục "${ARCHIVED_LEGACY_CATEGORY}" nên tạm ẩn. Hãy dùng mã khác (VD: thêm hậu tố) hoặc liên hệ quản trị viên khôi phục.`;
    }
    return `Mã học phần "${codeClean}" đã tồn tại trong danh sách.`;
  }
  const nameMatch = others.find(
    (c) => c.name.trim().toLowerCase() === nameClean.toLowerCase(),
  );
  if (nameMatch) {
    if (nameMatch.category === ARCHIVED_LEGACY_CATEGORY) {
      return `Học phần "${nameClean}" (mã ${nameMatch.code}) đang nằm trong mục "${ARCHIVED_LEGACY_CATEGORY}" nên tạm ẩn. Hãy đặt tên khác hoặc liên hệ quản trị viên khôi phục.`;
    }
    return `Học phần "${nameClean}" đã tồn tại trong danh sách.`;
  }
  return null;
}
