import React, { useId, useState } from 'react';
import { getCourseColor, type CourseColorKey } from '../lib/courseColors';
import { isDarkTheme, useTheme } from '../lib/theme';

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
  _category?: string | null,
  name?: string | null,
): ArtworkDomain {
  const hay = `${code || ''} ${name || ''}`.normalize('NFC').toLowerCase();
  if (/thpt-anh|eng-|engl|english|cambridge|pet|toeic|vstep|ielts|grammar|vocabulary|tiếng anh|ngoại ngữ|anh văn|ngôn ngữ anh/.test(hay)) return 'english';
  if (/hóa hữu cơ|hoá hữu cơ|hữu cơ|organic/.test(hay)) return 'organic_chem';
  if (/thpt-ly|hóa lý|hoá lý|hóa lí|hoá lí|động hóa|nhiệt động|lượng tử/.test(hay)) {
    return 'physical_chem';
  }
  if (/hóa phân tích|hoá phân tích|hóa vô cơ|hoá vô cơ|phân tích|vô cơ|chuẩn độ/.test(hay)) {
    return 'analytical_chem';
  }
  if (/thpt-hoa|thpt-sinh|chem|nguyên lý hóa|hóa đại cương|hóa học|hoá học|khtn|vật lí|vật lý|phys|sinh học|bio/.test(hay)) {
    return 'general_chem';
  }
  if (/thpt-dia|math137|thống kê|xác suất|địa lí|địa lý/.test(hay)) return 'statistics';
  if (/thpt-toan|thpt-tin|thpt-cn|math|toán|đại số|giải tích|ma trận|tin học|công nghệ|comp/.test(hay)) return 'math';
  if (/thpt-gdktpl|law|pháp luật|hiến pháp|luật|kinh tế/.test(hay)) return 'law';
  if (/thpt-su|phis|pol|triết|mác|lênin|tư tưởng|chính trị|lịch sử|hist/.test(hay)) {
    return 'philosophy';
  }
  if (/thpt-van|psyc|psy|tâm lí|tâm lý|giáo dục|sư phạm|ped|ngữ văn/.test(hay)) return 'pedagogy';
  if (/gdqp|quốc phòng|an ninh|quân sự|thể chất/.test(hay)) return 'defense';
  return 'general';
}

/**
 * Extracts trailing course sequence number (1..9) strictly from course.name
 * (e.g. "Nguyên lý Hóa học 1" -> "1", "Tiếng Anh 2" -> "2").
 */
export function extractCoursePartNumber(courseName?: string | null): string | null {
  if (!courseName) return null;
  const match = courseName.trim().match(/(?:^|\s)([1-9])(?:\s*\(.*\))?$/);
  return match?.[1] ?? null;
}

const COLOR_KEY_STYLES: Record<
  CourseColorKey,
  {
    container: string;
    glow: string;
    badge: string;
  }
