import { PUBLIC_CACHE_URL, SUPABASE_URL, supabase } from './supabase';

export type SiteNoticeTone = 'emerald' | 'amber' | 'rose' | 'indigo';

export interface SiteStatusPayload {
  enabled: boolean;
  message: string;
  tone?: SiteNoticeTone;
  id?: string;
  maintenance: boolean;
  maintenanceMessage: string;
  estimatedMinutes?: number | null;
  updatedAt?: string | null;
}

export const DEFAULT_MAINTENANCE_MESSAGE =
  'Hệ thống đang đồng bộ dữ liệu sang máy chủ mới trong khoảng 5–10 phút. Bạn quay lại sau ít phút nhé!';

export const SITE_STATUS_CHANGED_EVENT = 'hnue:site-status-changed';

export const EMPTY_SITE_STATUS: SiteStatusPayload = {
  enabled: false,
  message: '',
  tone: 'emerald',
  maintenance: false,
  maintenanceMessage: '',
  estimatedMinutes: null,
  updatedAt: null,
};

const VALID_TONES = new Set<SiteNoticeTone>(['emerald', 'amber', 'rose', 'indigo']);

export function normalizeSiteStatus(raw: unknown): SiteStatusPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_SITE_STATUS };
  }
  const obj = raw as Record<string, unknown>;
  const message = typeof obj.message === 'string' ? obj.message : '';
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : Boolean(message.trim());
  const toneRaw = typeof obj.tone === 'string' ? (obj.tone as SiteNoticeTone) : 'emerald';
  const tone: SiteNoticeTone = VALID_TONES.has(toneRaw) ? toneRaw : 'emerald';
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : undefined;
  const maintenance = Boolean(obj.maintenance);
  const maintenanceMessage =
    typeof obj.maintenanceMessage === 'string' ? obj.maintenanceMessage : '';
  const est = obj.estimatedMinutes;
  const estimatedMinutes =
    est === null || est === undefined || est === ''
      ? null
      : Number.isFinite(Number(est))
        ? Math.max(1, Math.min(1440, Math.round(Number(est))))
        : null;
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt.trim() : null;

  return {
    enabled,
    message,
    tone,
    ...(id ? { id } : {}),
    maintenance,
    maintenanceMessage,
    estimatedMinutes,
    updatedAt,
  };
}

export async function fetchSiteStatus(options?: {
  bypassCache?: boolean;
}): Promise<{ ok: boolean; status: SiteStatusPayload }> {
  const baseUrl = PUBLIC_CACHE_URL.replace(/\/+$/, '');
  if (!baseUrl || baseUrl === SUPABASE_URL) {
    return { ok: false, status: { ...EMPTY_SITE_STATUS } };
  }

  const query = options?.bypassCache ? `?t=${Date.now()}` : '';
  try {
    const res = await fetch(`${baseUrl}/site-notice${query}`, {
      method: 'GET',
      cache: options?.bypassCache ? 'no-store' : 'default',
    });
    if (!res.ok) {
      return { ok: false, status: { ...EMPTY_SITE_STATUS } };
    }
    const json = await res.json();
    return { ok: true, status: normalizeSiteStatus(json) };
  } catch {
    return { ok: false, status: { ...EMPTY_SITE_STATUS } };
  }
}

export function emitSiteStatusChanged(status: SiteStatusPayload): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<SiteStatusPayload>(SITE_STATUS_CHANGED_EVENT, { detail: status }));
}

export async function updateSiteStatus(
  patch: Partial<SiteStatusPayload>,
): Promise<SiteStatusPayload> {
  const baseUrl = PUBLIC_CACHE_URL.replace(/\/+$/, '');
  if (!baseUrl || baseUrl === SUPABASE_URL) {
    throw new Error('Chưa cấu hình Cloudflare Worker URL.');
  }

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Phiên đăng nhập Admin đã hết hạn. Vui lòng đăng nhập lại.');
  }

  const res = await fetch(`${baseUrl}/site-notice`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(patch),
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const errMsg =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `HTTP ${res.status}`;
    throw new Error(errMsg);
  }

  const normalized = normalizeSiteStatus(
    payload && typeof payload === 'object' && 'status' in payload
      ? (payload as { status: unknown }).status
      : payload,
  );
  emitSiteStatusChanged(normalized);
  return normalized;
}
