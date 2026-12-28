import { PUBLIC_CACHE_URL, SUPABASE_URL, USE_D1_READ, supabase, supabasePublic } from './supabase';
import { isCfPrimaryActive } from './cfDataApi';

export interface ProfileAffiliationLike {
  student_class?: string | null;
  faculty?: string | null;
  school?: string | null;
}

/**
 * Formats non-empty class, faculty, and school fields into a concise display line
 * such as "K76K • Khoa Hóa học • ĐH Sư phạm Hà Nội".
 */
export function formatProfileAffiliation(profile?: ProfileAffiliationLike | null): string {
  if (!profile) return '';
  return [profile.student_class, profile.faculty, profile.school]
    .map((part) => part?.trim() || '')
    .filter(Boolean)
    .join(' • ');
}

/** Strips Vietnamese diacritics and converts đ/Đ to d/D, returning lowercase trimmed text if desired. */
export function stripVietnameseDiacritics(input: string): string {
  return input
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function mapLeetspeak(input: string): string {
  return input
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/!/g, 'i');
}

function collapseSingleCharRuns(spacedText: string): string {
  return spacedText.replace(
    /(?<![a-z0-9])(?:[a-z0-9]\s+){1,}[a-z0-9](?![a-z0-9])/g,
    (match) => match.replace(/\s+/g, ''),
  );
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTerm(haystack: string, term: string): boolean {
  const escaped = escapeRegex(term);
  const re = new RegExp(`(?:^|[^a-z0-9\\u00C0-\\u1EF9])${escaped}(?:$|[^a-z0-9\\u00C0-\\u1EF9])`, 'i');
  return re.test(haystack);
}

const SYSTEM_IMPERSONATION_TERMS = [
  'admin',
  'administrator',
  'adminstrator',
  'sysadmin',
  'superadmin',
  'system',
  'he thong',
  'hethong',
  'moderator',
  'mod',
  'root',
  'superuser',
  'webmaster',
  'support',
  'ho tro',
  'cskh',
  'quan tri',
  'quan tri vien',
  'quantrivien',
  'ban quan tri',
  'banquantri',
  'bqt',
  'official',
  'hnue quiz',
  'hnuequiz',
  'chinh thuc',
  'bot',
  'chatbot',
  'staff',
  'owner',
];

const TONED_VIETNAMESE_PROFANITY = [
  'đụ',
  'địt',
  'lồn',
  'cặc',
  'buồi',
  'đéo',
  'đĩ',
  'đỉ',
  'điếm',
  'cứt',
  'nứng',
  'chịch',
  'liếm',
  'bú cu',
  'bú lồn',
  'mút cu',
  'sóc lọ',
  'vãi lồn',
  'đầu buồi',
  'làm tình',
  'gạ tình',
  'hiếp dâm',
  'loạn luân',
  'dâm đãng',
  'thủ dâm',
  'súc vật',
  'khốn nạn',
  'mất dạy',
  'óc chó',
  'ngu học',
  'đồ chó',
  'con chó',
  'đm',
  'đkm',
  'đmm',
];

const NORMALIZED_PROFANITY_TERMS = [
  'dm',
  'dcm',
  'dkm',
  'dmm',
  'vcl',
  'vkl',
  'vl',
  'clmm',
  'cc',
  'duma',
  'dume',
  'du ma',
  'du me',
  'dit me',
  'ditme',
  'con cac',
  'concac',
  'oc cho',
  'occho',
  'suc vat',
  'sucvat',
  'khon nan',
  'mat day',
  'ngu hoc',
  'do cho',
  'con cho',
  'chich',
  'thu dam',
  'dam dang',
  'lam tinh',
  'lamtinh',
  'ga tinh',
  'gatinh',
  'hiep dam',
  'hiepdam',
  'loan luan',
  'loanluan',
  'bu cu',
  'bucu',
  'bu lon',
  'bulon',
  'mut cu',
  'mutcu',
  'soc lo',
  'soclo',
  'vai lon',
  'vailon',
  'dau buoi',
  'daubuoi',
  'con di',
  'condi',
  'con diem',
  'condiem',
  'sex',
  'xxx',
  'jav',
  'loz',
  'l0z',
  'fuk',
  'fck',
  'fuck',
  'fucker',
  'fucking',
  'motherfucker',
  'shit',
  'bullshit',
  'bitch',
  'asshole',
  'dumbass',
  'jackass',
  'bastard',
  'cunt',
  'dick',
  'cock',
  'pussy',
  'whore',
  'slut',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'porn',
  'hentai',
];

// Ambiguous ascii-stripped tokens paired with safe accented Vietnamese words (to avoid false positives on real names)
const TONE_GUARDED_PROFANITY: Array<{ term: string; safeAccented: string[] }> = [
  { term: 'lon', safeAccented: ['lớn'] },
  { term: 'cac', safeAccented: ['các'] },
  { term: 'dit', safeAccented: [] },
  { term: 'buoi', safeAccented: ['bưởi', 'buổi'] },
  { term: 'deo', safeAccented: ['dẻo', 'đèo', 'dẽo'] },
  { term: 'liem', safeAccented: ['liêm'] },
];

/**
 * Validates a user's display name (`full_name`) against system-impersonation terms and profanity,
 * using diacritic stripping, separator collapsing, leetspeak normalization, and word boundaries.
 * Returns a clear Vietnamese error message if invalid, or `null` if valid.
 */
export function validateDisplayName(
  rawName: string,
  options?: { allowEmpty?: boolean },
): string | null {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return options?.allowEmpty ? null : 'Vui lòng nhập họ và tên hiển thị.';
  }
  if (trimmed.length < 2) {
    return 'Tên hiển thị phải có ít nhất 2 ký tự.';
  }
  if (trimmed.length > 60) {
    return 'Tên hiển thị không được vượt quá 60 ký tự.';
  }

  const sepRegex = /[._\-/\\|,;:~+*'"!?()[\]{}]+/g;
  const loweredToned = trimmed.toLowerCase().replace(sepRegex, ' ').replace(/\s+/g, ' ').trim();
  const loweredTonedCollapsed = trimmed.toLowerCase().replace(sepRegex, '').replace(/\s+/g, ' ').trim();

  // View 1: separators turned into spaces (e.g. "admin.hnue" -> "admin hnue")
  const viewSpaced = mapLeetspeak(stripVietnameseDiacritics(loweredToned))
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // View 2: intra-word separators collapsed directly (e.g. "a.d.m.i.n" or "ad-min" -> "admin")
  const viewCollapsedSep = mapLeetspeak(stripVietnameseDiacritics(loweredTonedCollapsed))
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // View 3: single-character space-separated evasions collapsed (e.g. "a d m i n" -> "admin")
  const viewSingleChars = collapseSingleCharRuns(viewSpaced);

  const views = [viewSpaced, viewCollapsedSep, viewSingleChars];

  for (const term of SYSTEM_IMPERSONATION_TERMS) {
    if (views.some((v) => containsWholeTerm(v, term))) {
      return 'Tên hiển thị không được chứa từ khóa giả mạo hệ thống hoặc ban quản trị (VD: Admin, System, Mod, Support, Bot...).';
    }
  }

  for (const term of TONED_VIETNAMESE_PROFANITY) {
    if (containsWholeTerm(loweredToned, term) || containsWholeTerm(loweredTonedCollapsed, term)) {
      return 'Tên hiển thị chứa từ ngữ không phù hợp. Vui lòng sử dụng tên lịch sự.';
    }
  }

  for (const term of NORMALIZED_PROFANITY_TERMS) {
    if (views.some((v) => containsWholeTerm(v, term))) {
      return 'Tên hiển thị chứa từ ngữ không phù hợp. Vui lòng sử dụng tên lịch sự.';
    }
  }

  const originalTokens = loweredToned.split(/\s+/).filter(Boolean);
  for (const { term, safeAccented } of TONE_GUARDED_PROFANITY) {
    if (views.some((v) => containsWholeTerm(v, term))) {
      const hasSafeAccented = originalTokens.some((tok) => safeAccented.includes(tok));
      const hasUnsafeToken = originalTokens.some((tok) => {
        const normTok = mapLeetspeak(stripVietnameseDiacritics(tok));
        return normTok === term && !safeAccented.includes(tok);
      });
      if (!hasSafeAccented || hasUnsafeToken) {
        return 'Tên hiển thị chứa từ ngữ không phù hợp. Vui lòng sử dụng tên lịch sự.';
      }
    }
  }

  return null;
}

/**
 * Returns `rawName` trimmed if valid, otherwise returns `fallback` (e.g. 'Thành viên HNUE').
 * Used on Google sign-up and defensively when rendering legacy profile names.
 */
export function sanitizeDisplayName(
  rawName?: string | null,
  fallback = 'Thành viên',
): string {
  const trimmed = rawName?.trim() || '';
  if (!trimmed) return fallback;
  return validateDisplayName(trimmed) === null ? trimmed : fallback;
}

export interface PublicProfileSearchItem {
  id: string;
  full_name: string;
  student_class: string | null;
  school: string | null;
  avatar_url: string;
}

/**
 * Lightweight user search querying only public profile columns with limit.
 * Requires at least 2 non-whitespace characters to avoid scanning all profiles.
 */
export async function searchPublicProfiles(
  query: string,
  limit = 8,
): Promise<PublicProfileSearchItem[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const escaped = trimmed.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  let rowsData: Array<{
    id: string;
    full_name?: string | null;
    student_class?: string | null;
    school?: string | null;
    avatar_url?: string | null;
  }> | null = null;

  if (
    isCfPrimaryActive() &&
    USE_D1_READ &&
    PUBLIC_CACHE_URL &&
    PUBLIC_CACHE_URL !== SUPABASE_URL
  ) {
    try {
      const { data: d1Data, error: d1Err } = await supabasePublic
        .from('profiles_public')
        .select('id, full_name, student_class, school, avatar_url')
        .ilike('full_name', `%${escaped}%`)
        .limit(limit);
      if (!d1Err && Array.isArray(d1Data)) {
        rowsData = d1Data as unknown as typeof rowsData;
      }
    } catch {
      // fallback to Supabase below
    }
  }

  if (!rowsData) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, student_class, school, avatar_url')
      .ilike('full_name', `%${escaped}%`)
      .limit(limit);
    if (error || !Array.isArray(data)) return [];
    rowsData = data;
  }

  return rowsData.map((row) => ({
    id: String(row.id),
    full_name: sanitizeDisplayName(row.full_name, 'Thành viên'),
    student_class: row.student_class ? String(row.student_class) : null,
    school: row.school ? String(row.school) : null,
    avatar_url: row.avatar_url ? String(row.avatar_url) : '',
  }));
}