> = {
  indigo: {
    container:
      'from-indigo-500/20 via-indigo-500/10 to-indigo-600/20 text-indigo-700 ring-indigo-300/80 dark:from-indigo-500/25 dark:via-indigo-500/15 dark:to-indigo-400/20 dark:text-indigo-300 dark:ring-indigo-700/70',
    glow: '#6366f1',
    badge: 'bg-indigo-600 text-white dark:bg-indigo-400 dark:text-slate-950',
  },
  amber: {
    container:
      'from-amber-500/20 via-amber-500/10 to-amber-600/20 text-amber-800 ring-amber-300/80 dark:from-amber-500/25 dark:via-amber-500/15 dark:to-amber-400/20 dark:text-amber-300 dark:ring-amber-700/70',
    glow: '#f59e0b',
    badge: 'bg-amber-600 text-white dark:bg-amber-400 dark:text-slate-950',
  },
  emerald: {
    container:
      'from-emerald-500/20 via-emerald-500/10 to-emerald-600/20 text-emerald-700 ring-emerald-300/80 dark:from-emerald-500/25 dark:via-emerald-500/15 dark:to-emerald-400/20 dark:text-emerald-300 dark:ring-emerald-700/70',
    glow: '#10b981',
    badge: 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950',
  },
  rose: {
    container:
      'from-rose-500/20 via-rose-500/10 to-rose-600/20 text-rose-700 ring-rose-300/80 dark:from-rose-500/25 dark:via-rose-500/15 dark:to-rose-400/20 dark:text-rose-300 dark:ring-rose-700/70',
    glow: '#f43f5e',
    badge: 'bg-rose-600 text-white dark:bg-rose-400 dark:text-slate-950',
  },
  sky: {
    container:
      'from-sky-500/20 via-sky-500/10 to-sky-600/20 text-sky-700 ring-sky-300/80 dark:from-sky-500/25 dark:via-sky-500/15 dark:to-sky-400/20 dark:text-sky-300 dark:ring-sky-700/70',
    glow: '#0ea5e9',
    badge: 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950',
  },
  orange: {
    container:
      'from-orange-500/20 via-orange-500/10 to-orange-600/20 text-orange-700 ring-orange-300/80 dark:from-orange-500/25 dark:via-orange-500/15 dark:to-orange-400/20 dark:text-orange-300 dark:ring-orange-700/70',
    glow: '#f97316',
    badge: 'bg-orange-600 text-white dark:bg-orange-400 dark:text-slate-950',
  },
  purple: {
    container:
      'from-purple-500/20 via-purple-500/10 to-purple-600/20 text-purple-700 ring-purple-300/80 dark:from-purple-500/25 dark:via-purple-500/15 dark:to-purple-400/20 dark:text-purple-300 dark:ring-purple-700/70',
    glow: '#a855f7',
    badge: 'bg-purple-600 text-white dark:bg-purple-400 dark:text-slate-950',
  },
  lime: {
    container:
      'from-lime-500/20 via-lime-500/10 to-lime-600/20 text-lime-800 ring-lime-400/80 dark:from-lime-500/25 dark:via-lime-500/15 dark:to-lime-400/20 dark:text-lime-300 dark:ring-lime-700/70',
    glow: '#84cc16',
    badge: 'bg-lime-600 text-white dark:bg-lime-400 dark:text-slate-950',
  },
  pink: {
    container:
      'from-pink-500/20 via-pink-500/10 to-pink-600/20 text-pink-700 ring-pink-300/80 dark:from-pink-500/25 dark:via-pink-500/15 dark:to-pink-400/20 dark:text-pink-300 dark:ring-pink-700/70',
    glow: '#ec4899',
    badge: 'bg-pink-600 text-white dark:bg-pink-400 dark:text-slate-950',
  },
  teal: {
    container:
      'from-teal-500/20 via-teal-500/10 to-teal-600/20 text-teal-700 ring-teal-300/80 dark:from-teal-500/25 dark:via-teal-500/15 dark:to-teal-400/20 dark:text-teal-300 dark:ring-teal-700/70',
    glow: '#14b8a6',
    badge: 'bg-teal-600 text-white dark:bg-teal-400 dark:text-slate-950',
  },
  red: {
    container:
      'from-red-500/20 via-red-500/10 to-red-600/20 text-red-700 ring-red-300/80 dark:from-red-500/25 dark:via-red-500/15 dark:to-red-400/20 dark:text-red-300 dark:ring-red-700/70',
    glow: '#ef4444',
    badge: 'bg-red-600 text-white dark:bg-red-400 dark:text-slate-950',
  },
  blue: {
    container:
      'from-blue-500/20 via-blue-500/10 to-blue-600/20 text-blue-700 ring-blue-300/80 dark:from-blue-500/25 dark:via-blue-500/15 dark:to-blue-400/20 dark:text-blue-300 dark:ring-blue-700/70',
    glow: '#3b82f6',
    badge: 'bg-blue-600 text-white dark:bg-blue-400 dark:text-slate-950',
  },
  yellow: {
    container:
      'from-yellow-500/20 via-yellow-500/10 to-yellow-600/20 text-yellow-800 ring-yellow-400/80 dark:from-yellow-500/25 dark:via-yellow-500/15 dark:to-yellow-400/20 dark:text-yellow-300 dark:ring-yellow-700/70',
    glow: '#eab308',
    badge: 'bg-yellow-600 text-white dark:bg-yellow-400 dark:text-slate-950',
  },
  violet: {
    container:
      'from-violet-500/20 via-violet-500/10 to-violet-600/20 text-violet-700 ring-violet-300/80 dark:from-violet-500/25 dark:via-violet-500/15 dark:to-violet-400/20 dark:text-violet-300 dark:ring-violet-700/70',
    glow: '#8b5cf6',
    badge: 'bg-violet-600 text-white dark:bg-violet-400 dark:text-slate-950',
  },
  green: {
    container:
      'from-green-500/20 via-green-500/10 to-green-600/20 text-green-700 ring-green-300/80 dark:from-green-500/25 dark:via-green-500/15 dark:to-green-400/20 dark:text-green-300 dark:ring-green-700/70',
    glow: '#22c55e',
    badge: 'bg-green-600 text-white dark:bg-green-400 dark:text-slate-950',
  },
  fuchsia: {
    container:
      'from-fuchsia-500/20 via-fuchsia-500/10 to-fuchsia-600/20 text-fuchsia-700 ring-fuchsia-300/80 dark:from-fuchsia-500/25 dark:via-fuchsia-500/15 dark:to-fuchsia-400/20 dark:text-fuchsia-300 dark:ring-fuchsia-700/70',
    glow: '#d946ef',
    badge: 'bg-fuchsia-600 text-white dark:bg-fuchsia-400 dark:text-slate-950',
  },
  cyan: {
    container:
      'from-cyan-500/20 via-cyan-500/10 to-cyan-600/20 text-cyan-700 ring-cyan-300/80 dark:from-cyan-500/25 dark:via-cyan-500/15 dark:to-cyan-400/20 dark:text-cyan-300 dark:ring-cyan-700/70',
    glow: '#06b6d4',
    badge: 'bg-cyan-600 text-white dark:bg-cyan-400 dark:text-slate-950',
  },
  slate: {
    container:
      'from-slate-500/15 via-slate-400/10 to-slate-500/20 text-slate-700 ring-slate-300/80 dark:from-slate-500/25 dark:via-slate-500/15 dark:to-slate-400/20 dark:text-slate-300 dark:ring-slate-700/70',
    glow: '#64748b',
    badge: 'bg-slate-600 text-white dark:bg-slate-300 dark:text-slate-950',
  },
};

