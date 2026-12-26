import { useCallback, useEffect, useState } from 'react';

export const PINNED_COURSES_CHANGED_EVENT = 'hnue-pinned-courses-changed';

function getStorageKey(userId?: string): string {
  return `hnue_quiz_pinned_courses:${userId || 'guest'}`;
}

export function getPinnedCourseIds(userId?: string): string[] {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

export function setPinnedCourseIds(ids: string[], userId?: string): string[] {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(unique));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PINNED_COURSES_CHANGED_EVENT));
  }
  return unique;
}

export function togglePinnedCourse(courseId: string, userId?: string): string[] {
  const current = getPinnedCourseIds(userId);
  const exists = current.includes(courseId);
  const next = exists ? current.filter((id) => id !== courseId) : [courseId, ...current];
  return setPinnedCourseIds(next, userId);
}

export function usePinnedCourses(userId?: string) {
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => getPinnedCourseIds(userId));

  useEffect(() => {
    setPinnedIds(getPinnedCourseIds(userId));
  }, [userId]);

  useEffect(() => {
    const sync = () => setPinnedIds(getPinnedCourseIds(userId));
    window.addEventListener(PINNED_COURSES_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(PINNED_COURSES_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [userId]);

  const isPinned = useCallback(
    (courseId: string) => pinnedIds.includes(courseId),
    [pinnedIds],
  );

  const togglePin = useCallback(
    (courseId: string) => {
      const next = togglePinnedCourse(courseId, userId);
      setPinnedIds(next);
    },
    [userId],
  );

  return { pinnedIds, isPinned, togglePin };
}
