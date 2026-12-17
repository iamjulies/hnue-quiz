export const DONATE_BANK_CONFIG = {
  bankCode: 'MB',
  bankDisplayName: 'MB Bank (Ngân hàng Quân đội)',
  accountNumber: '0916541813',
  accountName: 'NONG DUC HAO',
} as const;

export const DONATE_ADMIN_EMAILS = [
  'duwchao@gmail.com',
  'stu765211004@hnue.edu.vn',
] as const;

export function isDonateAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return DONATE_ADMIN_EMAILS.some((adminEmail) => adminEmail === normalized);
}

export type DonatePackageCode = 'mi_tre_em' | 'mi_omachi' | 'mi_tomyum' | 'custom';

export interface DonatePackageOption {
  code: DonatePackageCode;
  amount: number | null;
  label: string;
  subtitle: string;
}

export const DONATE_PACKAGES: DonatePackageOption[] = [
  { code: 'mi_tre_em', amount: 10000, label: '10.000đ', subtitle: '🍜 Mì trẻ em' },
  { code: 'mi_omachi', amount: 20000, label: '20.000đ', subtitle: '🥢 Mì Omachi' },
  { code: 'mi_tomyum', amount: 50000, label: '50.000đ', subtitle: '🔥 Mì cay Tomyum' },
  { code: 'custom', amount: null, label: 'Tùy tâm', subtitle: '💝 Nhập số ≥ 2.000đ' },
];

export const MIN_CUSTOM_DONATE_AMOUNT = 2000;
export const NOODLE_PACK_UNIT_VND = 10000;

const TRANSFER_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateTransferCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += TRANSFER_CODE_CHARS[Math.floor(Math.random() * TRANSFER_CODE_CHARS.length)];
  }
  return `HNUE${suffix}`;
}

export function buildVietQrUrl(amount: number, transferCode: string): string {
  const params = new URLSearchParams();
  if (amount > 0) {
    params.set('amount', String(Math.round(amount)));
  }
  params.set('addInfo', transferCode);
  params.set('accountName', DONATE_BANK_CONFIG.accountName);
  return `https://img.vietqr.io/image/${DONATE_BANK_CONFIG.bankCode}-${DONATE_BANK_CONFIG.accountNumber}-compact2.png?${params.toString()}`;
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

export function formatNoodlePacks(amount: number): string {
  const clean = Math.max(0, Math.round(Number(amount) || 0));
  if (clean < 10000) {
    return '💝 Gói Tùy Tâm';
  }

  let rem = clean;
  const tomyum = Math.floor(rem / 50000);
  rem %= 50000;
  const omachi = Math.floor(rem / 20000);
  rem %= 20000;
  const treEm = Math.floor(rem / 10000);
  rem %= 10000;

  const nonZeroTypes = (tomyum > 0 ? 1 : 0) + (omachi > 0 ? 1 : 0) + (treEm > 0 ? 1 : 0);
  if (nonZeroTypes === 1 && rem === 0) {
    if (tomyum > 0) return `🔥 ${tomyum} Mì Cay Tomyum`;
    if (omachi > 0) return `🥢 ${omachi} Mì Omachi`;
    return `🍜 ${treEm} Mì Trẻ Em`;
  }

  const parts: string[] = [];
  if (tomyum > 0) parts.push(`🔥 ${tomyum} Tomyum`);
  if (omachi > 0) parts.push(`🥢 ${omachi} Omachi`);
  if (treEm > 0) parts.push(`🍜 ${treEm} Mì Trẻ Em`);
  if (rem >= 2000 && parts.length < 2) {
    parts.push('💝 Tùy tâm');
  }

  return parts.slice(0, 3).join(' + ');
}
