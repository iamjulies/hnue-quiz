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
