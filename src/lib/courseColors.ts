export type CourseColorKey =
  | 'indigo'
  | 'emerald'
  | 'cyan'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'blue'
  | 'teal'
  | 'orange'
  | 'fuchsia';

export interface CourseColorTheme {
  key: CourseColorKey;
  badge: string;
  cardAccent: string;
  pillActive: string;
  text: string;
}

const COURSE_COLOR_THEMES: Record<CourseColorKey, CourseColorTheme> = {
  indigo: {
    key: 'indigo',
    badge:
      'border border-indigo-200/80 bg-indigo-50 text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/60 dark:text-indigo-300',
    cardAccent:
      'border-t-2 border-t-indigo-500 hover:border-indigo-400 dark:border-t-indigo-400 dark:hover:border-indigo-500',
    pillActive: 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500 dark:text-white',
    text: 'text-indigo-600 dark:text-indigo-400',
  },
  emerald: {
    key: 'emerald',
    badge:
      'border border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300',
    cardAccent:
      'border-t-2 border-t-emerald-500 hover:border-emerald-400 dark:border-t-emerald-400 dark:hover:border-emerald-500',
    pillActive: 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-500 dark:text-white',
    text: 'text-emerald-600 dark:text-emerald-400',
  },
  cyan: {
    key: 'cyan',
    badge:
      'border border-cyan-200/80 bg-cyan-50 text-cyan-700 dark:border-cyan-800/60 dark:bg-cyan-950/60 dark:text-cyan-300',
    cardAccent:
      'border-t-2 border-t-cyan-500 hover:border-cyan-400 dark:border-t-cyan-400 dark:hover:border-cyan-500',
    pillActive: 'bg-cyan-600 text-white shadow-xs dark:bg-cyan-500 dark:text-white',
    text: 'text-cyan-600 dark:text-cyan-400',
  },
  amber: {
    key: 'amber',
    badge:
      'border border-amber-200/80 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-300',
    cardAccent:
      'border-t-2 border-t-amber-500 hover:border-amber-400 dark:border-t-amber-400 dark:hover:border-amber-500',
    pillActive: 'bg-amber-600 text-white shadow-xs dark:bg-amber-500 dark:text-slate-950',
    text: 'text-amber-700 dark:text-amber-400',
  },
  rose: {
    key: 'rose',
    badge:
      'border border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-300',
    cardAccent:
      'border-t-2 border-t-rose-500 hover:border-rose-400 dark:border-t-rose-400 dark:hover:border-rose-500',
    pillActive: 'bg-rose-600 text-white shadow-xs dark:bg-rose-500 dark:text-white',
    text: 'text-rose-600 dark:text-rose-400',
  },
  violet: {
    key: 'violet',
    badge:
      'border border-violet-200/80 bg-violet-50 text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/60 dark:text-violet-300',
    cardAccent:
      'border-t-2 border-t-violet-500 hover:border-violet-400 dark:border-t-violet-400 dark:hover:border-violet-500',
    pillActive: 'bg-violet-600 text-white shadow-xs dark:bg-violet-500 dark:text-white',
    text: 'text-violet-600 dark:text-violet-400',
  },
  blue: {
    key: 'blue',
    badge:
      'border border-blue-200/80 bg-blue-50 text-blue-700 dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-300',
    cardAccent:
      'border-t-2 border-t-blue-500 hover:border-blue-400 dark:border-t-blue-400 dark:hover:border-blue-500',
    pillActive: 'bg-blue-600 text-white shadow-xs dark:bg-blue-500 dark:text-white',
    text: 'text-blue-600 dark:text-blue-400',
  },
  teal: {
    key: 'teal',
    badge:
      'border border-teal-200/80 bg-teal-50 text-teal-700 dark:border-teal-800/60 dark:bg-teal-950/60 dark:text-teal-300',
    cardAccent:
      'border-t-2 border-t-teal-500 hover:border-teal-400 dark:border-t-teal-400 dark:hover:border-teal-500',
    pillActive: 'bg-teal-600 text-white shadow-xs dark:bg-teal-500 dark:text-white',
    text: 'text-teal-600 dark:text-teal-400',
  },
  orange: {
    key: 'orange',
    badge:
      'border border-orange-200/80 bg-orange-50 text-orange-700 dark:border-orange-800/60 dark:bg-orange-950/60 dark:text-orange-300',
    cardAccent:
      'border-t-2 border-t-orange-500 hover:border-orange-400 dark:border-t-orange-400 dark:hover:border-orange-500',
    pillActive: 'bg-orange-600 text-white shadow-xs dark:bg-orange-500 dark:text-white',
    text: 'text-orange-600 dark:text-orange-400',
  },
  fuchsia: {
    key: 'fuchsia',
    badge:
      'border border-fuchsia-200/80 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-800/60 dark:bg-fuchsia-950/60 dark:text-fuchsia-300',
    cardAccent:
      'border-t-2 border-t-fuchsia-500 hover:border-fuchsia-400 dark:border-t-fuchsia-400 dark:hover:border-fuchsia-500',
    pillActive: 'bg-fuchsia-600 text-white shadow-xs dark:bg-fuchsia-500 dark:text-white',
    text: 'text-fuchsia-600 dark:text-fuchsia-400',
  },
};

const COLOR_KEYS: CourseColorKey[] = [
  'indigo',
  'emerald',
  'cyan',
  'amber',
  'rose',
  'violet',
  'blue',
  'teal',
  'orange',
  'fuchsia',
];

const CATEGORY_DEFAULT_COLORS: Record<string, CourseColorKey> = {
  'Chuyên ngành Hóa học': 'indigo',
  'Nghiệp vụ Sư phạm': 'emerald',
  'Lý luận & Môn chung': 'amber',
  'Toán - Tin & Ngoại ngữ': 'blue',
  'GD Quốc phòng': 'rose',
  'Tự chọn / Ngành & Trường khác': 'violet',
};

/**
 * Deterministically assigns one of 10 Tailwind color themes based on the course code
 * (falling back to a category-aligned color when no code is provided).
 */
export function getCourseColor(code?: string, category?: string): CourseColorTheme {
  const cleanCode = (code || '').trim().toUpperCase();
  if (!cleanCode) {
    const fallbackKey = (category && CATEGORY_DEFAULT_COLORS[category]) || 'indigo';
    return COURSE_COLOR_THEMES[fallbackKey];
  }

  let hash = 0;
  for (let i = 0; i < cleanCode.length; i++) {
    hash = (hash * 31 + cleanCode.charCodeAt(i)) >>> 0;
  }

  const key = COLOR_KEYS[hash % COLOR_KEYS.length];
  return COURSE_COLOR_THEMES[key];
}
