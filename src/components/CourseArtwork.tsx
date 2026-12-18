import React, { useId } from 'react';

export type ArtworkDomain =
  | 'english'
  | 'organic_chem'
  | 'physical_chem'
  | 'analytical_chem'
  | 'general_chem'
  | 'statistics'
  | 'math'
  | 'law'
  | 'philosophy'
  | 'pedagogy'
  | 'defense'
  | 'general';

export function resolveArtworkDomain(
  code?: string | null,
  category?: string | null,
  name?: string | null,
): ArtworkDomain {
  const hay = `${code || ''} ${category || ''} ${name || ''}`.toLowerCase();
  if (/engl|english|tiếng anh|ngoại ngữ|anh văn|ngôn ngữ anh/.test(hay)) return 'english';
  if (/hóa hữu cơ|hoá hữu cơ|hữu cơ|organic/.test(hay)) return 'organic_chem';
  if (/hóa lý|hoá lý|hóa lí|hoá lí|động hóa|nhiệt động|lượng tử/.test(hay)) {
    return 'physical_chem';
  }
  if (/hóa phân tích|hoá phân tích|hóa vô cơ|hoá vô cơ|phân tích|vô cơ|chuẩn độ/.test(hay)) {
    return 'analytical_chem';
  }
  if (/chem|nguyên lý hóa|hóa đại cương|hóa học|hoá học|khtn|vật lí|vật lý|phys|sinh học|bio/.test(hay)) {
    return 'general_chem';
  }
  if (/math137|thống kê|xác suất/.test(hay)) return 'statistics';
  if (/math|toán|đại số|giải tích|ma trận|tin học|comp/.test(hay)) return 'math';
  if (/law|pháp luật|hiến pháp|luật/.test(hay)) return 'law';
  if (/phis|pol|triết|mác|lênin|tư tưởng|chính trị|lịch sử|hist/.test(hay)) {
    return 'philosophy';
  }
  if (/psyc|psy|tâm lí|tâm lý|giáo dục|sư phạm|ped/.test(hay)) return 'pedagogy';
  if (/gdqp|quốc phòng|an ninh|quân sự|thể chất/.test(hay)) return 'defense';
  return 'general';
}

export function extractCoursePartNumber(
  courseName?: string | null,
  quizTitle?: string | null,
): string | null {
  if (quizTitle) {
    const qMatch = quizTitle.match(
      /(?:đề(?:\s*số)?|chapter|chương|unit|test|part|bài|phần)\s*(\d{1,2})\b/i,
    );
    if (qMatch?.[1]) return qMatch[1];
  }
  if (courseName) {
    const cMatch = courseName.trim().match(/(?:^|\s)(\d{1,2})$/);
    if (cMatch?.[1]) return cMatch[1];
  }
  return null;
}

const DOMAIN_STYLE: Record<
  ArtworkDomain,
  {
    container: string;
    glow: string;
    badge: string;
  }
