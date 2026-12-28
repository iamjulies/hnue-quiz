import { useEffect, useState } from 'react';
import { getCached, loadSWR } from './cache';
import { queryPublicWithFallback, supabase } from './supabase';
import { cfMessages, isCfPrimaryActive } from './cfDataApi';

export type PresetMessageCategory = 'quiz' | 'quick';

export interface PresetMessageItem {
  code: number;
  label: string;
  category: PresetMessageCategory;
  sort_order: number;
}

export const PRESET_MESSAGES_CACHE_KEY = 'preset_messages:active:v1';
const PRESET_MESSAGES_TTL_MS = 60 * 60 * 1000; // 1 giờ

export const DEFAULT_PRESET_MESSAGES: PresetMessageItem[] = [
  { code: 1, label: 'Thách bạn vượt qua điểm số của mình ở đề này!', category: 'quiz', sort_order: 1 },
  { code: 2, label: 'Đề này hay lắm, vào làm thử xem!', category: 'quiz', sort_order: 2 },
  { code: 3, label: 'Cùng cày đề này để ôn thi nhé!', category: 'quiz', sort_order: 3 },
  { code: 4, label: 'Mình vừa làm xong đề này, tới lượt bạn đó!', category: 'quiz', sort_order: 4 },
  { code: 5, label: 'Đề này hơi khó, thử sức xem bạn được mấy điểm?', category: 'quiz', sort_order: 5 },
  { code: 6, label: 'Đang rủ bạn vào ôn thi cùng nè!', category: 'quick', sort_order: 6 },
  { code: 7, label: 'Hôm nay đã giữ chuỗi Streak chưa? Vào làm 1 đề thôi!', category: 'quick', sort_order: 7 },
  { code: 8, label: 'Chúc bạn ôn thi thật tốt và đạt điểm cao nhé!', category: 'quick', sort_order: 8 },
];

export async function fetchPresetMessages(
  onUpdate?: (messages: PresetMessageItem[]) => void,
): Promise<PresetMessageItem[]> {
  const cached = getCached<PresetMessageItem[]>(PRESET_MESSAGES_CACHE_KEY, PRESET_MESSAGES_TTL_MS, {
    persist: true,
  });
  if (cached?.data && cached.data.length > 0 && onUpdate) {
    onUpdate(cached.data);
  }

  try {
    const res = await loadSWR<PresetMessageItem[]>(
      PRESET_MESSAGES_CACHE_KEY,
      async () => {
        const { data, error } = await queryPublicWithFallback((client) =>
          client
            .from('preset_messages')
            .select('code, label, category, sort_order')
            .eq('is_active', true)
            .order('sort_order', { ascending: true })
            .order('code', { ascending: true }),
        );
        if (error) throw error;
        const rows = (data as PresetMessageItem[]) ?? [];
        return rows.length > 0 ? rows : DEFAULT_PRESET_MESSAGES;
      },
      (fresh) => {
        if (fresh.length > 0) onUpdate?.(fresh);
      },
      { ttlMs: PRESET_MESSAGES_TTL_MS, persist: true },
    );
    return res && res.length > 0 ? res : DEFAULT_PRESET_MESSAGES;
  } catch {
    return cached?.data && cached.data.length > 0 ? cached.data : DEFAULT_PRESET_MESSAGES;
  }
}

export function usePresetMessages(): PresetMessageItem[] {
  const [messages, setMessages] = useState<PresetMessageItem[]>(() => {
    const cached = getCached<PresetMessageItem[]>(PRESET_MESSAGES_CACHE_KEY, PRESET_MESSAGES_TTL_MS, {
      persist: true,
    });
    return cached?.data && cached.data.length > 0 ? cached.data : DEFAULT_PRESET_MESSAGES;
  });

  useEffect(() => {
    let active = true;
    void fetchPresetMessages((next) => {
      if (active) setMessages(next);
    }).then((next) => {
      if (active) setMessages(next);
    });
    return () => {
      active = false;
    };
  }, []);

  return messages;
}

