import type { SocialLinks } from '../types/database';

export type SocialPlatform = keyof SocialLinks;

export interface SocialPlatformConfig {
  key: SocialPlatform;
  label: string;
  placeholder: string;
}

export const SOCIAL_PLATFORMS: SocialPlatformConfig[] = [
  { key: 'facebook', label: 'Facebook', placeholder: '@username hoặc https://facebook.com/...' },
  { key: 'instagram', label: 'Instagram', placeholder: '@username hoặc https://instagram.com/...' },
  { key: 'tiktok', label: 'TikTok', placeholder: '@username hoặc https://tiktok.com/@...' },
  { key: 'threads', label: 'Threads', placeholder: '@username hoặc https://threads.net/@...' },
  { key: 'github', label: 'GitHub', placeholder: '@username hoặc https://github.com/...' },
  { key: 'website', label: 'Website', placeholder: 'https://example.com' },
];

export function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeSocialLink(
  platform: SocialPlatform,
  rawInput: string,
): { value: string | null; error?: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { value: null };
  }

  let candidate = trimmed;

  // Allow @username shorthand for social platforms (not website)
  if (platform !== 'website' && trimmed.startsWith('@')) {
    const handle = trimmed.replace(/^@+/, '').trim();
    if (!handle || /\s/.test(handle) || handle.includes(':')) {
      return { value: null, error: `${platform}: Tên người dùng không hợp lệ.` };
    }
    switch (platform) {
      case 'facebook':
        candidate = `https://www.facebook.com/${handle}`;
        break;
      case 'instagram':
        candidate = `https://www.instagram.com/${handle}`;
        break;
      case 'tiktok':
        candidate = `https://www.tiktok.com/@${handle}`;
        break;
      case 'threads':
        candidate = `https://www.threads.net/@${handle}`;
        break;
      case 'github':
        candidate = `https://github.com/${handle}`;
        break;
    }
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    // No scheme prefix: only auto-prepend https:// if it looks like a domain/path without spaces
    if (/\s/.test(trimmed) || !trimmed.includes('.')) {
      return {
        value: null,
        error:
          platform === 'website'
            ? 'Website phải là đường dẫn https:// hoặc http:// hợp lệ.'
            : `${platform}: Nhập @username hoặc đường dẫn https://... hợp lệ.`,
      };
    }
    candidate = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        value: null,
        error: 'Chỉ chấp nhận liên kết bắt đầu bằng https:// hoặc http://.',
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        value: null,
        error: 'Tên miền liên kết không hợp lệ.',
      };
    }
    return { value: parsed.toString() };
  } catch {
    return {
      value: null,
      error: 'Đường dẫn không hợp lệ. Vui lòng dùng dạng https://...',
    };
  }
}

export function normalizeSocialLinksMap(
  input: Partial<Record<SocialPlatform, string>>,
): { links: SocialLinks; error?: string } {
  const result: SocialLinks = {};
  for (const { key, label } of SOCIAL_PLATFORMS) {
    const raw = input[key] ?? '';
    const normalized = normalizeSocialLink(key, raw);
    if (normalized.error) {
      return { links: result, error: `${label}: ${normalized.error}` };
    }
    if (normalized.value) {
      result[key] = normalized.value;
    }
  }
  return { links: result };
}

export function getSafeSocialEntries(
  links?: SocialLinks | null,
): Array<{ key: SocialPlatform; label: string; url: string; displayText: string }> {
  if (!links || typeof links !== 'object') return [];
  const entries: Array<{ key: SocialPlatform; label: string; url: string; displayText: string }> =
    [];
  for (const { key, label } of SOCIAL_PLATFORMS) {
    const raw = links[key];
    if (!raw || !isSafeHttpUrl(raw)) continue;
    let displayText = label;
    try {
      const parsed = new URL(raw);
      const pathPart = parsed.pathname.replace(/^\/+|\/+$/g, '');
      if (key === 'website') {
        displayText = parsed.hostname.replace(/^www\./, '');
      } else if (pathPart && !pathPart.includes('/') && pathPart.length <= 24) {
        displayText = pathPart.startsWith('@') ? pathPart : `@${pathPart}`;
      }
    } catch {
      displayText = label;
    }
    entries.push({ key, label, url: raw, displayText });
  }
  return entries;
}