> = {
  english: {
    container:
      'from-sky-500/20 via-blue-500/10 to-indigo-500/20 text-sky-700 ring-sky-500/25 dark:from-sky-400/25 dark:via-blue-500/15 dark:to-indigo-500/25 dark:text-sky-300 dark:ring-sky-400/30',
    glow: '#38bdf8',
    badge: 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950',
  },
  organic_chem: {
    container:
      'from-violet-500/20 via-fuchsia-500/10 to-emerald-500/20 text-violet-700 ring-violet-500/25 dark:from-violet-400/25 dark:via-fuchsia-500/15 dark:to-emerald-400/20 dark:text-violet-300 dark:ring-violet-400/30',
    glow: '#a855f7',
    badge: 'bg-violet-600 text-white dark:bg-violet-400 dark:text-slate-950',
  },
  physical_chem: {
    container:
      'from-amber-500/20 via-orange-500/10 to-rose-500/20 text-amber-700 ring-amber-500/25 dark:from-amber-400/25 dark:via-orange-500/15 dark:to-rose-400/20 dark:text-amber-300 dark:ring-amber-400/30',
    glow: '#f59e0b',
    badge: 'bg-amber-600 text-white dark:bg-amber-400 dark:text-slate-950',
  },
  analytical_chem: {
    container:
      'from-teal-500/20 via-cyan-500/10 to-emerald-500/20 text-teal-700 ring-teal-500/25 dark:from-teal-400/25 dark:via-cyan-500/15 dark:to-emerald-400/20 dark:text-teal-300 dark:ring-teal-400/30',
    glow: '#14b8a6',
    badge: 'bg-teal-600 text-white dark:bg-teal-400 dark:text-slate-950',
  },
  general_chem: {
    container:
      'from-emerald-500/20 via-teal-500/10 to-sky-500/20 text-emerald-700 ring-emerald-500/25 dark:from-emerald-400/25 dark:via-teal-500/15 dark:to-sky-400/20 dark:text-emerald-300 dark:ring-emerald-400/30',
    glow: '#10b981',
    badge: 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950',
  },
  statistics: {
    container:
      'from-cyan-500/20 via-sky-500/10 to-indigo-500/20 text-cyan-700 ring-cyan-500/25 dark:from-cyan-400/25 dark:via-sky-500/15 dark:to-indigo-400/20 dark:text-cyan-300 dark:ring-cyan-400/30',
    glow: '#06b6d4',
    badge: 'bg-cyan-600 text-white dark:bg-cyan-400 dark:text-slate-950',
  },
  math: {
    container:
      'from-indigo-500/20 via-violet-500/10 to-blue-500/20 text-indigo-700 ring-indigo-500/25 dark:from-indigo-400/25 dark:via-violet-500/15 dark:to-blue-400/20 dark:text-indigo-300 dark:ring-indigo-400/30',
    glow: '#6366f1',
    badge: 'bg-indigo-600 text-white dark:bg-indigo-400 dark:text-slate-950',
  },
  law: {
    container:
      'from-amber-600/20 via-stone-500/10 to-orange-500/20 text-amber-800 ring-amber-500/25 dark:from-amber-400/25 dark:via-stone-400/15 dark:to-orange-400/20 dark:text-amber-300 dark:ring-amber-400/30',
    glow: '#d97706',
    badge: 'bg-amber-700 text-white dark:bg-amber-400 dark:text-slate-950',
  },
  philosophy: {
    container:
      'from-rose-500/20 via-amber-500/10 to-orange-500/20 text-rose-700 ring-rose-500/25 dark:from-rose-400/25 dark:via-amber-500/15 dark:to-orange-400/20 dark:text-rose-300 dark:ring-rose-400/30',
    glow: '#f43f5e',
    badge: 'bg-rose-600 text-white dark:bg-rose-400 dark:text-slate-950',
  },
  pedagogy: {
    container:
      'from-fuchsia-500/20 via-pink-500/10 to-rose-500/20 text-fuchsia-700 ring-fuchsia-500/25 dark:from-fuchsia-400/25 dark:via-pink-500/15 dark:to-rose-400/20 dark:text-fuchsia-300 dark:ring-fuchsia-400/30',
    glow: '#d946ef',
    badge: 'bg-fuchsia-600 text-white dark:bg-fuchsia-400 dark:text-slate-950',
  },
  defense: {
    container:
      'from-lime-500/20 via-emerald-500/10 to-teal-500/20 text-emerald-700 ring-emerald-500/25 dark:from-lime-400/20 dark:via-emerald-500/15 dark:to-teal-400/20 dark:text-emerald-300 dark:ring-emerald-400/30',
    glow: '#22c55e',
    badge: 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950',
  },
  general: {
    container:
      'from-slate-500/15 via-indigo-500/10 to-violet-500/15 text-slate-700 ring-slate-400/25 dark:from-slate-400/20 dark:via-indigo-400/15 dark:to-violet-400/20 dark:text-slate-200 dark:ring-white/15',
    glow: '#64748b',
    badge: 'bg-slate-700 text-white dark:bg-slate-300 dark:text-slate-950',
  },
};

