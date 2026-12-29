import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './auth';
import {
  ENGLISH_SCHOOL_NAME,
  isBridgedEnglishCourseCode,
  isEnglishCourseContext,
  isThptCourseContext,
  THPT_SCHOOL_NAME,
} from './courses';
import type { GradeLevel } from '../types/database';

export type StudyTrack = 'university' | 'thpt' | 'english';
export type StudySwitchMode = StudyTrack;

export const STUDY_TRACK_STORAGE_KEY = 'hnue:study-track';
export const THPT_TARGET_DATE_STORAGE_KEY = 'hnue:thpt-exam-target-date';
export const STUDY_TRACK_CHANGED_EVENT = 'hnue-study-track-changed';

export const UNIVERSITY_ORIGIN = 'https://hnue-quiz.iamjulies.id.vn';
export const THPT_ORIGIN = 'https://thpt-quiz.iamjulies.id.vn';
export const ENGLISH_ORIGIN = 'https://eng-quiz.iamjulies.id.vn';

export const GRADE_LEVEL_OPTIONS: ReadonlyArray<{
  value: GradeLevel;
  label: string;
  shortLabel: string;
}> = [
  { value: '10', label: 'Lớp 10', shortLabel: 'Lớp 10' },
  { value: '11', label: 'Lớp 11', shortLabel: 'Lớp 11' },
  { value: '12', label: 'Lớp 12', shortLabel: 'Lớp 12' },
  { value: 'thptqg', label: 'Ôn thi THPTQG', shortLabel: 'THPTQG' },
];

export function formatGradeLevelLabel(
  grade?: string | null,
  short = false,
): string | null {
  if (!grade) return null;
  const normalized = grade.trim().toLowerCase();
  const matched = GRADE_LEVEL_OPTIONS.find((item) => item.value === normalized);
  if (!matched) return null;
  return short ? matched.shortLabel : matched.label;
}

export function normalizeGradeLevel(grade?: unknown): GradeLevel | null {
  if (typeof grade !== 'string') return null;
  const clean = grade.trim().toLowerCase();
  if (clean === '10' || clean === '11' || clean === '12' || clean === 'thptqg') {
    return clean;
  }
  return null;
}

export interface BrandConfig {
  track: StudyTrack;
  name: string;
  shortBadge: string;
  subtitle: string;
  domainHost: string;
  siteOrigin: string;
  logoFile: string;
  faviconPath: string;
  defaultTitle: string;
  defaultDescription: string;
}

export function getBrandConfig(track: StudyTrack): BrandConfig {
  if (track === 'thpt') {
    return {
      track: 'thpt',
      name: 'THPT Quiz',
      shortBadge: '2025+',
      subtitle: 'Ôn thi Tốt nghiệp THPT • GDPT 2018',
      domainHost: 'thpt-quiz.iamjulies.id.vn',
      siteOrigin: THPT_ORIGIN,
      logoFile: 'logo-thpt.jpg',
      faviconPath: '/favicon-thpt.png',
      defaultTitle: 'THPT Quiz — Ôn Thi Tốt Nghiệp THPT 2025+ (GDPT 2018)',
      defaultDescription:
        'Nền tảng ôn thi Tốt nghiệp THPT Quốc gia 2025+ miễn phí. 11 môn GDPT 2018 (Lớp 10, 11, 12 & THPTQG), đề minh họa 3 phần chuẩn Bộ GD&ĐT, tính điểm Tốt nghiệp 50/50 & Tổ hợp Đại học.',
    };
  }
  if (track === 'english') {
    return {
      track: 'english',
      name: 'Eng Quiz',
      shortBadge: 'B1–C1',
      subtitle: 'Ôn thi Tiếng Anh • PET • TOEIC • VSTEP • IELTS',
      domainHost: 'eng-quiz.iamjulies.id.vn',
      siteOrigin: ENGLISH_ORIGIN,
      logoFile: 'logo.jpg',
      faviconPath: '/favicon-32x32-v2.png',
      defaultTitle: 'Eng Quiz — Ôn Thi Tiếng Anh Quốc Tế (PET • TOEIC • VSTEP • IELTS)',
      defaultDescription:
        'Nền tảng ôn thi Tiếng Anh Quốc tế miễn phí: Cambridge B1 Preliminary (PET), TOEIC Reading Part 5–7, VSTEP B1–C1, IELTS Reading và Grammar & Vocabulary.',
    };
  }
  return {
    track: 'university',
    name: 'HNUE Quiz',
    shortBadge: 'FREE',
    subtitle: 'Ôn thi trắc nghiệm • ĐHSP Hà Nội',
    domainHost: 'hnue-quiz.iamjulies.id.vn',
    siteOrigin: UNIVERSITY_ORIGIN,
    logoFile: 'logo.jpg',
    faviconPath: '/favicon-32x32-v2.png',
    defaultTitle: 'HNUE Quiz — Ôn Thi Trắc Nghiệm Trực Tuyến (ĐHSP Hà Nội)',
    defaultDescription:
      'Nền tảng ôn thi trắc nghiệm online miễn phí dành cho sinh viên ĐHSP Hà Nội. Tạo đề AI từ tài liệu, hiển thị công thức Toán/Hóa LaTeX, xuất đề PDF chuẩn A4 và chấm phiếu OMR.',
  };
}

