import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './auth';
import { THPT_SCHOOL_NAME } from './courses';

export type StudyTrack = 'university' | 'thpt';

export const STUDY_TRACK_STORAGE_KEY = 'hnue:study-track';
export const THPT_TARGET_DATE_STORAGE_KEY = 'hnue:thpt-exam-target-date';
export const STUDY_TRACK_CHANGED_EVENT = 'hnue-study-track-changed';

export function inferStudyTrackFromSchool(school?: string | null): StudyTrack {
  const trimmed = (school ?? '').trim();
  if (!trimmed) return 'university';
  if (trimmed === THPT_SCHOOL_NAME) return 'thpt';
  if (/\bthpt\b|trung\s*học\s*phổ\s*thông/i.test(trimmed)) return 'thpt';
  return 'university';
}

export function getStoredStudyTrack(): StudyTrack | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STUDY_TRACK_STORAGE_KEY);
    if (raw === 'university' || raw === 'thpt') return raw;
    return null;
  } catch {
    return null;
  }
}

export function resolveEffectiveStudyTrack(school?: string | null): StudyTrack {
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

export function getDefaultNextThptExamDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  // Default anticipated national exam date: June 26 of the upcoming exam cycle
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

  const studyTrack: StudyTrack = storedTrack ?? inferStudyTrackFromSchool(effectiveSchool);

  const updateStudyTrack = useCallback((next: StudyTrack) => {
    setStudyTrack(next);
    setStoredTrack(next);
  }, []);

  return {
    studyTrack,
    setStudyTrack: updateStudyTrack,
    isThpt: studyTrack === 'thpt',
    isExplicit: storedTrack !== null,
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