export interface D1PublicProfile {
  id: string;
  full_name: string;
  student_class: string;
  school: string;
  avatar_url: string;
  updated_at?: string;
}

/**
 * Fetches non-sensitive public profile display fields (`id, full_name, student_class, school, avatar_url`)
 * from Cloudflare Worker/D1 (`profiles_public`) first, falling back to Supabase `profiles`
 * only for any IDs missing from D1 or if D1 read is unavailable.
 */
export async function fetchPublicProfilesWithFallback(
  ids: string[],
): Promise<Map<string, D1PublicProfile>> {
  const uniqueIds = Array.from(new Set(ids.map((id) => id?.trim()).filter(Boolean) as string[]));
  const map = new Map<string, D1PublicProfile>();
  if (uniqueIds.length === 0) return map;

  const CHUNK_SIZE = 60;
  const canUseD1 = Boolean(
    USE_D1_READ && PUBLIC_CACHE_URL && PUBLIC_CACHE_URL !== SUPABASE_URL,
  );

  if (canUseD1) {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      try {
        const { data, error } = await supabasePublic
          .from('profiles_public')
          .select('id, full_name, student_class, school, avatar_url, updated_at')
          .in('id', chunk);
        if (!error && Array.isArray(data)) {
          for (const row of data as D1PublicProfile[]) {
            if (row?.id) {
              map.set(row.id, {
                id: String(row.id),
                full_name: row.full_name ? String(row.full_name) : '',
                student_class: row.student_class ? String(row.student_class) : '',
                school: row.school ? String(row.school) : '',
                avatar_url: row.avatar_url ? String(row.avatar_url) : '',
                updated_at: row.updated_at ? String(row.updated_at) : undefined,
              });
            }
          }
        }
      } catch {
        // Ignore transient D1 failure; missing IDs fall back to Supabase below
      }
    }
  }

  const missingIds = uniqueIds.filter((id) => !map.has(id));
  if (missingIds.length > 0) {
    for (let i = 0; i < missingIds.length; i += CHUNK_SIZE) {
      const chunk = missingIds.slice(i, i + CHUNK_SIZE);
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, full_name, student_class, school, avatar_url')
          .in('id', chunk);
        if (!error && Array.isArray(data)) {
          for (const row of data as Array<{
            id: string;
            full_name?: string | null;
            student_class?: string | null;
            school?: string | null;
            avatar_url?: string | null;
          }>) {
            if (row?.id) {
              map.set(row.id, {
                id: String(row.id),
                full_name: row.full_name ? String(row.full_name) : '',
                student_class: row.student_class ? String(row.student_class) : '',
                school: row.school ? String(row.school) : '',
                avatar_url: row.avatar_url ? String(row.avatar_url) : '',
              });
            }
          }
        }
      } catch {
        // Ignore fallback errors cleanly
      }
    }
  }

  return map;
}