export function getPresetMessageLabel(
  code?: number | null,
  messages: PresetMessageItem[] = DEFAULT_PRESET_MESSAGES,
): string {
  if (typeof code !== 'number' || !Number.isFinite(code)) {
    return 'vừa gửi cho bạn một lời nhắc ôn thi!';
  }
  const found =
    messages.find((m) => m.code === code) ??
    DEFAULT_PRESET_MESSAGES.find((m) => m.code === code);
  return found ? found.label : `vừa gửi lời nhắn (#${code})!`;
}

export const CHAT_STICKER_LABELS: Record<string, string> = {
  'qua-mon': 'Qua môn!',
  '10-diem': '10 điểm!',
  'cuu-tui': 'Cứu tui!',
  'hoc-di': 'Học đi bạn ơi!',
  'chay-qua': 'Cháy quá!',
  'ngu-thoi': 'Ngủ thôi!',
  'doi-qua': 'Đói quá!',
  'thi-tot-nha': 'Thi tốt nha!',
  'hoc-lai-mat-thoi': 'Chắc tui học lại mất thôi!!',
  'hoc-cai-thien': 'Quyết tâm học cải!',
  'he-lo': 'Hé lô',
  'super-cobra': 'Super cobra!',
  'thanh-iuu': 'Thanh iuu!',
  'lua-day': 'Lừa đấy :)',
  'gioi-vay-ma': 'Giỏi vậy má!?',
  'chiu-roi': 'Chịu rồi!',
  'ua-gi-z': 'Ủa gì z?',
  'khoc-thet': 'Huhu cứu!',
  'chay-kthp': 'Chạy KTHP!',
  'manifest-full-a': 'Manifest full A!',
  'ngap-mon': 'Ngập môn đại cương!',
  'mac-am-on-thi': 'Mặc ấm ôn thi!',
  'tho-oxy': 'Thở oxy!',
};

export function parseStickerId(text?: string | null): string | null {
  if (!text) return null;
  const match = text.trim().match(/^\[sticker:([a-z0-9-]+)\]$/i);
  if (!match) return null;
  const id = match[1].toLowerCase();
  return id in CHAT_STICKER_LABELS ? id : null;
}

export function getFriendMessageText(
  msg: { custom_text?: string | null; msg_code?: number | null; recalled_at?: string | null },
  messages: PresetMessageItem[] = DEFAULT_PRESET_MESSAGES,
): string {
  if (msg.recalled_at) {
    return 'Tin nhắn đã được thu hồi';
  }
  const custom = msg.custom_text?.trim();
  if (custom) {
    const stickerId = parseStickerId(custom);
    if (stickerId) {
      return `[Sticker] ${CHAT_STICKER_LABELS[stickerId]}`;
    }
    return custom;
  }
  return getPresetMessageLabel(msg.msg_code, messages);
}

export async function sendFriendPing(params: {
  targetUserId: string;
  msgCode?: number | null;
  quizId?: string | null;
  customText?: string | null;
  replyToId?: string | null;
}): Promise<void> {
  const cleanedText = params.customText?.trim() || null;
  if (isCfPrimaryActive()) {
    await cfMessages.sendPing({
      targetUserId: params.targetUserId,
      msgCode: cleanedText ? null : (params.msgCode ?? null),
      quizId: params.quizId ?? null,
      customText: cleanedText,
      replyToId: params.replyToId ?? null,
    });
    return;
  }
  const { error } = await supabase.rpc('send_friend_ping', {
    p_target_user_id: params.targetUserId,
    p_msg_code: cleanedText ? null : (params.msgCode ?? null),
    p_quiz_id: params.quizId ?? null,
    p_custom_text: cleanedText,
    p_reply_to_id: params.replyToId ?? null,
  });
  if (error) throw error;
}

export async function recallFriendMessage(messageId: string): Promise<void> {
  if (isCfPrimaryActive()) {
    await cfMessages.recall(messageId);
    return;
  }
  const { error } = await supabase.rpc('recall_friend_message', {
    p_message_id: messageId,
  });
  if (error) throw error;
}

export async function editFriendMessage(messageId: string, newText: string): Promise<void> {
  if (isCfPrimaryActive()) {
    await cfMessages.edit(messageId, newText.trim());
    return;
  }
  const { error } = await supabase.rpc('edit_friend_message', {
    p_message_id: messageId,
    p_new_text: newText.trim(),
  });
  if (error) throw error;
}