export interface CourseArtworkProps {
  code?: string | null;
  category?: string | null;
  name?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

export const CERT_ICON_BY_CODE: Record<string, string> = {
  'ENG-IELTS': 'icons/certs/ielts.jpg',
  'ENG-PET': 'icons/certs/pet.svg',
  'ENG-TOEIC': 'icons/certs/toeic.svg',
  'ENG-VSTEP': 'icons/certs/vstep.svg',
  'ENG-GRAM': 'icons/certs/grammar.svg',
  'ENG-GRAMMAR': 'icons/certs/grammar.svg',
};

export function resolveCertIconUrl(code?: string | null): string | null {
  const normalized = String(code || '').trim().toUpperCase();
  const relPath = CERT_ICON_BY_CODE[normalized];
  return relPath ? `${import.meta.env.BASE_URL}${relPath}` : null;
}

export function resolveCourseIconFile(
  code?: string | null,
  _category?: string | null,
  name?: string | null,
): string | null {
  const hay = `${code || ''} ${name || ''}`
    .normalize('NFC')
    .toLowerCase();
  if (/thpt-anh|engl|english|tiếng anh|ngoại ngữ|anh văn|ngôn ngữ anh|chem334h/.test(hay)) {
    return 'english.webp';
  }
  if (/thpt-dia|math137|thống kê|xác suất|địa lí thpt|địa lý thpt/.test(hay)) {
    return 'statistics.webp';
  }
  if (/thpt-toan|toán học thpt|math160|ma trận|đại số|toán cao cấp/.test(hay)) {
    return 'matrix.webp';
  }
  if (/thpt-tin|thpt-cn|comp106|math159|comm104|khoa học máy tính|vi tích phân|giải tích|tin học|công nghệ/.test(hay)) {
    return 'computer-science.webp';
  }
  if (/phis105|phil101|triết học|mác\s*[-–]\s*lênin|mác\s+lênin/.test(hay)) {
    return 'philosophy.webp';
  }
  if (/thpt-su|lịch sử thpt|poli|econ101|hcm101|hist101|soc101|kinh tế chính trị|chủ nghĩa xã hội|tư tưởng hồ chí minh|lịch sử đảng/.test(hay)) {
    return 'politics.webp';
  }
  if (/thpt-gdktpl|giáo dục kt\s*&\s*pl|law101|laws101|pháp luật đại cương|pháp luật/.test(hay)) {
    return 'law.webp';
  }
  if (/psyc101|psy201|psy202|tâm lí học|tâm lý học/.test(hay)) {
    return 'psychology.webp';
  }
  if (/defe|quốc phòng|an ninh|quân sự/.test(hay)) {
    return 'defense.webp';
  }
  if (/thpt-van|ngữ văn thpt|chem258|chem362|chem380|chem479|comm001|comm004|comm005|comm201|comm301|psyc102|psyc104|edu201|edu301|ped401|nghiệp vụ sư phạm|giáo dục học|giao tiếp sư phạm|lý luận dạy học|lí luận dạy học|ppdh|dạy học/.test(hay)) {
    return 'pedagogy.webp';
  }
  if (/thpt-sinh|sinh học thpt|chem368|chem375|chem376|chem462|chem303|hóa môi trường|hoá môi trường|hóa học xanh|hoá học xanh|xử lý nước|xử lí nước|hóa học sự sống|hoá học sự sống|hóa sinh|hoá sinh/.test(hay)) {
    return 'chemistry-env-bio.webp';
  }
  if (/chem257|chem366|chem367|chem371|chem470|chem202|hữu cơ|hidrocacbon/.test(hay)) {
    return 'chemistry-organic.webp';
  }
  if (/chem372|chem373|chem490|chem491|chem203|hóa phân tích|hoá phân tích|phân tích|phổ nc/.test(hay)) {
    return 'chemistry-analytical.webp';
  }
  if (/chem256|chem365|chem464|chem488|chem489|chem201|hóa vô cơ|hoá vô cơ|vô cơ|cân bằng ion|đất hiếm/.test(hay)) {
    return 'chemistry-inorganic.webp';
  }
  if (/thpt-ly|vật lí thpt|vật lý thpt|chem254|chem255|chem388|chem463|chem486|chem487|chem301|chem302|hóa lý|hoá lý|hóa lí|hoá lí|động hóa|động hoá|nhiệt động|điện hóa|điện hoá|lượng tử|hóa học tính toán|hoá học tính toán/.test(hay)) {
    return 'chemistry-physical.webp';
  }
  if (/thpt-hoa|hóa học thpt|hoá học thpt|chem251|chem252|chem101|nguyên lý hóa học|nguyên lý hoá học|hóa đại cương|hoá đại cương|hóa học đại cương|hoá học đại cương/.test(hay)) {
    return 'chemistry-general.webp';
  }
  return null;
}

export const CourseArtwork: React.FC<CourseArtworkProps> = ({
  code,
  category,
  name,
  size = 'md',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const { theme } = useTheme();
  const isDark = isDarkTheme(theme);
  const [certImgFailed, setCertImgFailed] = useState(false);
  const [lightImgFailed, setLightImgFailed] = useState(false);
  const [darkImgFailed, setDarkImgFailed] = useState(false);
  const domain = resolveArtworkDomain(code, category, name);
  const courseColor = getCourseColor(code ?? undefined, category ?? undefined);
  const style = COLOR_KEY_STYLES[courseColor.key] ?? COLOR_KEY_STYLES.indigo;
  const partNumber = extractCoursePartNumber(name);
  const certIconUrl = !certImgFailed ? resolveCertIconUrl(code) : null;
  const iconFile = certIconUrl ? null : resolveCourseIconFile(code, category, name);
  const useLightIcon = Boolean(iconFile && !isDark && !lightImgFailed);
  const iconSrc = certIconUrl
    ? certIconUrl
    : iconFile
      ? useLightIcon
        ? `${import.meta.env.BASE_URL}course-icons/light/${iconFile}`
        : !darkImgFailed
          ? `${import.meta.env.BASE_URL}course-icons/${iconFile}`
          : null
      : null;
  const sizeClass =
    size === 'xs'
      ? 'h-5 w-5 rounded-md'
      : size === 'sm'
        ? 'h-10 w-10 rounded-xl'
        : size === 'lg'
          ? 'h-12 w-12 rounded-xl'
          : 'h-11 w-11 rounded-xl';
  const iconSizeClass =
    size === 'xs'
      ? 'h-3.5 w-3.5'
      : size === 'sm'
        ? 'h-6 w-6'
        : size === 'lg'
          ? 'h-8 w-8'
          : 'h-7 w-7';

  return (
    <div
      aria-hidden="true"
      className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br ring-1 ring-inset ${style.container} ${sizeClass} ${className}`}
    >
      {iconSrc ? (
        <img
          src={iconSrc}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => {
            if (certIconUrl) {
              setCertImgFailed(true);
            } else if (useLightIcon) {
              setLightImgFailed(true);
            } else {
              setDarkImgFailed(true);
            }
          }}
          className="h-full w-full object-cover"
        />
      ) : (
        <>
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
        </>
      )}

      {/* Course Part Number Corner Badge (strictly from course name) */}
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