export interface CourseArtworkProps {
  code?: string | null;
  category?: string | null;
  name?: string | null;
  quizTitle?: string | null;
  size?: 'sm' | 'md';
  className?: string;
}

export const CourseArtwork: React.FC<CourseArtworkProps> = ({
  code,
  category,
  name,
  quizTitle,
  size = 'md',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const domain = resolveArtworkDomain(code, category, name);
  const style = DOMAIN_STYLE[domain];
  const partNumber = extractCoursePartNumber(name, quizTitle);
  const sizeClass = size === 'sm' ? 'h-10 w-10 rounded-xl' : 'h-11 w-11 rounded-xl';
  const iconSizeClass = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';

  return (
    <div
      aria-hidden="true"
      className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br ring-1 ring-inset ${style.container} ${sizeClass} ${className}`}
    >
      {/* Background Texture & Radial Glow Layer */}
      <svg
        viewBox="0 0 44 44"
        className="pointer-events-none absolute inset-0 h-full w-full"
        fill="none"
      >
        <defs>
          <radialGradient id={`glow-${uid}`} cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor={style.glow} stopOpacity="0.28" />
            <stop offset="100%" stopColor={style.glow} stopOpacity="0" />
          </radialGradient>
          <pattern id={`dots-${uid}`} width="8" height="8" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.8" fill="currentColor" opacity="0.14" />
          </pattern>
        </defs>
        <rect width="44" height="44" fill={`url(#dots-${uid})`} />
        <circle cx="22" cy="20" r="19" fill={`url(#glow-${uid})`} />
      </svg>

      {/* Main Domain Vector Motif */}
      <svg
        viewBox="0 0 24 24"
        className={`relative z-10 ${iconSizeClass}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {domain === 'english' && (
          <>
            <path d="M3.5 16.5 7 6.5l3.5 10" />
            <path d="M4.6 13.5h4.8" />
            <path d="M13.5 11.5c.8-.9 2.4-.9 3.1.2.4.7.4 2.1.4 3.8v1" />
            <path d="M17 14c-.8-.3-3.2-.2-3.5 1.3-.3 1.4 1.6 1.8 3.5.7" />
            <path d="M19.5 7.5a3.5 3.5 0 0 1 1.5 2.5" opacity="0.6" />
            <path d="M18 5.5a6 6 0 0 1 2.8 4.2" opacity="0.35" />
          </>
        )}

        {domain === 'organic_chem' && (
          <>
            <polygon points="12,3.5 19,7.5 19,15.5 12,19.5 5,15.5 5,7.5" fill="currentColor" fillOpacity="0.08" />
            <circle cx="12" cy="11.5" r="3.6" strokeDasharray="2.5 2" />
            <path d="M12 3.5V1.8M19 7.5l1.5-.9M19 15.5l1.5.9" opacity="0.7" />
          </>
        )}

        {domain === 'physical_chem' && (
          <>
            <path d="M3.5 19.5h17" opacity="0.45" />
            <path d="M4 16.5c2.2 0 3.2-10 5.6-10s3.4 7 5.4 7 2.8-3.5 5-3.5" />
            <circle cx="9.6" cy="6.5" r="1.4" fill="currentColor" />
            <path d="M4 19.5v-14" opacity="0.45" />
          </>
        )}

        {domain === 'analytical_chem' && (
          <>
            <path d="M9.5 3h5M10.5 3v4.8L5.5 17a2 2 0 0 0 1.7 3h9.6a2 2 0 0 0 1.7-3l-5-9.2V3" />
            <path d="M7.2 14.8h9.6" />
            <path d="M7.2 14.8 5.8 17.5a1.5 1.5 0 0 0 1.4 2.2h9.6a1.5 1.5 0 0 0 1.4-2.2l-1.4-2.7Z" fill="currentColor" fillOpacity="0.16" stroke="none" />
          </>
        )}

        {domain === 'general_chem' && (
          <>
            <circle cx="12" cy="12" r="2.1" fill="currentColor" />
            <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(30 12 12)" />
            <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-30 12 12)" />
            <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(90 12 12)" opacity="0.6" />
          </>
        )}

        {domain === 'statistics' && (
          <>
            <path d="M3.5 19.5h17" opacity="0.5" />
            <rect x="6" y="13.5" width="2.4" height="6" rx="0.6" fill="currentColor" fillOpacity="0.22" />
            <rect x="10.8" y="9" width="2.4" height="10.5" rx="0.6" fill="currentColor" fillOpacity="0.28" />
            <rect x="15.6" y="13.5" width="2.4" height="6" rx="0.6" fill="currentColor" fillOpacity="0.22" />
            <path d="M4 16.5c2.4 0 3.5-10.5 8-10.5s5.6 10.5 8 10.5" />
          </>
        )}

        {domain === 'math' && (
          <>
            <path d="M6.5 4H4.2v16h2.3M17.5 4h2.3v16h-2.3" />
            <path d="M8.5 8.5h7M8.5 15.5h7" opacity="0.28" />
            <circle cx="9.2" cy="9" r="1.2" fill="currentColor" />
            <circle cx="14.8" cy="9" r="1.2" fill="currentColor" />
            <circle cx="9.2" cy="15" r="1.2" fill="currentColor" />
            <circle cx="14.8" cy="15" r="1.2" fill="currentColor" />
          </>
        )}

        {domain === 'law' && (
          <>
            <path d="M12 3.5v16M7 19.5h10M5.5 7.5h13" />
            <path d="M5.5 7.5 3.5 12.5h4l-2-5ZM18.5 7.5l-2 5h4l-2-5Z" fill="currentColor" fillOpacity="0.14" />
          </>
        )}

        {domain === 'philosophy' && (
          <>
            <circle cx="9.8" cy="12" r="5" fill="currentColor" fillOpacity="0.08" />
            <circle cx="14.2" cy="12" r="5" fill="currentColor" fillOpacity="0.08" />
            <path d="M12 4.5c1.2 1.4 1.4 2.7 0 4-1.4-1.3-1.2-2.6 0-4Z" fill="currentColor" />
          </>
        )}

        {domain === 'pedagogy' && (
          <>
            <path
              d="M12 5a4.5 4.5 0 0 0-4.5 4.5c0 1.7.9 3 1.9 4 .5.5.8 1.1.8 1.8h3.6c0-.7.3-1.3.8-1.8 1-1 1.9-2.3 1.9-4A4.5 4.5 0 0 0 12 5Z"
              fill="currentColor"
              fillOpacity="0.14"
            />
            <path d="M10 18h4M10.6 20.3h2.8M12 2.2v1.2M4.8 5.2l.9.9M19.2 5.2l-.9.9" />
          </>
        )}

        {domain === 'defense' && (
          <>
            <path
              d="M12 3.2 18.8 6v5.4c0 4.4-2.9 7.7-6.8 9.4-3.9-1.7-6.8-5-6.8-9.4V6L12 3.2Z"
              fill="currentColor"
              fillOpacity="0.14"
            />
            <path d="m9.5 12 1.8 1.8 3.5-3.8" />
          </>
        )}

        {domain === 'general' && (
          <>
            <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z" fill="currentColor" fillOpacity="0.1" />
            <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z" fill="currentColor" fillOpacity="0.1" />
          </>
        )}
      </svg>

      {/* Course / Part Number Corner Badge */}
      {partNumber && (
        <span
          className={`absolute right-0.5 bottom-0.5 z-20 flex h-4 min-w-4 items-center justify-center rounded-md px-1 text-[9.5px] leading-none font-black shadow-xs ${style.badge}`}
        >
          {partNumber}
        </span>
      )}
    </div>
  );
};
