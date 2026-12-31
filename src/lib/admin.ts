import { supabase } from './supabase';
import { cfContent, isCfPrimaryActive } from './cfDataApi';

export const APP_ADMIN_EMAILS = [
  'duwchao@gmail.com',
  'stu765211004@hnue.edu.vn',
] as const;

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return APP_ADMIN_EMAILS.some((adminEmail) => adminEmail === normalized);
}

/**
 * Mirrors Worker `hasPremiumAiAccess` — ready for future VIP subscription check.
 */
export function hasPremiumAiAccess(email?: string | null): boolean {
  return isAdminEmail(email);
}

export type AdminEditTargetType = 'quiz' | 'study_note' | 'course';

export const DEFAULT_ADMIN_EDIT_NOTE =
  'Admin đã rà soát và cập nhật nội dung / sửa lỗi hiển thị';

export async function sendAdminEditNotification(params: {
  ownerId?: string | null;
  adminUserId?: string | null;
  targetType: AdminEditTargetType;
  targetId: string;
  targetTitle: string;
  editNote?: string;
  quizId?: string | null;
}): Promise<void> {
  const { ownerId, adminUserId, targetType, targetId, targetTitle, editNote, quizId } = params;
  if (!ownerId || !adminUserId || ownerId === adminUserId) return;

  const trimmedNote = editNote?.trim() || DEFAULT_ADMIN_EDIT_NOTE;
  const payloadMetadata = {
    target_type: targetType,
    target_id: targetId,
    target_title: targetTitle,
    quiz_title: targetType === 'quiz' ? targetTitle : undefined,
    edit_note: trimmedNote,
  };
  if (isCfPrimaryActive()) {
    try {
      await cfContent.sendAdminNotification({
        user_id: ownerId,
        quiz_id: targetType === 'quiz' ? (quizId ?? targetId) : null,
        metadata: payloadMetadata,
      });
    } catch (err) {
      console.warn('Failed to send admin edit notification:', err);
    }
    return;
  }

  const { error } = await supabase.from('notifications').insert({
    user_id: ownerId,
    actor_id: adminUserId,
    type: 'admin_edited',
    quiz_id: targetType === 'quiz' ? (quizId ?? targetId) : null,
    metadata: payloadMetadata,
  });
  if (error) {
    console.warn('Failed to send admin edit notification:', error.message);
  }
}
