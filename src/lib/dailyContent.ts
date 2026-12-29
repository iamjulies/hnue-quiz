import { R2_CDN_URL, USE_R2_CDN } from './supabase';
import type { StudyTrack } from './studyTrack';

export type DailyTrapColorTone = 'rose' | 'indigo' | 'emerald';

export interface DailyMiniQuestion {
  id: string;
  subject: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  trapHint: string;
}

export interface DailyTrapCard {
  id: string;
  subject: string;
  colorTone: DailyTrapColorTone;
  question: string;
  trapBreakdown: string;
  fiveSecTip: string;
}

export interface DailyContentPayload {
  date: string;
  generatedAt?: string;
  daily_quote: string;
  mini_questions: DailyMiniQuestion[];
  trap_cards: DailyTrapCard[];
}

const DAILY_CONTENT_STORAGE_KEYS: Record<StudyTrack, string> = {
  university: 'hnue_daily_content_v1',
  thpt: 'hnue_daily_content_thpt_v1',
  english: 'hnue_daily_content_english_v1',
};
const R2_BASE = (R2_CDN_URL || 'https://cdn.iamjulies.id.vn').replace(/\/+$/, '');
const DAILY_CONTENT_CDN_URLS: Record<StudyTrack, string> = {
  university: `${R2_BASE}/catalog/daily-content.json`,
  thpt: `${R2_BASE}/catalog/daily-content-thpt.json`,
  english: `${R2_BASE}/catalog/daily-content-english.json`,
};
const DAILY_CONTENT_REVALIDATE_MS = 60 * 60 * 1000; // 1 hour

interface StoredDailyContent {
  cachedForDate: string;
  fetchedAt: number;
  payload: DailyContentPayload;
}

export function getTodayVietnamDateStr(): string {
  const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return vnNow.toISOString().slice(0, 10);
}

function isValidDailyContentPayload(raw: unknown): raw is DailyContentPayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.date !== 'string' || !obj.date.trim()) return false;
  if (typeof obj.daily_quote !== 'string' || !obj.daily_quote.trim()) return false;
  if (!Array.isArray(obj.mini_questions) || obj.mini_questions.length !== 3) return false;
  if (!Array.isArray(obj.trap_cards) || obj.trap_cards.length !== 3) return false;

  for (const q of obj.mini_questions) {
    if (!q || typeof q !== 'object') return false;
    const item = q as Record<string, unknown>;
    if (
      typeof item.id !== 'string' ||
      typeof item.subject !== 'string' ||
      typeof item.prompt !== 'string' ||
      typeof item.trapHint !== 'string' ||
      !Array.isArray(item.options) ||
      item.options.length !== 4 ||
      item.options.some((opt) => typeof opt !== 'string' || !opt.trim()) ||
      typeof item.correctIndex !== 'number' ||
      !Number.isInteger(item.correctIndex) ||
      item.correctIndex < 0 ||
      item.correctIndex > 3
    ) {
      return false;
    }
  }

  for (const c of obj.trap_cards) {
    if (!c || typeof c !== 'object') return false;
    const item = c as Record<string, unknown>;
    if (
      typeof item.id !== 'string' ||
      typeof item.subject !== 'string' ||
      typeof item.question !== 'string' ||
      typeof item.trapBreakdown !== 'string' ||
      typeof item.fiveSecTip !== 'string'
    ) {
      return false;
    }
  }

  return true;
}

function readStoredDailyContent(track: StudyTrack): StoredDailyContent | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DAILY_CONTENT_STORAGE_KEYS[track]);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDailyContent | null;
    if (
      !parsed ||
      typeof parsed.cachedForDate !== 'string' ||
      typeof parsed.fetchedAt !== 'number' ||
      !isValidDailyContentPayload(parsed.payload)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredDailyContent(
  track: StudyTrack,
  todayVN: string,
  payload: DailyContentPayload,
): void {
  if (typeof window === 'undefined') return;
  try {
    const record: StoredDailyContent = {
      cachedForDate: todayVN,
      fetchedAt: Date.now(),
      payload,
    };
    window.localStorage.setItem(DAILY_CONTENT_STORAGE_KEYS[track], JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

/**
 * Synchronously reads today's cached daily content from localStorage so the UI
 * renders immediately without layout flicker.
 */
export function getCachedDailyContent(track: StudyTrack = 'university'): DailyContentPayload | null {
  const stored = readStoredDailyContent(track);
  if (!stored) return null;
  const todayVN = getTodayVietnamDateStr();
  if (stored.cachedForDate !== todayVN && stored.payload.date !== todayVN) {
    return null;
  }
  return stored.payload;
}

/**
 * Fetches track-specific daily content JSON from R2 CDN if today's local cache is missing
 * or stale (> 1 hour), returning null on error so callers keep their built-in defaults.
 */
export async function fetchDailyContent(
  track: StudyTrack = 'university',
): Promise<DailyContentPayload | null> {
  if (!USE_R2_CDN) return null;
  const todayVN = getTodayVietnamDateStr();
  const stored = readStoredDailyContent(track);

  if (
    stored &&
    stored.cachedForDate === todayVN &&
    stored.payload.date === todayVN &&
    Date.now() - stored.fetchedAt < DAILY_CONTENT_REVALIDATE_MS
  ) {
    return stored.payload;
  }

  try {
    const res = await fetch(`${DAILY_CONTENT_CDN_URLS[track]}?d=${encodeURIComponent(todayVN)}`, {
      method: 'GET',
      mode: 'cors',
    });
    if (!res.ok) return stored?.payload?.date === todayVN ? stored.payload : null;
    const json: unknown = await res.json();
    if (!isValidDailyContentPayload(json)) {
      return stored?.payload?.date === todayVN ? stored.payload : null;
    }
    writeStoredDailyContent(track, todayVN, json);
    return json;
  } catch {
    return stored?.payload?.date === todayVN ? stored.payload : null;
  }
}