export function isThptHostname(hostname?: string | null): boolean {
  const host = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : ''))
    .trim()
    .toLowerCase();
  return host === 'thpt-quiz.iamjulies.id.vn' || host === 'thpt.iamjulies.id.vn';
}

export function isEnglishHostname(hostname?: string | null): boolean {
  const host = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : ''))
    .trim()
    .toLowerCase();
  return host === 'eng-quiz.iamjulies.id.vn' || host === 'eng.iamjulies.id.vn';
}

export function isUniversityHostname(hostname?: string | null): boolean {
  const host = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : ''))
    .trim()
    .toLowerCase();
  return host === 'hnue-quiz.iamjulies.id.vn';
}

export function getHostLockedStudyTrack(hostname?: string | null): StudyTrack | null {
  if (isThptHostname(hostname)) return 'thpt';
  if (isEnglishHostname(hostname)) return 'english';
  if (isUniversityHostname(hostname)) return 'university';
  return null;
}

export function isProductionIamJuliesDomain(hostname?: string | null): boolean {
  const host = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : ''))
    .trim()
    .toLowerCase();
  return isThptHostname(host) || isEnglishHostname(host) || isUniversityHostname(host);
}

export function inferStudyTrackFromSchool(school?: string | null): StudyTrack {
  const trimmed = (school ?? '').trim();
  if (!trimmed) return 'university';
  if (trimmed === THPT_SCHOOL_NAME) return 'thpt';
  if (/\bthpt\b|trung\s*học\s*phổ\s*thông/i.test(trimmed)) return 'thpt';
  if (
    trimmed === ENGLISH_SCHOOL_NAME ||
    /tiếng\s*anh\s*quốc\s*tế|\beng\s*quiz\b|\bielts\b|\btoeic\b|\bvstep\b/i.test(trimmed)
  ) {
    return 'english';
  }
  return 'university';
}

export function getStoredStudyTrack(): StudyTrack | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STUDY_TRACK_STORAGE_KEY);
    if (raw === 'university' || raw === 'thpt' || raw === 'english') return raw;
    return null;
  } catch {
    return null;
  }
}

export function resolveEffectiveStudyTrack(school?: string | null): StudyTrack {
  const locked = getHostLockedStudyTrack();
  if (locked) return locked;
  return getStoredStudyTrack() ?? inferStudyTrackFromSchool(school);
}

export function setStudyTrack(track: StudyTrack): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STUDY_TRACK_STORAGE_KEY, track);
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(STUDY_TRACK_CHANGED_EVENT, { detail: track }));
}

const SAFE_CROSS_SUBDOMAIN_PATHS = [
  '/homepage',
  '/courses',
  '/create',
  '/notes',
  '/arena',
  '/gpa',
  '/leaderboard',
  '/omr',
  '/user/profile',
  '/dashboard',
  '/about',
  '/disclaimer',
  '/privacy',
  '/changelog',
  '/login',
];

export function switchStudyTrackWithNavigation(
  nextTrack: StudyTrack,
  currentPathname?: string,
): boolean {
  setStudyTrack(nextTrack);
  if (typeof window === 'undefined') return false;
  if (!isProductionIamJuliesDomain(window.location.hostname)) {
    return false;
  }

  const targetOrigin =
    nextTrack === 'thpt'
      ? THPT_ORIGIN
      : nextTrack === 'english'
        ? ENGLISH_ORIGIN
        : UNIVERSITY_ORIGIN;
  if (window.location.origin.toLowerCase() === targetOrigin.toLowerCase()) {
    return false;
  }

  const path = currentPathname || window.location.pathname || '/homepage';
  const matchedSafe = SAFE_CROSS_SUBDOMAIN_PATHS.find(
    (p) => path === p || (p === '/courses' && path === '/courses'),
  );
  const destPath = matchedSafe || '/homepage';
  window.location.assign(`${targetOrigin}${destPath}`);
  return true;
}

export function isCourseThpt(course?: {
  code?: string | null;
  school?: string | null;
} | null): boolean {
  if (!course) return false;
  return isThptCourseContext({
    courseCode: course.code,
    courseSchool: course.school,
  });
}

