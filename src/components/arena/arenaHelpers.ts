import type { ArenaPowerUpEvent, ArenaPowerUpType } from '../../lib/cfDataApi';

export const POWERUP_META: Record<
  ArenaPowerUpType,
  {
    emoji: string;
    shortTitle: string;
    desc: string;
    cardCls: string;
  }
> = {
  double_points: {
    emoji: '⚡',
    shortTitle: 'x2 Điểm',
    desc: 'Nhân đôi số điểm nhận được ở câu trả lời đúng tiếp theo.',
    cardCls:
      'border-amber-300/90 bg-gradient-to-br from-amber-50 to-orange-50 text-amber-950 dark:border-amber-700/70 dark:from-amber-950/60 dark:to-orange-950/50 dark:text-amber-100',
  },
  fifty_fifty: {
    emoji: '✂️',
    shortTitle: 'Loại 50/50',
    desc: 'Gạch bỏ 2 đáp án sai trên câu trắc nghiệm 4 lựa chọn.',
    cardCls:
      'border-sky-300/90 bg-gradient-to-br from-sky-50 to-indigo-50 text-sky-950 dark:border-sky-700/70 dark:from-sky-950/60 dark:to-indigo-950/50 dark:text-sky-100',
  },
  streak_saver: {
    emoji: '💖',
    shortTitle: 'Bảo vệ chuỗi',
    desc: 'Giữ nguyên chuỗi Streak và miễn -250đ nếu lỡ chọn sai 1 lần.',
    cardCls:
      'border-rose-300/90 bg-gradient-to-br from-rose-50 to-pink-50 text-rose-950 dark:border-rose-700/70 dark:from-rose-950/60 dark:to-pink-950/50 dark:text-rose-100',
  },
  mirror_shield: {
    emoji: '🛡️',
    shortTitle: 'Khiên phản đòn',
    desc: 'Ẩn với đối thủ 25s! Ai tấn công bạn sẽ bị bật ngược đòn vào chính họ.',
    cardCls:
      'border-emerald-300/90 bg-gradient-to-br from-emerald-50 to-teal-50 text-emerald-950 dark:border-emerald-700/70 dark:from-emerald-950/60 dark:to-teal-950/50 dark:text-emerald-100',
  },
  freeze: {
    emoji: '❄️',
    shortTitle: 'Đóng băng 4s',
    desc: 'Đóng băng nút chọn đáp án của 1 đối thủ trong 4 giây.',
    cardCls:
      'border-cyan-300/90 bg-gradient-to-br from-cyan-50 to-sky-100 text-cyan-950 dark:border-cyan-700/70 dark:from-cyan-950/65 dark:to-sky-950/60 dark:text-cyan-100',
  },
  ink_blur: {
    emoji: '🐙',
    shortTitle: 'Mực mù 5s',
    desc: 'Phun mực làm mờ đề bài của 1 đối thủ trong 5 giây.',
    cardCls:
      'border-violet-300/90 bg-gradient-to-br from-violet-50 to-slate-100 text-violet-950 dark:border-violet-700/70 dark:from-violet-950/65 dark:to-slate-900/75 dark:text-violet-100',
  },
  steal_points: {
    emoji: '💸',
    shortTitle: 'Cướp 200đ',
    desc: 'Lấy ngay tối đa 200 điểm từ 1 đối thủ cộng thẳng vào điểm của bạn!',
    cardCls:
      'border-fuchsia-300/90 bg-gradient-to-br from-fuchsia-50 to-amber-50 text-fuchsia-950 dark:border-fuchsia-700/70 dark:from-fuchsia-950/60 dark:to-amber-950/45 dark:text-fuchsia-100',
  },
};

export function formatPowerUpFeedText(ev: ArenaPowerUpEvent): string {
  const skill = POWERUP_META[ev.skillType];
  const label = skill ? `${skill.emoji} ${skill.shortTitle}` : ev.skillType;
  if (ev.reflected) {
    return `🛡️ GẬY ÔNG ĐẬP LƯNG ÔNG! ${ev.targetName || 'Đối thủ'} phản ngược ${label} vào ${ev.actorName}!`;
  }
  switch (ev.skillType) {
    case 'steal_points':
      return `💸 ${ev.actorName} vừa cướp ${Number(ev.amount || 0)}đ của ${ev.targetName || 'đối thủ'}!`;
    case 'freeze':
      return `❄️ ${ev.actorName} đóng băng ${ev.targetName || 'đối thủ'} 4 giây!`;
    case 'ink_blur':
      return `🐙 ${ev.actorName} thả Mực mù che đề của ${ev.targetName || 'đối thủ'}!`;
    case 'double_points':
      return `⚡ ${ev.actorName} kích hoạt x2 Điểm!`;
    case 'fifty_fifty':
      return `✂️ ${ev.actorName} vừa dùng thẻ 50/50!`;
    case 'streak_saver':
      return `💖 ${ev.actorName} bật Bảo vệ chuỗi!`;
    default:
      return `${label} — ${ev.actorName}`;
  }
}

