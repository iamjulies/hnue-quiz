export type CourseColorKey =
  | 'indigo'
  | 'amber'
  | 'emerald'
  | 'rose'
  | 'sky'
  | 'orange'
  | 'purple'
  | 'lime'
  | 'pink'
  | 'teal'
  | 'red'
  | 'blue'
  | 'yellow'
  | 'violet'
  | 'green'
  | 'fuchsia'
  | 'cyan'
  | 'slate';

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
  amber: {
    key: 'amber',
    badge:
      'border border-amber-200/80 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-300',
    cardAccent:
      'border-t-2 border-t-amber-500 hover:border-amber-400 dark:border-t-amber-400 dark:hover:border-amber-500',
    pillActive: 'bg-amber-600 text-white shadow-xs dark:bg-amber-500 dark:text-slate-950',
    text: 'text-amber-700 dark:text-amber-400',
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
  rose: {
    key: 'rose',
    badge:
      'border border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-300',
    cardAccent:
      'border-t-2 border-t-rose-500 hover:border-rose-400 dark:border-t-rose-400 dark:hover:border-rose-500',
    pillActive: 'bg-rose-600 text-white shadow-xs dark:bg-rose-500 dark:text-white',
    text: 'text-rose-600 dark:text-rose-400',
  },
  sky: {
    key: 'sky',
    badge:
      'border border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/60 dark:text-sky-300',
    cardAccent:
      'border-t-2 border-t-sky-500 hover:border-sky-400 dark:border-t-sky-400 dark:hover:border-sky-500',
    pillActive: 'bg-sky-600 text-white shadow-xs dark:bg-sky-500 dark:text-white',
    text: 'text-sky-600 dark:text-sky-400',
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
  purple: {
    key: 'purple',
    badge:
      'border border-purple-200/80 bg-purple-50 text-purple-700 dark:border-purple-800/60 dark:bg-purple-950/60 dark:text-purple-300',
    cardAccent:
      'border-t-2 border-t-purple-500 hover:border-purple-400 dark:border-t-purple-400 dark:hover:border-purple-500',
    pillActive: 'bg-purple-600 text-white shadow-xs dark:bg-purple-500 dark:text-white',
    text: 'text-purple-600 dark:text-purple-400',
  },
  lime: {
    key: 'lime',
    badge:
      'border border-lime-300/80 bg-lime-50 text-lime-800 dark:border-lime-800/60 dark:bg-lime-950/60 dark:text-lime-300',
    cardAccent:
      'border-t-2 border-t-lime-500 hover:border-lime-400 dark:border-t-lime-400 dark:hover:border-lime-500',
    pillActive: 'bg-lime-600 text-white shadow-xs dark:bg-lime-500 dark:text-slate-950',
    text: 'text-lime-700 dark:text-lime-400',
  },
  pink: {
    key: 'pink',
    badge:
      'border border-pink-200/80 bg-pink-50 text-pink-700 dark:border-pink-800/60 dark:bg-pink-950/60 dark:text-pink-300',
    cardAccent:
      'border-t-2 border-t-pink-500 hover:border-pink-400 dark:border-t-pink-400 dark:hover:border-pink-500',
    pillActive: 'bg-pink-600 text-white shadow-xs dark:bg-pink-500 dark:text-white',
    text: 'text-pink-600 dark:text-pink-400',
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
  red: {
    key: 'red',
    badge:
      'border border-red-200/80 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/60 dark:text-red-300',
    cardAccent:
      'border-t-2 border-t-red-500 hover:border-red-400 dark:border-t-red-400 dark:hover:border-red-500',
    pillActive: 'bg-red-600 text-white shadow-xs dark:bg-red-500 dark:text-white',
    text: 'text-red-600 dark:text-red-400',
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
  yellow: {
    key: 'yellow',
    badge:
      'border border-yellow-300/80 bg-yellow-50 text-yellow-800 dark:border-yellow-800/60 dark:bg-yellow-950/60 dark:text-yellow-300',
    cardAccent:
      'border-t-2 border-t-yellow-500 hover:border-yellow-400 dark:border-t-yellow-400 dark:hover:border-yellow-500',
    pillActive: 'bg-yellow-500 text-slate-950 shadow-xs dark:bg-yellow-400 dark:text-slate-950',
    text: 'text-yellow-700 dark:text-yellow-400',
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
  green: {
    key: 'green',
    badge:
      'border border-green-200/80 bg-green-50 text-green-700 dark:border-green-800/60 dark:bg-green-950/60 dark:text-green-300',
    cardAccent:
      'border-t-2 border-t-green-500 hover:border-green-400 dark:border-t-green-400 dark:hover:border-green-500',
    pillActive: 'bg-green-600 text-white shadow-xs dark:bg-green-500 dark:text-white',
    text: 'text-green-600 dark:text-green-400',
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
  cyan: {
    key: 'cyan',
    badge:
      'border border-cyan-200/80 bg-cyan-50 text-cyan-700 dark:border-cyan-800/60 dark:bg-cyan-950/60 dark:text-cyan-300',
    cardAccent:
      'border-t-2 border-t-cyan-500 hover:border-cyan-400 dark:border-t-cyan-400 dark:hover:border-cyan-500',
    pillActive: 'bg-cyan-600 text-white shadow-xs dark:bg-cyan-500 dark:text-white',
    text: 'text-cyan-600 dark:text-cyan-400',
  },
  slate: {
    key: 'slate',
    badge:
      'border border-slate-300/80 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200',
    cardAccent:
      'border-t-2 border-t-slate-500 hover:border-slate-400 dark:border-t-slate-400 dark:hover:border-slate-500',
    pillActive: 'bg-slate-700 text-white shadow-xs dark:bg-slate-600 dark:text-white',
    text: 'text-slate-600 dark:text-slate-300',
  },
};

// Xen kẽ các tông lạnh - nóng - trung tính để các mã gần nhau luôn tương phản rõ
const COLOR_KEYS: CourseColorKey[] = [
  'indigo',
  'amber',
  'emerald',
  'rose',
  'sky',
  'orange',
  'purple',
  'lime',
  'pink',
  'teal',
  'red',
  'blue',
  'yellow',
  'violet',
  'green',
  'fuchsia',
  'cyan',
  'slate',
];

const CATEGORY_DEFAULT_COLORS: Record<string, CourseColorKey> = {
  'Chuyên ngành Hóa học': 'indigo',
  'Nghiệp vụ Sư phạm': 'emerald',
  'Lý luận & Môn chung': 'amber',
  'Toán - Tin & Ngoại ngữ': 'blue',
  'GD Quốc phòng': 'rose',
  'THPT • Toán & KHTN': 'sky',
  'THPT • Văn & KHXH': 'rose',
  'THPT • Ngoại ngữ - Tin - CN': 'blue',
  'Tiếng Anh • Chứng chỉ Quốc tế': 'teal',
  'Tự chọn / Ngành & Trường khác': 'violet',
};

const EXPLICIT_COURSE_COLORS: Record<string, CourseColorKey> = {
  'THPT-TOAN': 'indigo',
  'THPT-LY': 'sky',
  'THPT-HOA': 'teal',
  'THPT-SINH': 'emerald',
  'THPT-VAN': 'rose',
  'THPT-SU': 'amber',
  'THPT-DIA': 'orange',
  'THPT-GDKTPL': 'violet',
  'THPT-ANH': 'blue',
  'THPT-TIN': 'cyan',
  'THPT-CN': 'lime',
  'ENG-PET': 'teal',
  'ENG-TOEIC': 'sky',
  'ENG-VSTEP': 'emerald',
  'ENG-IELTS': 'cyan',
  'ENG-GRAM': 'indigo',
  'ENG-GRAMMAR': 'indigo',
};

/**
 * FNV-1a 32-bit hash cho độ phân tán đều ngay cả với các mã môn chỉ khác 1–2 ký tự
 * như CHEM101/CHEM102 hay MATH160/MATH137.
 */
function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministically assigns one of 18 Tailwind color themes based on the course code
 * and category (falling back to a category-aligned color when no code is provided).
 */
export function getCourseColor(code?: string, category?: string): CourseColorTheme {
  const cleanCode = (code || '').trim().toUpperCase();
  if (cleanCode && EXPLICIT_COURSE_COLORS[cleanCode]) {
    return COURSE_COLOR_THEMES[EXPLICIT_COURSE_COLORS[cleanCode]];
  }
  if (!cleanCode) {
    const fallbackKey = (category && CATEGORY_DEFAULT_COLORS[category]) || 'indigo';
    return COURSE_COLOR_THEMES[fallbackKey];
  }

  const key = COLOR_KEYS[fnv1aHash(cleanCode) % COLOR_KEYS.length];
  return COURSE_COLOR_THEMES[key];
}