export function isCourseEnglish(course?: {
  code?: string | null;
  school?: string | null;
} | null): boolean {
  if (!course) return false;
  return isEnglishCourseContext({
    courseCode: course.code,
    courseSchool: course.school,
  });
}

export function isCourseBridgedToEnglish(course?: {
  code?: string | null;
} | null): boolean {
  if (!course) return false;
  return isBridgedEnglishCourseCode(course.code);
}

export function matchesStudyTrackCourse(
  course: { code?: string | null; school?: string | null } | null | undefined,
  track: StudyTrack,
): boolean {
  const thpt = isCourseThpt(course);
  const eng = isCourseEnglish(course);
  if (track === 'thpt') return thpt;
  if (track === 'english') return eng || isCourseBridgedToEnglish(course);
  return !thpt && !eng;
}

export function getDefaultNextThptExamDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const targetYear = month > 6 || (month === 6 && day > 26) ? year + 1 : year;
  return `${targetYear}-06-26`;
}

export function getStoredThptExamDate(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(THPT_TARGET_DATE_STORAGE_KEY);
    if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    return null;
  } catch {
    return null;
  }
}

export function setStoredThptExamDate(dateStr: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      localStorage.setItem(THPT_TARGET_DATE_STORAGE_KEY, dateStr);
    } else {
      localStorage.removeItem(THPT_TARGET_DATE_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(STUDY_TRACK_CHANGED_EVENT));
}

export function useStudyTrack(schoolOverride?: string | null) {
  const { profile } = useAuth();
  const effectiveSchool = schoolOverride !== undefined ? schoolOverride : profile?.school;
  const hostLocked = getHostLockedStudyTrack();

  const [storedTrack, setStoredTrack] = useState<StudyTrack | null>(() => getStoredStudyTrack());

  useEffect(() => {
    const sync = () => setStoredTrack(getStoredStudyTrack());
    window.addEventListener(STUDY_TRACK_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(STUDY_TRACK_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const studyTrack: StudyTrack = hostLocked ?? storedTrack ?? inferStudyTrackFromSchool(effectiveSchool);
  const brand = useMemo(() => getBrandConfig(studyTrack), [studyTrack]);

  const updateStudyTrack = useCallback((next: StudyTrack) => {
    setStudyTrack(next);
    setStoredTrack(next);
  }, []);

  return {
    studyTrack,
    setStudyTrack: updateStudyTrack,
    isThpt: studyTrack === 'thpt',
    isEnglish: studyTrack === 'english',
    isUniversity: studyTrack === 'university',
    isHostLocked: hostLocked !== null,
    isExplicit: storedTrack !== null,
    brand,
  };
}

export function useThptExamCountdown() {
  const [customDate, setCustomDateState] = useState<string | null>(() => getStoredThptExamDate());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const syncDate = () => setCustomDateState(getStoredThptExamDate());
    window.addEventListener(STUDY_TRACK_CHANGED_EVENT, syncDate);
    window.addEventListener('storage', syncDate);
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      window.removeEventListener(STUDY_TRACK_CHANGED_EVENT, syncDate);
      window.removeEventListener('storage', syncDate);
      window.clearInterval(timer);
    };
  }, []);

  const defaultDateStr = useMemo(() => getDefaultNextThptExamDate(new Date(nowMs)), [nowMs]);
  const targetDateStr = customDate ?? defaultDateStr;

  const parsed = useMemo(() => {
    const [y, m, d] = targetDateStr.split('-').map(Number);
    const target = new Date(y, (m || 6) - 1, d || 26, 7, 30, 0);
    const diffMs = target.getTime() - nowMs;
    const isPassedOrToday = diffMs <= 0;
    const safeDiff = Math.max(0, diffMs);
    const daysLeft = Math.floor(safeDiff / 86_400_000);
    const hoursLeft = Math.floor((safeDiff % 86_400_000) / 3_600_000);
    const displayDate = `${String(d || 26).padStart(2, '0')}/${String(m || 6).padStart(2, '0')}/${y}`;
    return {
      examYear: y,
      displayDate,
      daysLeft,
      hoursLeft,
      isPassedOrToday,
    };
  }, [targetDateStr, nowMs]);

  const setTargetDate = useCallback((nextDate: string | null) => {
    setStoredThptExamDate(nextDate);
    setCustomDateState(nextDate && /^\d{4}-\d{2}-\d{2}$/.test(nextDate) ? nextDate : null);
  }, []);

  return {
    targetDateStr,
    defaultDateStr,
    isCustomDate: Boolean(customDate),
    ...parsed,
    setTargetDate,
  };
}
