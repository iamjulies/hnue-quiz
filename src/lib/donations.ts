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
  const packs = amount / NOODLE_PACK_UNIT_VND;
  const formatted = Number.isInteger(packs) ? String(packs) : packs.toFixed(1).replace(/\.0$/, '');
  return `${formatted} gói mì`;
}
