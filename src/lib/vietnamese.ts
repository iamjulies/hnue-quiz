/**
 * Normalize Vietnamese text for accent-insensitive search:
 * lowercases, decomposes NFD accents, strips combining diacritics, and converts đ -> d.
 */
export function normalizeVietnamese(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}