export const GUEST_NICKNAME_KEY = 'hnue:arena-guest-name';
export const GUEST_ID_KEY = 'hnue:arena-guest-id';

export function getOrCreateArenaGuestId(): string {
  try {
    const existing = sessionStorage.getItem(GUEST_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        : `g${Math.random().toString(36).slice(2, 14)}`;
    sessionStorage.setItem(GUEST_ID_KEY, generated);
    return generated;
  } catch {
    return `g${Math.random().toString(36).slice(2, 12)}`;
  }
}

export const KAHOOT_OPTION_THEMES = [
  {
    symbol: '▲',
    idle: 'border-rose-300/80 bg-rose-50/90 text-rose-950 hover:border-rose-400 hover:bg-rose-100/90 dark:border-rose-700/70 dark:bg-rose-950/45 dark:text-rose-100 dark:hover:border-rose-500',
    picked:
      'border-rose-500 bg-rose-600 text-white ring-2 ring-rose-300 shadow-lg dark:border-rose-400 dark:bg-rose-600 dark:ring-rose-500/40',
    badge: 'bg-rose-500 text-white',
    bar: 'bg-rose-500',
  },
  {
    symbol: '◆',
    idle: 'border-sky-300/80 bg-sky-50/90 text-sky-950 hover:border-sky-400 hover:bg-sky-100/90 dark:border-sky-700/70 dark:bg-sky-950/45 dark:text-sky-100 dark:hover:border-sky-500',
    picked:
      'border-sky-500 bg-sky-600 text-white ring-2 ring-sky-300 shadow-lg dark:border-sky-400 dark:bg-sky-600 dark:ring-sky-500/40',
    badge: 'bg-sky-500 text-white',
    bar: 'bg-sky-500',
  },
  {
    symbol: '●',
    idle: 'border-amber-300/80 bg-amber-50/90 text-amber-950 hover:border-amber-400 hover:bg-amber-100/90 dark:border-amber-700/70 dark:bg-amber-950/45 dark:text-amber-100 dark:hover:border-amber-500',
    picked:
      'border-amber-500 bg-amber-500 text-slate-950 ring-2 ring-amber-300 shadow-lg dark:border-amber-400 dark:bg-amber-500 dark:text-slate-950 dark:ring-amber-500/40',
    badge: 'bg-amber-500 text-slate-950',
    bar: 'bg-amber-500',
  },
  {
    symbol: '■',
    idle: 'border-emerald-300/80 bg-emerald-50/90 text-emerald-950 hover:border-emerald-400 hover:bg-emerald-100/90 dark:border-emerald-700/70 dark:bg-emerald-950/45 dark:text-emerald-100 dark:hover:border-emerald-500',
    picked:
      'border-emerald-500 bg-emerald-600 text-white ring-2 ring-emerald-300 shadow-lg dark:border-emerald-400 dark:bg-emerald-600 dark:ring-emerald-500/40',
    badge: 'bg-emerald-500 text-white',
    bar: 'bg-emerald-500',
  },
];

export function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatMmSs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export interface ArenaQuestionInputState {
  selectedIndex?: number;
  selectedIndices?: number[];
  tfSelected?: Array<boolean | null>;
  shortAnswerText?: string;
  matchAnswers?: Record<string, string>;
}

export function isArenaInputAnswered(resp?: ArenaQuestionInputState | null): boolean {
  if (!resp) return false;
  if (typeof resp.selectedIndex === 'number' && resp.selectedIndex >= 0) return true;
  if (Array.isArray(resp.selectedIndices) && resp.selectedIndices.length > 0) return true;
  if (Array.isArray(resp.tfSelected) && resp.tfSelected.some((v) => v === true || v === false)) {
    return true;
  }
  if (typeof resp.shortAnswerText === 'string' && resp.shortAnswerText.trim().length > 0) {
    return true;
  }
  if (
    resp.matchAnswers &&
    Object.values(resp.matchAnswers).some((v) => typeof v === 'string' && v.trim().length > 0)
  ) {
    return true;
  }
  return false;
}

function hashSeedFnv1a(seedStr: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

export function shuffleRaceQuestionsDeterministic<T>(items: T[], seedStr: string): T[] {
  if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? items : [];
  const arr = [...items];
  let state = hashSeedFnv1a(seedStr);
  const nextRand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}
