import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crosshair,
  Crown,
  Droplets,
  Eraser,
  Flame,
  Gift,
  Globe,
  Hammer,
  Heart,
  Loader2,
  Lock,
  LogOut,
  Medal,
  Play,
  Power,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  Snowflake,
  Sparkles,
  Swords,
  Timer,
  Trophy,
  Users,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  cfArena,
  cfFollows,
  isCfPrimaryActive,
  type ArenaAttackEffect,
  type ArenaMode,
  type ArenaPlayer,
  type ArenaPowerUpCard,
  type ArenaPowerUpEvent,
  type ArenaPowerUpType,
  type ArenaPrivatePowerUpState,
  type ArenaPublicRoomItem,
  type ArenaQuestion,
  type ArenaRoomState,
  type ArenaVisibility,
  type CfFollowMember,
} from '../lib/cfDataApi';
import { normalizeVietnamese } from '../lib/vietnamese';
import { usePageMeta } from '../lib/pageMeta';
import { sendFriendPing } from '../lib/presetMessages';
import { playCelebration, playPop, playTap, playWrong } from '../lib/sfx';
import { isCourseThpt, matchesStudyTrackCourse, useStudyTrack } from '../lib/studyTrack';
import { fetchFromR2Cdn, supabase } from '../lib/supabase';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { UserAvatar } from '../components/UserAvatar';
import { LiquidSegmentedTabs } from '../components/LiquidSegmentedTabs';
import type { Quiz } from '../types/database';

const POWERUP_META: Record<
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

function formatPowerUpFeedText(ev: ArenaPowerUpEvent): string {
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

const GUEST_NICKNAME_KEY = 'hnue:arena-guest-name';
const GUEST_ID_KEY = 'hnue:arena-guest-id';

function getOrCreateArenaGuestId(): string {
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

const KAHOOT_OPTION_THEMES = [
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

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatMmSs(ms: number): string {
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

function isArenaInputAnswered(resp?: ArenaQuestionInputState | null): boolean {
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

const ArenaQuestionInteractive: React.FC<{
  question: ArenaQuestion;
  value: ArenaQuestionInputState;
  locked: boolean;
  revealMode: boolean;
  roundDistribution?: number[] | null;
  kahootCards?: boolean;
  eliminatedIndices?: number[];
  onChange: (next: ArenaQuestionInputState) => void;
  onQuickSubmitMcq?: (selectedIndex: number) => void;
  onSubmitComplex?: () => void;
}> = ({
  question,
  value,
  locked,
  revealMode,
  roundDistribution,
  kahootCards = false,
  eliminatedIndices,
  onChange,
  onQuickSubmitMcq,
  onSubmitComplex,
}) => {
  const qType = question.question_type || 'mcq';
  const totalVotes = Array.isArray(roundDistribution)
    ? roundDistribution.reduce((s, n) => s + Number(n || 0), 0)
    : 0;

  if (qType === 'true_false') {
    const subCount = Math.max(
      question.tf_count || 0,
      Array.isArray(question.tf_answers) ? question.tf_answers.length : 0,
      Array.isArray(question.options) ? question.options.length : 4,
    );
    const currentTf = Array.from({ length: subCount }, (_, i) =>
      value.tfSelected?.[i] === true ? true : value.tfSelected?.[i] === false ? false : null,
    );
    const canSubmit = currentTf.some((v) => v !== null);

    return (
      <div className="space-y-2.5">
        {Array.from({ length: subCount }, (_, idx) => {
          const pickedVal = currentTf[idx];
          const expectedVal = revealMode ? question.tf_answers?.[idx] : undefined;
          const label = question.options?.[idx] || `Ý ${String.fromCharCode(97 + idx)}`;
          return (
            <div
              key={idx}
              className="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/80 p-3 sm:flex-row sm:items-center dark:border-slate-700/80 dark:bg-slate-900/75"
            >
              <div className="min-w-0 flex-1 text-sm text-slate-800 dark:text-slate-100">
                <span className="mr-1.5 font-extrabold text-indigo-600 dark:text-indigo-400">
                  {String.fromCharCode(97 + idx)})
                </span>
                <MathChemRenderer content={label} inline />
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {[true, false].map((choice) => {
                  const isPicked = pickedVal === choice;
                  const isExpected = revealMode && expectedVal === choice;
                  return (
                    <button
                      key={String(choice)}
                      type="button"
                      disabled={locked}
                      onClick={() => {
                        const next = [...currentTf];
                        next[idx] = choice;
                        onChange({ ...value, tfSelected: next });
                      }}
                      className={`hnue-spring-btn rounded-xl border px-3.5 py-1.5 text-xs font-extrabold transition ${
                        isExpected
                          ? 'border-emerald-500 bg-emerald-600 text-white'
                          : isPicked
                            ? revealMode && expectedVal !== choice
                              ? 'border-rose-500 bg-rose-600 text-white'
                              : 'border-indigo-500 bg-indigo-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {choice ? 'Đúng' : 'Sai'}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        {onSubmitComplex && !locked && !revealMode && (
          <button
            type="button"
            disabled={!canSubmit}
            onClick={onSubmitComplex}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> Chốt đáp án Đúng/Sai
          </button>
        )}
      </div>
    );
  }

  if (qType === 'short_answer') {
    const val = value.shortAnswerText ?? '';
    return (
      <div className="space-y-3">
        <input
          type="text"
          disabled={locked}
          value={val}
          onChange={(e) => onChange({ ...value, shortAnswerText: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onSubmitComplex && !locked && val.trim()) {
              e.preventDefault();
              onSubmitComplex();
            }
          }}
          placeholder="Nhập đáp án ngắn (VD: 12,5 hoặc đáp số chính xác)..."
          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-75 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        {revealMode && Array.isArray(question.short_answers) && question.short_answers.length > 0 && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            Đáp án đúng: {question.short_answers.join(' | ')}
          </div>
        )}
        {onSubmitComplex && !locked && !revealMode && (
          <button
            type="button"
            disabled={!val.trim()}
            onClick={onSubmitComplex}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> Gửi đáp án ngay
          </button>
        )}
      </div>
    );
  }

  if (qType === 'dropdown_match') {
    const prompts = question.match_prompts ?? [];
    const choices = question.match_choices ?? [];
    const map = value.matchAnswers ?? {};
    const allPicked =
      prompts.length > 0 && prompts.every((p) => String(map[p.key] || '').trim().length > 0);
    return (
      <div className="space-y-2.5">
        {prompts.map((p, idx) => {
          const expected = revealMode ? question.match_items?.[idx]?.answer : undefined;
          const picked = map[p.key] || '';
          const isMatch = revealMode && expected !== undefined && picked === expected;
          return (
            <div
              key={p.key}
              className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white/85 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700/80 dark:bg-slate-900/75"
            >
              <div className="min-w-0 flex-1 text-sm font-medium text-slate-800 dark:text-slate-100">
                <MathChemRenderer content={p.label} inline />
              </div>
              <div className="flex flex-col items-end gap-1 sm:w-64">
                <select
                  disabled={locked}
                  value={picked}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      matchAnswers: { ...map, [p.key]: e.target.value },
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 text-xs font-bold outline-none ${
                    revealMode
                      ? isMatch
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                        : 'border-rose-400 bg-rose-50 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
                      : 'border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white'
                  }`}
                >
                  <option value="">-- Chọn đáp án --</option>
                  {choices.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
                {revealMode && expected && !isMatch && (
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    Đúng: {expected}
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {onSubmitComplex && !locked && !revealMode && (
          <button
            type="button"
            disabled={!allPicked}
            onClick={onSubmitComplex}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> Chốt đáp án ghép nối
          </button>
        )}
      </div>
    );
  }

  if (qType === 'multi_select') {
    const picked = new Set(value.selectedIndices ?? []);
    const expectedSet = new Set(revealMode ? question.correct_indices ?? [] : []);
    return (
      <div className="space-y-2.5">
        <div className="grid gap-2.5 sm:grid-cols-2">
          {question.options.map((opt, idx) => {
            const isPicked = picked.has(idx);
            const isCorrectOpt = revealMode && expectedSet.has(idx);
            return (
              <button
                key={idx}
                type="button"
                disabled={locked}
                onClick={() => {
                  const next = new Set(picked);
                  if (next.has(idx)) next.delete(idx);
                  else next.add(idx);
                  onChange({ ...value, selectedIndices: Array.from(next).sort((a, b) => a - b) });
                }}
                className={`hnue-spring-btn flex items-start gap-2.5 rounded-2xl border p-3.5 text-left text-sm transition ${
                  revealMode
                    ? isCorrectOpt
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-100'
                      : isPicked
                        ? 'border-rose-400 bg-rose-50 text-rose-950 dark:bg-rose-950/50 dark:text-rose-100'
                        : 'border-slate-200 bg-white/70 opacity-65 dark:border-slate-800 dark:bg-slate-900/60'
                    : isPicked
                      ? 'border-indigo-500 bg-indigo-50 font-semibold text-indigo-950 ring-2 ring-indigo-300 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-100'
                      : 'border-slate-200/90 bg-white/85 text-slate-800 hover:border-indigo-300 dark:border-slate-700/80 dark:bg-slate-900/75 dark:text-slate-100'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold ${
                    isPicked
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 bg-white text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {isPicked ? '✓' : String.fromCharCode(65 + idx)}
                </span>
                <div className="min-w-0 flex-1">
                  <MathChemRenderer content={opt} inline />
                </div>
              </button>
            );
          })}
        </div>
        {onSubmitComplex && !locked && !revealMode && (
          <button
            type="button"
            disabled={picked.size === 0}
            onClick={onSubmitComplex}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> Chốt {picked.size} đáp án đã chọn
          </button>
        )}
      </div>
    );
  }

  // Default: MCQ (with Kahoot colorful tiles in Kahoot mode!)
  const selectedIdx = typeof value.selectedIndex === 'number' ? value.selectedIndex : null;
  const correctIdx = revealMode ? Number(question.correct_index ?? 0) : null;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {question.options.map((opt, idx) => {
        const theme = KAHOOT_OPTION_THEMES[idx % KAHOOT_OPTION_THEMES.length];
        const isPicked = selectedIdx === idx;
        const isCorrect = revealMode && correctIdx === idx;
        const isEliminated =
          !revealMode && Array.isArray(eliminatedIndices) && eliminatedIndices.includes(idx);
        const votes = Array.isArray(roundDistribution) ? Number(roundDistribution[idx] ?? 0) : 0;
        const votePct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;

        let cardCls = kahootCards
          ? theme.idle
          : 'border-slate-200/90 bg-white/85 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-700/80 dark:bg-slate-900/75 dark:text-slate-100';
        if (isEliminated) {
          cardCls =
            'border-slate-200/50 bg-slate-100/60 text-slate-400 opacity-35 line-through cursor-not-allowed dark:border-slate-800/60 dark:bg-slate-900/40 dark:text-slate-500';
        } else if (revealMode) {
          if (isCorrect) {
            cardCls =
              'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-400 shadow-md dark:border-emerald-400 dark:bg-emerald-950/70 dark:text-emerald-100';
          } else if (isPicked) {
            cardCls =
              'border-rose-500 bg-rose-50 text-rose-950 ring-2 ring-rose-300 dark:border-rose-500 dark:bg-rose-950/60 dark:text-rose-100';
          } else {
            cardCls =
              'border-slate-200/70 bg-white/55 text-slate-500 opacity-65 dark:border-slate-800 dark:bg-slate-900/45 dark:text-slate-400';
          }
        } else if (isPicked) {
          cardCls = kahootCards
            ? theme.picked
            : 'border-indigo-500 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-300 shadow-xs dark:border-indigo-400 dark:bg-indigo-950/70 dark:text-indigo-100';
        }

        return (
          <button
            key={idx}
            type="button"
            disabled={locked || isEliminated}
            onClick={() => {
              playPop();
              onChange({ ...value, selectedIndex: idx });
              if (onQuickSubmitMcq) {
                onQuickSubmitMcq(idx);
              }
            }}
            className={`hnue-spring-btn relative flex flex-col justify-between gap-2 overflow-hidden rounded-2xl border p-4 text-left transition ${cardCls}`}
          >
            <div className="flex items-start gap-3">
              <span
                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-black shadow-2xs ${
                  kahootCards
                    ? isPicked && !revealMode
                      ? 'bg-white/25 text-current'
                      : theme.badge
                    : isPicked && !revealMode
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {kahootCards ? theme.symbol : String.fromCharCode(65 + idx)}
              </span>
              <div className="min-w-0 flex-1 text-sm leading-relaxed font-semibold">
                <MathChemRenderer content={opt} inline />
              </div>
              {revealMode && isCorrect && (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              )}
              {revealMode && isPicked && !isCorrect && (
                <XCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
              )}
            </div>
            {revealMode && roundDistribution && (
              <div className="mt-1 space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold opacity-80">
                  <span>{votes} lượt chọn</span>
                  <span>{votePct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${isCorrect ? 'bg-emerald-500' : theme.bar}`}
                    style={{ width: `${votePct}%` }}
                  />
                </div>
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
};

const ArenaSettingsControls: React.FC<{
  mode: ArenaMode;
  visibility?: ArenaVisibility;
  timePerQuestionSec: number;
  raceMinutes: number;
  questionLimit: number;
  totalQuestions: number;
  guestAllowed: boolean;
  allowLateJoin: boolean;
  enablePowerUps?: boolean;
  showModeSwitch?: boolean;
  showVisibilitySwitch?: boolean;
  onChange: (patch: {
    mode?: ArenaMode;
    visibility?: ArenaVisibility;
    timePerQuestionSec?: number;
    raceMinutes?: number;
    questionLimit?: number;
    guestAllowed?: boolean;
    allowLateJoin?: boolean;
    enablePowerUps?: boolean;
  }) => void;
}> = ({
  mode,
  visibility = 'private',
  timePerQuestionSec,
  raceMinutes,
  questionLimit,
  totalQuestions,
  guestAllowed,
  allowLateJoin,
  enablePowerUps = true,
  showModeSwitch = false,
  showVisibilitySwitch = false,
  onChange,
}) => {
  const maxQ = Math.max(3, totalQuestions || 500);
  const [secDraft, setSecDraft] = useState(String(timePerQuestionSec));
  const [minDraft, setMinDraft] = useState(String(raceMinutes));
  const [qDraft, setQDraft] = useState(questionLimit >= 3 ? String(questionLimit) : '');

  useEffect(() => {
    setSecDraft(String(timePerQuestionSec));
  }, [timePerQuestionSec]);

  useEffect(() => {
    setMinDraft(String(raceMinutes));
  }, [raceMinutes]);

  useEffect(() => {
    setQDraft(questionLimit >= 3 ? String(questionLimit) : '');
  }, [questionLimit]);

  const commitSeconds = (raw: string) => {
    const num = Math.trunc(Number(raw));
    if (!Number.isFinite(num) || raw.trim() === '') {
      setSecDraft(String(timePerQuestionSec));
      return;
    }
    const clamped = Math.min(180, Math.max(5, num));
    setSecDraft(String(clamped));
    if (clamped !== timePerQuestionSec) onChange({ timePerQuestionSec: clamped });
  };

  const commitMinutes = (raw: string) => {
    const num = Math.trunc(Number(raw));
    if (!Number.isFinite(num) || raw.trim() === '') {
      setMinDraft(String(raceMinutes));
      return;
    }
    const clamped = Math.min(180, Math.max(1, num));
    setMinDraft(String(clamped));
    if (clamped !== raceMinutes) onChange({ raceMinutes: clamped });
  };

  const commitQuestionLimit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || Number(trimmed) <= 0) {
      setQDraft('');
      if (questionLimit !== 0) onChange({ questionLimit: 0 });
      return;
    }
    const num = Math.trunc(Number(trimmed));
    if (!Number.isFinite(num)) {
      setQDraft(questionLimit >= 3 ? String(questionLimit) : '');
      return;
    }
    const clamped = Math.min(maxQ, Math.max(3, num));
    const finalLimit = clamped >= maxQ && totalQuestions > 0 ? 0 : clamped;
    setQDraft(finalLimit >= 3 ? String(finalLimit) : '');
    if (finalLimit !== questionLimit) onChange({ questionLimit: finalLimit });
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
      {showModeSwitch && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-slate-700 dark:text-slate-200">Chế độ:</span>
          <LiquidSegmentedTabs
            value={mode}
            onChange={(m) => onChange({ mode: m })}
            variant="compact"
            wrap
            ariaLabel="Chế độ Đấu Trường Live"
            items={[
              {
                id: 'kahoot',
                label: '⚡ Đấu từng câu',
              },
              {
                id: 'race',
                label: '🏃 Đua cả đề',
                capsuleClassName: 'bg-gradient-to-b from-amber-500 to-orange-500',
              },
            ]}
          />
        </div>
      )}

      {mode === 'kahoot' ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-slate-700 dark:text-slate-200">Thời gian/câu:</span>
          {[15, 20, 30, 45].map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => onChange({ timePerQuestionSec: sec })}
              className={`rounded-lg px-2.5 py-1 font-bold transition ${
                timePerQuestionSec === sec
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {sec}s
            </button>
          ))}
          <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 dark:border-slate-700 dark:bg-slate-900">
            <input
              type="number"
              min={5}
              max={180}
              value={secDraft}
              onChange={(e) => setSecDraft(e.target.value)}
              onBlur={(e) => commitSeconds(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitSeconds((e.target as HTMLInputElement).value);
                }
              }}
              title="Nhập tự do từ 5 đến 180 giây"
              className="w-12 bg-transparent text-center font-bold text-slate-900 outline-none dark:text-white"
            />
            <span className="text-[11px] font-semibold text-slate-400">giây</span>
          </label>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-slate-700 dark:text-slate-200">Tổng thời gian đua:</span>
          {[10, 15, 30, 45, 60].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChange({ raceMinutes: m })}
              className={`rounded-lg px-2.5 py-1 font-bold transition ${
                raceMinutes === m
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {m}p
            </button>
          ))}
          <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 dark:border-slate-700 dark:bg-slate-900">
            <input
              type="number"
              min={1}
              max={180}
              value={minDraft}
              onChange={(e) => setMinDraft(e.target.value)}
              onBlur={(e) => commitMinutes(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitMinutes((e.target as HTMLInputElement).value);
                }
              }}
              title="Nhập tự do từ 1 đến 180 phút"
              className="w-12 bg-transparent text-center font-bold text-slate-900 outline-none dark:text-white"
            />
            <span className="text-[11px] font-semibold text-slate-400">phút</span>
          </label>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-bold text-slate-700 dark:text-slate-200">Số câu tham gia:</span>
        {[
          { label: 'Tất cả', val: 0 },
          { label: '10', val: 10 },
          { label: '20', val: 20 },
          { label: '30', val: 30 },
        ]
          .filter((opt) => opt.val === 0 || !totalQuestions || opt.val < totalQuestions)
          .map((opt) => (
            <button
              key={opt.val}
              type="button"
              onClick={() => onChange({ questionLimit: opt.val })}
              className={`rounded-lg px-2.5 py-1 font-bold transition ${
                questionLimit === opt.val
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 dark:border-slate-700 dark:bg-slate-900">
          <input
            type="number"
            min={0}
            max={maxQ}
            placeholder="Tự nhập"
            value={qDraft}
            onChange={(e) => setQDraft(e.target.value)}
            onBlur={(e) => commitQuestionLimit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitQuestionLimit((e.target as HTMLInputElement).value);
              }
            }}
            title={`Nhập số câu (3–${maxQ}, hoặc 0 = tất cả)`}
            className="w-16 bg-transparent text-center font-bold text-slate-900 placeholder:text-[11px] placeholder:font-normal placeholder:text-slate-400 outline-none dark:text-white"
          />
          <span className="text-[11px] font-semibold text-slate-400">
            /{totalQuestions || '?'} câu
          </span>
        </label>
      </div>

      {showVisibilitySwitch && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-slate-700 dark:text-slate-200">Hiển thị phòng:</span>
            <LiquidSegmentedTabs
              value={visibility}
              onChange={(v) => onChange({ visibility: v })}
              variant="compact"
              wrap
              ariaLabel="Chế độ hiển thị phòng"
              items={[
                {
                  id: 'private',
                  label: '🔒 Riêng tư',
                  title: 'Chỉ vào bằng mã phòng hoặc link mời',
                },
                {
                  id: 'public',
                  label: '🌍 Công khai',
                  title: 'Hiện trên danh sách phòng đang Live',
                  capsuleClassName: 'bg-gradient-to-b from-emerald-500 to-teal-600',
                },
              ]}
            />
          </div>
          <p className="break-words text-[11px] text-slate-500 dark:text-slate-400">
            Công khai: hiện trên danh sách Live • Riêng tư: chỉ vào bằng mã/link.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-2 pt-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
        <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={guestAllowed}
            onChange={(e) => onChange({ guestAllowed: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          Cho phép khách nhập tên tham gia
        </label>

        <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={allowLateJoin}
            onChange={(e) => onChange({ allowLateJoin: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          Cho phép vào muộn sau khi trận bắt đầu
        </label>

        <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={enablePowerUps}
            onChange={(e) => onChange({ enablePowerUps: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          🃏 Bật Túi Bí Ẩn &amp; Thẻ Kỹ Năng (tăng điểm, đóng băng, khiên phản đòn)
        </label>
      </div>
    </div>
  );
};

export const ArenaPage: React.FC = () => {
  const { code } = useParams<{ code?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { studyTrack, isThpt, brand } = useStudyTrack(profile?.school);

  const roomCodeParam = code ? code.trim().toUpperCase() : '';
  usePageMeta(
    roomCodeParam ? `Đấu Trường #${roomCodeParam} — ${brand.name}` : `Đấu Trường Live — ${brand.name}`,
    `Phòng thi đấu trắc nghiệm trực tiếp kiểu Kahoot & Đua tốc độ trên ${brand.name}.`,
  );

  // Hub state (when /arena without :code)
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinError, setJoinError] = useState('');
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [quizSearch, setQuizSearch] = useState('');
  const [selectedQuizId, setSelectedQuizId] = useState<string>(() => searchParams.get('createQuizId') || '');
  const [createMode, setCreateMode] = useState<ArenaMode>('kahoot');
  const [createVisibility, setCreateVisibility] = useState<ArenaVisibility>('public');
  const [timePerQuestionSec, setTimePerQuestionSec] = useState<number>(20);
  const [raceMinutes, setRaceMinutes] = useState<number>(15);
  const [maxQuestions, setMaxQuestions] = useState<number>(0);
  const [guestAllowed, setGuestAllowed] = useState<boolean>(true);
  const [allowLateJoin, setAllowLateJoin] = useState<boolean>(true);
  const [enablePowerUps, setEnablePowerUps] = useState<boolean>(true);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [createError, setCreateError] = useState('');
  const [publicRooms, setPublicRooms] = useState<ArenaPublicRoomItem[]>([]);
  const [loadingPublicRooms, setLoadingPublicRooms] = useState(false);
  const [hubNowTick, setHubNowTick] = useState(() => Date.now());
  const [pendingPublicLateRoom, setPendingPublicLateRoom] = useState<ArenaPublicRoomItem | null>(null);

  // Active Room state (when /arena/:code)
  const [roomLoading, setRoomLoading] = useState<boolean>(() => Boolean(roomCodeParam));
  const [roomNotFound, setRoomNotFound] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsError, setWsError] = useState('');
  const [roomState, setRoomState] = useState<ArenaRoomState | null>(null);
  const [myPid, setMyPid] = useState<string>('');
  const [isHost, setIsHost] = useState<boolean>(false);
  const [lateJoinConfirmed, setLateJoinConfirmed] = useState<boolean>(() =>
    searchParams.get('lateOk') === '1',
  );
  const [guestNameInput, setGuestNameInput] = useState<string>(() => {
    try {
      return sessionStorage.getItem(GUEST_NICKNAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [joinedNickname, setJoinedNickname] = useState<string>(() => {
    try {
      return sessionStorage.getItem(GUEST_NICKNAME_KEY) || '';
    } catch {
      return '';
    }
  });

  // Gameplay local state
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [answersByIdx, setAnswersByIdx] = useState<Record<number, ArenaQuestionInputState>>({});
  const [raceCursor, setRaceCursor] = useState(0);
  const [showReviewInFinished, setShowReviewInFinished] = useState(false);
  const [lobbySettingsOpen, setLobbySettingsOpen] = useState(false);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  // Power-Ups & Mystery Boxes local state
  const [myPowerUps, setMyPowerUps] = useState<ArenaPrivatePowerUpState>({
    mysteryBoxes: 0,
    powerUps: [],
    doubleNextActive: false,
    streakSaverActive: false,
    shieldUntilMs: 0,
    bonusScore: 0,
  });
  const [mysteryModalOpen, setMysteryModalOpen] = useState(false);
  const [mysteryPickedBox, setMysteryPickedBox] = useState<number | null>(null);
  const [mysteryRevealedCard, setMysteryRevealedCard] = useState<ArenaPowerUpCard | null>(null);
  const [targetPickerCard, setTargetPickerCard] = useState<ArenaPowerUpCard | null>(null);
  const [eliminatedByQIdx, setEliminatedByQIdx] = useState<Record<number, number[]>>({});
  const [freezeEffect, setFreezeEffect] = useState<ArenaAttackEffect | null>(null);
  const [freezeTapCount, setFreezeTapCount] = useState(0);
  const [inkEffect, setInkEffect] = useState<ArenaAttackEffect | null>(null);
  const [inkTapCount, setInkTapCount] = useState(0);
  const [battleFeed, setBattleFeed] = useState<Array<{ id: string; text: string; reflected?: boolean }>>([]);
  const [powerNotice, setPowerNotice] = useState<string>('');
  const powerNoticeTimerRef = useRef<number | null>(null);

  // Invite friends via Chat modal inside Lobby
  const [inviteOpen, setInviteOpen] = useState(false);
  const [friendsList, setFriendsList] = useState<CfFollowMember[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [invitedUserIds, setInvitedUserIds] = useState<Set<string>>(() => new Set());
  const [invitingUid, setInvitingUid] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const loadPublicRooms = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingPublicRooms(true);
    try {
      const res = await cfArena.listPublicRooms(studyTrack);
      const rawRooms = Array.isArray(res.rooms) ? res.rooms : [];
      const filteredRooms = rawRooms.filter((room) => {
        if (room.studyTrack === 'thpt' || room.studyTrack === 'university') {
          return room.studyTrack === studyTrack;
        }
        const roomIsThpt = isCourseThpt({ code: room.courseCode });
        return studyTrack === 'thpt' ? roomIsThpt : !roomIsThpt;
      });
      setPublicRooms(filteredRooms);
      if (res.serverNowMs) {
        setServerOffsetMs(res.serverNowMs - Date.now());
      }
      setHubNowTick(Date.now());
    } finally {
      if (showSpinner) setLoadingPublicRooms(false);
    }
  }, [studyTrack]);

  // Load quizzes & public Live rooms when on Arena Hub
  useEffect(() => {
    if (roomCodeParam) return;
    let active = true;
    setLoadingQuizzes(true);
    void fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json')
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        const valid = rows
          .filter(
            (q) => q.visibility === 'public' && !q.is_archived && Number(q.question_count ?? 0) >= 3,
          )
          .sort((a, b) => (b.attempt_count ?? 0) - (a.attempt_count ?? 0));
        setQuizzes(valid);
      })
      .finally(() => {
        if (active) setLoadingQuizzes(false);
      });

    void loadPublicRooms(true);
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadPublicRooms(false);
      }
    }, 15_000);
    const tick = window.setInterval(() => setHubNowTick(Date.now()), 1000);

    return () => {
      active = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [roomCodeParam, loadPublicRooms]);

  const trackQuizzes = useMemo(
    () => quizzes.filter((q) => matchesStudyTrackCourse(q.course, studyTrack)),
    [quizzes, studyTrack],
  );

  useEffect(() => {
    if (loadingQuizzes && quizzes.length === 0) return;
    setSelectedQuizId((prev) => {
      if (prev && trackQuizzes.some((q) => q.id === prev)) return prev;
      return trackQuizzes[0]?.id || '';
    });
  }, [trackQuizzes, loadingQuizzes, quizzes.length]);

  const filteredHubQuizzes = useMemo(() => {
    const norm = normalizeVietnamese(quizSearch);
    if (!norm) return trackQuizzes.slice(0, 24);
    return trackQuizzes
      .filter((q) =>
        normalizeVietnamese(
          `${q.title} ${q.share_code || ''} ${q.course?.name || ''} ${q.course?.code || ''}`,
        ).includes(norm),
      )
      .slice(0, 24);
  }, [quizSearch, trackQuizzes]);

  const selectedQuizObj = useMemo(
    () => trackQuizzes.find((q) => q.id === selectedQuizId) ?? null,
    [trackQuizzes, selectedQuizId],
  );

  const myCandidatePid = useMemo(
    () => (user?.id ? user.id : `guest:${getOrCreateArenaGuestId()}`),
    [user?.id],
  );

  useEffect(() => {
    setLateJoinConfirmed(searchParams.get('lateOk') === '1');
  }, [roomCodeParam, searchParams]);

  const amIAlreadyInRoom = useMemo(
    () => Boolean(roomState && myCandidatePid && roomState.players.some((p) => p.id === myCandidatePid)),
    [roomState, myCandidatePid],
  );

  const needsLateJoinBlock = Boolean(
    roomCodeParam &&
      !roomLoading &&
      roomState &&
      !wsConnected &&
      !myPid &&
      roomState.status !== 'lobby' &&
      roomState.status !== 'finished' &&
      !amIAlreadyInRoom &&
      roomState.allowLateJoin === false,
  );

  const needsLateJoinConfirm = Boolean(
    roomCodeParam &&
      !roomLoading &&
      roomState &&
      !wsConnected &&
      !myPid &&
      roomState.status !== 'lobby' &&
      roomState.status !== 'finished' &&
      !amIAlreadyInRoom &&
      roomState.allowLateJoin !== false &&
      !lateJoinConfirmed,
  );

  // Pre-fetch room HTTP state when entering /arena/:code
  useEffect(() => {
    if (!roomCodeParam) {
      setRoomState(null);
      setRoomNotFound(false);
      setRoomLoading(false);
      return;
    }
    let active = true;
    setRoomLoading(true);
    setRoomNotFound(false);
    setWsError('');
    void cfArena
      .getRoomState(roomCodeParam)
      .then((state) => {
        if (!active) return;
        if (!state) {
          setRoomNotFound(true);
          return;
        }
        setRoomState(state);
        if (state.serverNowMs) {
          setServerOffsetMs(state.serverNowMs - Date.now());
        }
      })
      .finally(() => {
        if (active) setRoomLoading(false);
      });
    return () => {
      active = false;
    };
  }, [roomCodeParam]);

  // WebSocket connection for active room
  useEffect(() => {
    if (!roomCodeParam || roomNotFound || roomLoading || !roomState) return;
    if (roomState.status === 'finished' && !amIAlreadyInRoom) return;
    if (needsLateJoinBlock || needsLateJoinConfirm) return;
    const effectiveGuestName = !user?.id ? joinedNickname.trim() : '';
    if (!user?.id && effectiveGuestName.length < 2) return;

    let active = true;
    let attempts = 0;

    const cleanupTimers = () => {
      if (heartbeatRef.current !== null) {
        window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const connect = async () => {
      if (!active) return;
      cleanupTimers();

      let token: string | null = null;
      if (user?.id) {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          token = session?.access_token ?? null;
        } catch {
          token = null;
        }
      }

      const wsUrl = cfArena.buildWsUrl(roomCodeParam, {
        token,
        name: user?.id ? profile?.full_name || undefined : effectiveGuestName,
        guestId: user?.id ? undefined : getOrCreateArenaGuestId(),
      });

      const sock = new WebSocket(wsUrl);
      wsRef.current = sock;

      sock.onopen = () => {
        if (!active || wsRef.current !== sock) return;
        attempts = 0;
        setWsConnected(true);
        setWsError('');
        heartbeatRef.current = window.setInterval(() => {
          if (sock.readyState === WebSocket.OPEN) {
            try {
              sock.send('ping');
            } catch {
              // ignore
            }
          }
        }, 28_000);
      };

      sock.onmessage = (ev) => {
        if (!active || typeof ev.data !== 'string' || ev.data === 'pong') return;
        let msg: Record<string, unknown> | null = null;
        try {
          msg = JSON.parse(ev.data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'arena_welcome') {
          const st = msg.state as ArenaRoomState;
          setMyPid(String(msg.pid || ''));
          setIsHost(Boolean(msg.isHost));
          setRoomState(st);
          if (st?.serverNowMs) {
            setServerOffsetMs(st.serverNowMs - Date.now());
          }
          if (msg.myPowerUps && typeof msg.myPowerUps === 'object') {
            const mp = msg.myPowerUps as ArenaPrivatePowerUpState;
            setMyPowerUps({
              mysteryBoxes: Number(mp.mysteryBoxes || 0),
              powerUps: Array.isArray(mp.powerUps) ? mp.powerUps : [],
              doubleNextActive: Boolean(mp.doubleNextActive),
              streakSaverActive: Boolean(mp.streakSaverActive),
              shieldUntilMs: Number(mp.shieldUntilMs || 0),
              bonusScore: Number(mp.bonusScore || 0),
            });
          }
          const myAns = msg.myAnswers as Record<string, { response?: ArenaQuestionInputState }> | undefined;
          if (myAns && typeof myAns === 'object') {
            const restored: Record<number, ArenaQuestionInputState> = {};
            for (const [k, v] of Object.entries(myAns)) {
              const qIdx = Number(k);
              if (Number.isInteger(qIdx) && v?.response) {
                restored[qIdx] = v.response;
              }
            }
            setAnswersByIdx(restored);
          }
          return;
        }

        if (msg.type === 'arena_state') {
          const st = msg.state as ArenaRoomState;
          setRoomState((prev) => ({
            ...st,
            raceQuestions: st.raceQuestions ?? prev?.raceQuestions ?? null,
          }));
          if (st?.serverNowMs) {
            setServerOffsetMs(st.serverNowMs - Date.now());
          }
          if (st?.status === 'lobby' || st?.status === 'finished') {
            setFreezeEffect(null);
            setInkEffect(null);
            setMysteryModalOpen(false);
            setTargetPickerCard(null);
          }
          return;
        }

        if (msg.type === 'arena_my_powerups') {
          setMyPowerUps({
            mysteryBoxes: Number(msg.mysteryBoxes || 0),
            powerUps: Array.isArray(msg.powerUps) ? (msg.powerUps as ArenaPowerUpCard[]) : [],
            doubleNextActive: Boolean(msg.doubleNextActive),
            streakSaverActive: Boolean(msg.streakSaverActive),
            shieldUntilMs: Number(msg.shieldUntilMs || 0),
            bonusScore: Number(msg.bonusScore || 0),
          });
          return;
        }

        if (msg.type === 'arena_box_earned') {
          playCelebration();
          if (powerNoticeTimerRef.current) window.clearTimeout(powerNoticeTimerRef.current);
          setPowerNotice('🎁 Bạn vừa nhận được 1 Túi Bí Ẩn mới! Nhấn để mở thẻ kỹ năng!');
          powerNoticeTimerRef.current = window.setTimeout(() => setPowerNotice(''), 3800);
          return;
        }

        if (msg.type === 'arena_mystery_result') {
          playPop();
          setMysteryRevealedCard((msg.card as ArenaPowerUpCard) || null);
          return;
        }

        if (msg.type === 'arena_powerup_hint') {
          if (Array.isArray(msg.eliminateIndices) && Number.isInteger(Number(msg.qIdx))) {
            playPop();
            const qIdxHint = Number(msg.qIdx);
            const indices = (msg.eliminateIndices as unknown[]).map((x) => Number(x));
            setEliminatedByQIdx((prev) => ({ ...prev, [qIdxHint]: indices }));
          } else if (msg.shieldActivated) {
            playCelebration();
            if (powerNoticeTimerRef.current) window.clearTimeout(powerNoticeTimerRef.current);
            setPowerNotice('🛡️ Khiên Phản Đòn đã bật bí mật 25s — chờ địch tự sập bẫy!');
            powerNoticeTimerRef.current = window.setTimeout(() => setPowerNotice(''), 3800);
          }
          return;
        }

        if (msg.type === 'arena_attack_effect') {
          playWrong();
          const eff = msg as unknown as ArenaAttackEffect;
          if (eff.skillType === 'freeze') {
            setFreezeEffect(eff);
            setFreezeTapCount(0);
          } else if (eff.skillType === 'ink_blur') {
            setInkEffect(eff);
            setInkTapCount(0);
          }
          return;
        }

        if (msg.type === 'arena_powerup_event') {
          const ev = msg as unknown as ArenaPowerUpEvent;
          if (ev.reflected && ev.targetId === myPid) {
            playCelebration();
          }
          const fid = ev.id || `${Date.now()}-${Math.random()}`;
          const text = formatPowerUpFeedText(ev);
          setBattleFeed((prev) => [...prev.slice(-1), { id: fid, text, reflected: ev.reflected }]);
          window.setTimeout(() => {
            setBattleFeed((prev) => prev.filter((item) => item.id !== fid));
          }, 4500);
          return;
        }

        if (msg.type === 'arena_error') {
          const message = String(msg.message || '');
          if (message) {
            if (powerNoticeTimerRef.current) window.clearTimeout(powerNoticeTimerRef.current);
            setPowerNotice(`⚠️ ${message}`);
            powerNoticeTimerRef.current = window.setTimeout(() => setPowerNotice(''), 3600);
          }
          return;
        }

        if (msg.type === 'arena_players') {
          const nextPlayers = msg.players as ArenaPlayer[];
          const nextStatus = msg.status as ArenaRoomState['status'];
          const srvNow = Number(msg.serverNowMs || 0);
          if (srvNow) setServerOffsetMs(srvNow - Date.now());
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  status: nextStatus || prev.status,
                  players: Array.isArray(nextPlayers) ? nextPlayers : prev.players,
                }
              : prev,
          );
          return;
        }

        if (msg.type === 'arena_round_ack') {
          const locked = Array.isArray(msg.lockedPlayerIds)
            ? (msg.lockedPlayerIds as string[])
            : [];
          setRoomState((prev) => (prev ? { ...prev, lockedPlayerIds: locked } : prev));
          return;
        }

        if (msg.type === 'arena_ready_ack') {
          const readyIds = Array.isArray(msg.readyPlayerIds)
            ? (msg.readyPlayerIds as string[])
            : [];
          setRoomState((prev) => (prev ? { ...prev, readyPlayerIds: readyIds } : prev));
          return;
        }

        if (msg.type === 'arena_personal_submitted') {
          const finAt = Number(msg.finishedAtMs || Date.now());
          const sc = Number(msg.score || 0);
          const cc = Number(msg.correctCount || 0);
          setRoomState((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              players: prev.players.map((p) =>
                p.id === myPid
                  ? { ...p, finishedAtMs: finAt, score: sc, correctCount: cc }
                  : p,
              ),
            };
          });
        }
      };

      sock.onerror = () => {
        if (!active || wsRef.current !== sock) return;
        setWsConnected(false);
      };

      sock.onclose = (ev) => {
        if (!active || wsRef.current !== sock) return;
        cleanupTimers();
        setWsConnected(false);
        if (ev.code === 1000 && ev.reason === 'Arena room expired') {
          setRoomNotFound(true);
          return;
        }
        if (roomState?.status !== 'lobby' && !roomState?.allowLateJoin && !amIAlreadyInRoom) {
          setWsError('Phòng đã bắt đầu và chủ phòng không cho phép vào muộn.');
          return;
        }
        const delay = Math.min(12_000, 1000 * Math.pow(2, attempts));
        attempts = Math.min(attempts + 1, 4);
        reconnectTimerRef.current = window.setTimeout(() => {
          void connect();
        }, delay);
      };
    };

    void connect();

    return () => {
      active = false;
      cleanupTimers();
      const sock = wsRef.current;
      wsRef.current = null;
      if (sock) {
        try {
          sock.close(1000, 'Left arena');
        } catch {
          // ignore
        }
      }
    };
  }, [
    roomCodeParam,
    roomNotFound,
    roomLoading,
    Boolean(roomState),
    roomState?.status,
    needsLateJoinBlock,
    needsLateJoinConfirm,
    amIAlreadyInRoom,
    user?.id,
    profile?.full_name,
    joinedNickname,
    myPid,
  ]);

  // Smooth countdown ticker during active question / reveal / racing
  useEffect(() => {
    if (!roomState) return;
    if (
      roomState.status !== 'question' &&
      roomState.status !== 'reveal' &&
      roomState.status !== 'racing'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 150);
    return () => window.clearInterval(timer);
  }, [roomState?.status]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const sock = wsRef.current;
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    try {
      sock.send(JSON.stringify(payload));
    } catch {
      // ignore send errors
    }
  }, []);

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinCodeInput.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (clean.length !== 6) {
      setJoinError('Mã phòng Đấu Trường gồm đúng 6 ký tự.');
      return;
    }
    setJoinError('');
    navigate(`/arena/${clean}`);
  };

  const handleCreateRoom = async () => {
    if (!user?.id) {
      navigate(`/login?redirect=${encodeURIComponent('/arena')}`);
      return;
    }
    if (!selectedQuizId || creatingRoom) return;
    setCreatingRoom(true);
    setCreateError('');
    try {
      const res = await cfArena.createRoom({
        quizId: selectedQuizId,
        mode: createMode,
        visibility: createVisibility,
        timePerQuestionSec,
        raceMinutes,
        guestAllowed,
        allowLateJoin,
        enablePowerUps,
        questionLimit: maxQuestions,
      });
      navigate(`/arena/${res.roomCode}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Không thể tạo phòng lúc này.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleSaveGuestName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = guestNameInput.replace(/\s+/g, ' ').trim().slice(0, 32);
    if (clean.length < 2) return;
    try {
      sessionStorage.setItem(GUEST_NICKNAME_KEY, clean);
    } catch {
      // ignore
    }
    setJoinedNickname(clean);
  };

  const handleCopy = (kind: 'code' | 'link', text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 1600);
    });
  };

  const handleOpenInviteFriends = async () => {
    setInviteOpen(true);
    if (!user?.id || friendsList.length > 0 || loadingFriends) return;
    setLoadingFriends(true);
    try {
      if (isCfPrimaryActive()) {
        const res = await cfFollows.getFull(user.id);
        const map = new Map<string, CfFollowMember>();
        for (const f of [...(res.following ?? []), ...(res.followers ?? [])]) {
          if (f.id !== user.id && !map.has(f.id)) map.set(f.id, f);
        }
        setFriendsList(Array.from(map.values()));
      }
    } catch {
      setFriendsList([]);
    } finally {
      setLoadingFriends(false);
    }
  };

  const handleSendArenaInvite = async (friendId: string) => {
    if (!roomState || invitingUid) return;
    setInvitingUid(friendId);
    try {
      await sendFriendPing({
        targetUserId: friendId,
        quizId: roomState.quizId,
        customText: `⚔️ Mời bạn vào Đấu Trường Live (${roomState.quizTitle})! Tham gia ngay: /arena/${roomState.roomCode}`,
      });
      setInvitedUserIds((prev) => new Set(prev).add(friendId));
    } finally {
      setInvitingUid(null);
    }
  };

  const mePlayer = useMemo(
    () => roomState?.players.find((p) => p.id === myPid) ?? null,
    [roomState?.players, myPid],
  );
  const myRank = useMemo(() => {
    if (!roomState || !myPid) return 0;
    const idx = roomState.players.findIndex((p) => p.id === myPid);
    return idx >= 0 ? idx + 1 : 0;
  }, [roomState, myPid]);

  // ---------------------------------------------------------------------------
  // VIEW 1: ARENA HUB (/arena)
  // ---------------------------------------------------------------------------
  if (!roomCodeParam) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 overflow-x-hidden px-4 py-6 sm:px-6 lg:py-8">
        <div className="hnue-glass-surface hnue-spotlight-card relative overflow-hidden rounded-3xl border border-indigo-200/80 bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 p-6 text-white shadow-lg sm:p-8">
          <div className="relative z-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0 space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-extrabold backdrop-blur-xs">
                <Swords className="h-3.5 w-3.5 text-amber-300" />
                Đấu Trường Live • Kahoot &amp; Race
              </span>
              <h1 className="font-editorial break-words text-2xl font-black tracking-tight sm:text-3xl">
                Phòng Thi Đấu Trực Tiếp Cùng Lớp
              </h1>
              <p className="max-w-2xl break-words text-xs leading-relaxed text-indigo-100 sm:text-sm">
                Tạo phòng đấu từng câu kiểu Kahoot (chấm điểm tốc độ 500–1000đ) hoặc Đua cả đề dài
                40–80 câu với bảng xếp hạng nhảy trực tiếp theo thời gian thực.
              </p>
            </div>
            <Link
              to="/courses"
              className="hnue-spring-btn inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-white/25 bg-white/15 px-4 py-2 text-xs font-bold text-white backdrop-blur-xs hover:bg-white/25"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Về kho đề
            </Link>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Join with 6-char room code */}
          <div className="hnue-glass-surface hnue-spotlight-card min-w-0 max-w-full rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-xs sm:p-6 lg:col-span-5 dark:border-white/10 dark:bg-slate-900/85">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Zap className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Tham gia bằng mã phòng
                </h2>
                <p className="break-words text-xs text-slate-500 dark:text-slate-400">
                  Nhập mã 6 ký tự từ chủ phòng hoặc link mời
                </p>
              </div>
            </div>

            <form onSubmit={handleJoinByCode} className="space-y-3">
              <input
                type="text"
                maxLength={6}
                value={joinCodeInput}
                onChange={(e) => {
                  setJoinError('');
                  setJoinCodeInput(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase());
                }}
                placeholder="VD: K9M4P2"
                className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-3 py-3.5 text-center font-mono text-xl font-black tracking-[0.18em] text-slate-900 uppercase outline-none focus:border-indigo-500 focus:bg-white sm:px-4 sm:text-2xl sm:tracking-[0.28em] dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-indigo-400 dark:focus:bg-slate-950"
              />
              {joinError && (
                <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{joinError}</p>
              )}
              <button
                type="submit"
                className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-emerald-700"
              >
                Vào phòng ngay <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
              <p className="font-bold text-slate-800 dark:text-slate-100">Mẹo thi đấu nhanh:</p>
              <ul className="mt-1.5 list-disc space-y-1 break-words pl-4">
                <li>
                  <strong>Đấu từng câu (Kahoot):</strong> Trả lời đúng càng nhanh điểm càng cao
                  (500–1000đ/câu), hiện giải thích LaTeX ngay sau mỗi câu.
                </li>
                <li>
                  <strong>Đua cả đề:</strong> Phù hợp đề dài 40–80 câu, tự do chuyển câu và xem
                  thanh tiến độ bạn bè nhảy realtime.
                </li>
              </ul>
            </div>
          </div>

          {/* Right: Create new Arena room */}
          <div className="hnue-glass-surface hnue-spotlight-card min-w-0 max-w-full rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-xs sm:p-6 lg:col-span-7 dark:border-white/10 dark:bg-slate-900/85">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  <Crown className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Mở phòng Đấu Trường mới
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Chọn bộ đề công khai bất kỳ (từ 3 câu trở lên)
                  </p>
                </div>
              </div>
              {!user && (
                <Link
                  to="/login?redirect=/arena"
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  Đăng nhập để làm chủ phòng
                </Link>
              )}
            </div>

            <div className="space-y-4">
              {/* Search & Select Quiz */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  1. Chọn bộ đề thi đấu
                </label>
                <div className="relative mb-2">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={quizSearch}
                    onChange={(e) => setQuizSearch(e.target.value)}
                    placeholder={
                      isThpt
                        ? 'Tìm tên đề, mã đề, môn học...'
                        : 'Tìm tên đề, mã đề, học phần...'
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                {loadingQuizzes ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> Đang tải kho đề...
                  </div>
                ) : (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-2xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/50">
                    {filteredHubQuizzes.map((q) => {
                      const active = q.id === selectedQuizId;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setSelectedQuizId(q.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                            active
                              ? 'border-indigo-500 bg-indigo-50 font-bold text-indigo-950 dark:border-indigo-400 dark:bg-indigo-950/70 dark:text-indigo-100'
                              : 'border-transparent bg-white/80 text-slate-700 hover:border-slate-200 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold">{q.title}</p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {q.course?.name || (isThpt ? 'Môn học chung' : 'Học phần chung')} • {q.question_count ?? 0} câu
                              {q.share_code ? ` • #${q.share_code}` : ''}
                            </p>
                          </div>
                          {active && <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />}
                        </button>
                      );
                    })}
                    {filteredHubQuizzes.length === 0 && (
                      <p className="py-4 text-center text-xs text-slate-400">
                        Không tìm thấy bộ đề phù hợp.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Mode Selection */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  2. Chế độ đấu
                </label>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setCreateMode('kahoot')}
                    className={`rounded-2xl border p-3 text-left transition ${
                      createMode === 'kahoot'
                        ? 'border-indigo-500 bg-indigo-50/90 ring-2 ring-indigo-300 dark:border-indigo-400 dark:bg-indigo-950/60 dark:ring-indigo-500/30'
                        : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-700 dark:text-indigo-300">
                      <Zap className="h-4 w-4" /> Đấu từng câu (Kahoot)
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Đếm ngược mỗi câu, cộng điểm theo tốc độ phản xạ.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateMode('race')}
                    className={`rounded-2xl border p-3 text-left transition ${
                      createMode === 'race'
                        ? 'border-amber-500 bg-amber-50/90 ring-2 ring-amber-300 dark:border-amber-400 dark:bg-amber-950/50 dark:ring-amber-500/30'
                        : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-300">
                      <Sparkles className="h-4 w-4" /> Đua cả đề (Quizizz)
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Hợp đề dài 40–80 câu, tự làm theo nhịp riêng &amp; đua tiến độ.
                    </p>
                  </button>
                </div>
              </div>

              {/* Visibility (Public vs Private) */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  3. Hiển thị phòng
                </label>
                <LiquidSegmentedTabs
                  value={createVisibility}
                  onChange={setCreateVisibility}
                  variant="compact"
                  wrap
                  ariaLabel="Hiển thị phòng"
                  items={[
                    {
                      id: 'public',
                      label: '🌍 Công khai',
                      title: 'Hiện trên danh sách phòng Đấu Trường đang Live',
                      capsuleClassName: 'bg-gradient-to-b from-emerald-500 to-teal-600',
                    },
                    {
                      id: 'private',
                      label: '🔒 Riêng tư',
                      title: 'Chỉ tham gia qua mã phòng 6 ký tự hoặc link mời',
                    },
                  ]}
                />
                <p className="mt-1.5 break-words text-[11px] text-slate-500 dark:text-slate-400">
                  Công khai: hiện ở danh sách Live • Riêng tư: chỉ vào qua mã/link mời.
                </p>
              </div>

              {/* Time & Question Count */}
              <ArenaSettingsControls
                mode={createMode}
                timePerQuestionSec={timePerQuestionSec}
                raceMinutes={raceMinutes}
                questionLimit={maxQuestions}
                totalQuestions={Number(selectedQuizObj?.question_count ?? 0)}
                guestAllowed={guestAllowed}
                allowLateJoin={allowLateJoin}
                enablePowerUps={enablePowerUps}
                onChange={(patch) => {
                  if (patch.mode !== undefined) setCreateMode(patch.mode);
                  if (patch.timePerQuestionSec !== undefined) {
                    setTimePerQuestionSec(patch.timePerQuestionSec);
                  }
                  if (patch.raceMinutes !== undefined) setRaceMinutes(patch.raceMinutes);
                  if (patch.questionLimit !== undefined) setMaxQuestions(patch.questionLimit);
                  if (patch.guestAllowed !== undefined) setGuestAllowed(patch.guestAllowed);
                  if (patch.allowLateJoin !== undefined) setAllowLateJoin(patch.allowLateJoin);
                  if (patch.enablePowerUps !== undefined) setEnablePowerUps(patch.enablePowerUps);
                }}
              />

              {createError && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {createError}
                </p>
              )}

              <button
                type="button"
                disabled={creatingRoom || !selectedQuizId}
                onClick={() => void handleCreateRoom()}
                className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-lg hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50"
              >
                {creatingRoom ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Đang tạo phòng Đấu Trường...
                  </>
                ) : (
                  <>
                    <Swords className="h-4 w-4" /> Mở phòng Đấu Trường Live{' '}
                    {selectedQuizObj ? `(${selectedQuizObj.question_count ?? 0} câu)` : ''}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Public Active Live Rooms Directory */}
        <section className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/90 p-5 sm:p-6 dark:border-white/10 dark:bg-slate-900/85">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Globe className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Phòng Đấu Trường đang Live ({publicRooms.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tự động làm mới mỗi 15 giây — bấm Tham gia để vào đấu ngay cùng cộng đồng
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadPublicRooms(true)}
              disabled={loadingPublicRooms}
              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingPublicRooms ? 'animate-spin' : ''}`} />
              Làm mới
            </button>
          </div>

          {loadingPublicRooms && publicRooms.length === 0 ? (
            <div className="flex items-center gap-2 py-8 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Đang tải các phòng Đấu Trường công khai...
            </div>
          ) : publicRooms.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
              Hiện chưa có phòng công khai nào đang mở. Hãy mở một phòng <strong>Công khai</strong> ở trên để mời mọi người cùng thi đấu!
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {publicRooms.map((room, idx) => {
                const isLobby = room.status === 'lobby';
                const blockedLate = !isLobby && !room.allowLateJoin;
                const liveNow = hubNowTick + serverOffsetMs;
                const raceRemLabel =
                  room.mode === 'race' && !isLobby && room.raceEndsAtMs > 0
                    ? formatMmSs(Math.max(0, room.raceEndsAtMs - liveNow))
                    : null;
                return (
                  <div
                    key={room.roomCode}
                    style={{ '--stagger-i': idx } as React.CSSProperties}
                    className="hnue-glass-card hnue-spotlight-card hnue-stagger-in min-w-0 max-w-full flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white/95 p-4 dark:border-white/10 dark:bg-slate-950/75"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-lg bg-indigo-600 px-2 py-0.5 font-mono text-[11px] font-black text-white">
                            #{room.roomCode}
                          </span>
                          <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            {room.mode === 'race' ? '🏃 Đua cả đề' : '⚡ Kahoot'}
                          </span>
                          {room.courseCode && (
                            <span className="rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                              {room.courseCode}
                            </span>
                          )}
                          {room.enablePowerUps !== false && (
                            <span className="rounded-lg bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                              🃏 Kỹ năng
                            </span>
                          )}
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            isLobby
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isLobby ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          {isLobby
                            ? 'Đang chờ ở sảnh'
                            : room.mode === 'kahoot'
                              ? `Đang đấu câu ${room.currentIndex + 1}/${room.questionCount}`
                              : raceRemLabel
                                ? `Đang đua • còn ${raceRemLabel}`
                                : 'Đang đua'}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <h3 className="line-clamp-2 break-words text-sm font-extrabold text-slate-900 dark:text-white">
                          {room.quizTitle}
                        </h3>
                        <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          Chủ phòng: <strong className="text-slate-700 dark:text-slate-200">{room.hostName}</strong> • {room.questionCount} câu
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                        <Users className="h-3.5 w-3.5 text-indigo-500" />
                        {room.playerCount} người
                      </span>

                      {blockedLate ? (
                        <span className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          Không nhận vào muộn
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (!isLobby && room.allowLateJoin) {
                              setPendingPublicLateRoom(room);
                            } else {
                              navigate(`/arena/${room.roomCode}`);
                            }
                          }}
                          className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-indigo-700"
                        >
                          Tham gia <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Confirm Late-Join Modal when clicking an active public room in Hub */}
        {pendingPublicLateRoom && (
          <div
            className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            onClick={() => setPendingPublicLateRoom(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="hnue-liquid-modal w-full max-w-md rounded-3xl border p-6"
            >
              <div className="mb-3 flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Xác nhận vào phòng đang đấu?
                  </h3>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    #{pendingPublicLateRoom.roomCode} • {pendingPublicLateRoom.quizTitle}
                  </p>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {pendingPublicLateRoom.mode === 'kahoot' ? (
                  <>
                    Trận đấu đã bắt đầu (hiện đang ở câu{' '}
                    <strong>
                      {pendingPublicLateRoom.currentIndex + 1}/{pendingPublicLateRoom.questionCount}
                    </strong>
                    ). Bạn sẽ bỏ lỡ các câu trước đó và không thể gỡ điểm những câu đã qua.
                  </>
                ) : (
                  <>
                    Trận Đua cả đề đã bắt đầu! Bạn vẫn làm đủ{' '}
                    <strong>{pendingPublicLateRoom.questionCount} câu</strong> nhưng chỉ còn{' '}
                    <strong>
                      {formatMmSs(
                        Math.max(
                          0,
                          pendingPublicLateRoom.raceEndsAtMs - (hubNowTick + serverOffsetMs),
                        ),
                      )}
                    </strong>{' '}
                    (giới hạn thời gian hơn các bạn vào từ đầu). Bạn có chắc chắn muốn vào đua?
                  </>
                )}
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingPublicLateRoom(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = pendingPublicLateRoom.roomCode;
                    setPendingPublicLateRoom(null);
                    navigate(`/arena/${target}?lateOk=1`);
                  }}
                  className="hnue-spring-btn hnue-cta-gloss rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
                >
                  Vẫn tham gia ngay
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // LOADING / 404 / GUEST GATE STATES FOR /arena/:code
  // ---------------------------------------------------------------------------
  if (roomLoading && !roomState) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
          Đang vào phòng Đấu Trường #{roomCodeParam}...
        </p>
      </div>
    );
  }

  if (roomNotFound || !roomState) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <Swords className="mx-auto mb-3 h-10 w-10 text-slate-400" />
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Phòng #{roomCodeParam} không tồn tại hoặc đã hết hạn
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Mỗi phòng Đấu Trường Live tự động dọn dẹp sau 2 giờ kể từ khi tạo hoặc kết thúc.
          </p>
          <Link
            to="/arena"
            className="hnue-spring-btn mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Về Sảnh Đấu Trường
          </Link>
        </div>
      </div>
    );
  }

  if (!user?.id && !roomState.guestAllowed) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <Lock className="mx-auto mb-3 h-10 w-10 text-amber-500" />
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Phòng #{roomCodeParam} yêu cầu đăng nhập
          </h1>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Chủ phòng đã tắt chế độ khách. Đăng nhập tài khoản HNUE Quiz để tham gia ngay!
          </p>
          <Link
            to={`/login?redirect=${encodeURIComponent(`/arena/${roomCodeParam}`)}`}
            className="hnue-spring-btn mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            Đăng nhập tham gia <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  if (needsLateJoinBlock) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="hnue-glass-surface rounded-3xl border border-rose-200/80 bg-white p-8 shadow-sm dark:border-rose-900/60 dark:bg-slate-900">
          <Lock className="mx-auto mb-3 h-10 w-10 text-rose-500" />
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Phòng #{roomCodeParam} đã đóng nhận thêm người
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Phòng đã bắt đầu và chủ phòng không cho phép vào muộn.
          </p>
          <Link
            to="/arena"
            className="hnue-spring-btn mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Về Sảnh Đấu Trường
          </Link>
        </div>
      </div>
    );
  }

  if (needsLateJoinConfirm) {
    const raceRemLabel =
      roomState.mode === 'race' && roomState.raceEndsAtMs > 0
        ? formatMmSs(Math.max(0, roomState.raceEndsAtMs - (Date.now() + serverOffsetMs)))
        : '--:--';
    return (
      <div className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
        <div className="hnue-liquid-modal w-full max-w-md rounded-3xl border p-6">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Cảnh báo vào trận muộn
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                Phòng #{roomState.roomCode} • {roomState.quizTitle}
              </p>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {roomState.mode === 'kahoot' ? (
              <>
                Trận đấu đã bắt đầu (hiện đang ở câu{' '}
                <strong>
                  {(roomState.currentIndex ?? 0) + 1}/{roomState.questionCount}
                </strong>
                ). Bạn sẽ bỏ lỡ các câu trước đó và không thể gỡ điểm những câu đã qua.
              </>
            ) : (
              <>
                Trận Đua cả đề đã bắt đầu! Bạn vẫn làm đủ{' '}
                <strong>{roomState.questionCount} câu</strong> nhưng chỉ còn{' '}
                <strong>{raceRemLabel}</strong> (giới hạn thời gian hơn các bạn vào từ đầu). Bạn có
                chắc chắn muốn vào đua?
              </>
            )}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => navigate('/arena')}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Hủy / Về sảnh
            </button>
            <button
              type="button"
              onClick={() => setLateJoinConfirmed(true)}
              className="hnue-spring-btn hnue-cta-gloss rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
            >
              Vẫn tham gia ngay
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user?.id && joinedNickname.trim().length < 2) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-6 shadow-md sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 text-center">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-3 py-1 font-mono text-xs font-extrabold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              Phòng #{roomState.roomCode}
            </span>
            <h1 className="mt-2 text-lg font-extrabold text-slate-900 dark:text-white">
              {roomState.quizTitle}
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Chủ phòng: {roomState.hostName} • {roomState.players.length} người đang chờ
            </p>
          </div>
          <form onSubmit={handleSaveGuestName} className="space-y-3">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Nhập tên hiển thị của bạn để vào đấu:
            </label>
            <input
              type="text"
              maxLength={32}
              autoFocus
              value={guestNameInput}
              onChange={(e) => setGuestNameInput(e.target.value)}
              placeholder="VD: Minh Anh K73..."
              className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={guestNameInput.trim().length < 2}
              className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Vào Đấu Trường ngay <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  const syncedNow = nowTick + serverOffsetMs;
  const powerUpsEnabled = roomState.enablePowerUps !== false;
  const shieldRemMs = Math.max(0, (myPowerUps.shieldUntilMs || 0) - syncedNow);
  const freezeRemMs = freezeEffect ? Math.max(0, freezeEffect.expiresAtMs - syncedNow) : 0;
  const inkRemMs = inkEffect ? Math.max(0, inkEffect.expiresAtMs - syncedNow) : 0;
  const canUsePowerHud =
    powerUpsEnabled &&
    Boolean(mePlayer) &&
    !mePlayer?.finishedAtMs &&
    (roomState.status === 'question' || roomState.status === 'reveal' || roomState.status === 'racing');

  const handleActivateCard = (card: ArenaPowerUpCard) => {
    if (card.kind === 'attack') {
      playTap();
      setTargetPickerCard(card);
      return;
    }
    playTap();
    sendWs({
      type: 'use_power_up',
      powerUpId: card.id,
      qIdx: roomState.mode === 'race' ? raceCursor : roomState.currentIndex,
    });
  };

  // ---------------------------------------------------------------------------
  // RENDER ACTIVE ROOM PHASES
  // ---------------------------------------------------------------------------
  return (
    <div className="mx-auto max-w-6xl space-y-5 overflow-x-hidden px-4 py-5 sm:px-6">
      {/* Floating Live Battle Feed & Personal Power-Up Notices */}
      {(battleFeed.length > 0 || powerNotice) && (
        <div className="pointer-events-none fixed top-20 right-4 z-40 flex max-w-xs flex-col gap-2 sm:max-w-sm">
          {powerNotice && (
            <div className="hnue-toast-slide rounded-2xl border border-amber-300/90 bg-amber-50/95 px-3.5 py-2.5 text-xs font-extrabold text-amber-950 shadow-lg backdrop-blur-md dark:border-amber-700/80 dark:bg-amber-950/90 dark:text-amber-100">
              {powerNotice}
            </div>
          )}
          {battleFeed.map((item) => (
            <div
              key={item.id}
              className={`hnue-toast-slide rounded-2xl border px-3.5 py-2.5 text-xs font-extrabold shadow-lg backdrop-blur-md ${
                item.reflected
                  ? 'border-emerald-400 bg-gradient-to-r from-emerald-500/95 to-teal-600/95 text-white'
                  : 'border-white/25 bg-slate-900/90 text-white dark:border-white/15 dark:bg-slate-950/90'
              }`}
            >
              {item.text}
            </div>
          ))}
        </div>
      )}

      {/* Top Room Header Bar */}
      <div className="hnue-glass-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/90 px-4 py-3 shadow-2xs dark:border-white/10 dark:bg-slate-900/85">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-lg bg-indigo-600 px-2 py-0.5 font-mono text-xs font-black text-white">
                #{roomState.roomCode}
              </span>
              <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {roomState.mode === 'race' ? '🏃 Đua cả đề' : '⚡ Đấu từng câu'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  wsConnected
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsConnected ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                {wsConnected ? 'Đã kết nối Live' : 'Đang kết nối lại...'}
              </span>
            </div>
            <h1 className="mt-0.5 break-words text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              {roomState.quizTitle}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mePlayer && roomState.status !== 'lobby' && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
              <Trophy className="h-3.5 w-3.5 text-amber-500" />
              <span>{mePlayer.score.toLocaleString('vi-VN')}đ</span>
              {myRank > 0 && <span className="opacity-75">• Hạng #{myRank}</span>}
              {mePlayer.streak >= 2 && (
                <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                  <Flame className="h-3.5 w-3.5 fill-current" />
                  {mePlayer.streak}
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() =>
              handleCopy('link', `${window.location.origin}/arena/${roomState.roomCode}`)
            }
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {copiedType === 'link' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" /> Đã chép link mời
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" /> Chép link mời
              </>
            )}
          </button>

          {user?.id && roomState.status === 'lobby' && (
            <button
              type="button"
              onClick={() => void handleOpenInviteFriends()}
              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
            >
              <Send className="h-3.5 w-3.5" /> Mời bạn qua Chat
            </button>
          )}

          <Link
            to="/arena"
            title="Chỉ rời phòng của bạn, phòng vẫn chạy cho những người khác"
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <LogOut className="h-3.5 w-3.5" /> Rời phòng
          </Link>

          {isHost && roomState.status !== 'finished' && (
            <button
              type="button"
              onClick={() => setConfirmEndOpen(true)}
              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800/80 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/50"
            >
              <Power className="h-3.5 w-3.5" /> Kết thúc ngay
            </button>
          )}
        </div>
      </div>

      {wsError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {wsError}
        </div>
      )}

      {/* PHASE A: LOBBY */}
      {roomState.status === 'lobby' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="hnue-glass-surface min-w-0 max-w-full rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-xs sm:p-6 lg:col-span-5 dark:border-white/10 dark:bg-slate-900/85">
            <div className="rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-700 p-5 text-center text-white shadow-md">
              <p className="text-xs font-semibold text-indigo-100">MÃ PHÒNG ĐẤU TRƯỜNG</p>
              <div className="mt-1.5 flex items-center justify-center gap-2">
                <span className="font-mono text-2xl font-black tracking-[0.16em] sm:text-4xl sm:tracking-[0.22em]">
                  {roomState.roomCode}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('code', roomState.roomCode)}
                  title="Sao chép mã phòng"
                  className="rounded-xl bg-white/20 p-2 hover:bg-white/30"
                >
                  {copiedType === 'code' ? (
                    <Check className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="mt-2 text-xs font-medium text-indigo-100">
                {roomState.questionCount} câu •{' '}
                {roomState.mode === 'kahoot'
                  ? `Đấu từng câu • ${roomState.timePerQuestionSec}s/câu`
                  : `Đua cả đề • ${roomState.raceMinutes} phút`}
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold">
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-white">
                  {roomState.visibility === 'public' ? '🌍 Công khai' : '🔒 Riêng tư'}
                </span>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-white">
                  {roomState.allowLateJoin !== false ? '🚪 Cho vào muộn' : '⛔ Chặn vào muộn'}
                </span>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-white">
                  {roomState.enablePowerUps !== false ? '🃏 Kỹ năng Bật' : '🚫 Không kỹ năng'}
                </span>
              </div>
              {isHost && (
                <button
                  type="button"
                  onClick={() => setLobbySettingsOpen((v) => !v)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-xs transition hover:bg-white/25"
                >
                  <Settings className="h-3.5 w-3.5" />
                  {lobbySettingsOpen ? 'Thu gọn cài đặt' : '⚙️ Đổi cài đặt'}
                </button>
              )}
            </div>

            {isHost ? (
              <div className="mt-4 space-y-4">
                {lobbySettingsOpen && (
                  <div className="hnue-pop-in">
                    <ArenaSettingsControls
                      showModeSwitch
                      showVisibilitySwitch
                      mode={roomState.mode}
                      visibility={roomState.visibility ?? 'private'}
                      timePerQuestionSec={roomState.timePerQuestionSec}
                      raceMinutes={roomState.raceMinutes}
                      questionLimit={Number(roomState.questionLimit ?? 0)}
                      totalQuestions={Number(
                        roomState.totalQuestionCount ?? roomState.questionCount,
                      )}
                      guestAllowed={roomState.guestAllowed}
                      allowLateJoin={roomState.allowLateJoin !== false}
                      enablePowerUps={roomState.enablePowerUps !== false}
                      onChange={(patch) => sendWs({ type: 'update_settings', ...patch })}
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={!wsConnected}
                  onClick={() => sendWs({ type: 'start' })}
                  className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 px-6 py-4 text-base font-black text-white shadow-lg hover:from-emerald-400 hover:to-teal-500 disabled:opacity-50"
                >
                  <Play className="h-5 w-5 fill-current" /> Bắt đầu trận đấu ngay!
                </button>
              </div>
            ) : (
              <div className="mt-5 rounded-2xl border border-indigo-200/80 bg-indigo-50/70 p-4 text-center dark:border-indigo-900/60 dark:bg-indigo-950/40">
                <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-indigo-600 dark:text-indigo-400" />
                <p className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                  Đang chờ chủ phòng ({roomState.hostName}) bấm Bắt đầu...
                </p>
              </div>
            )}
          </div>

          {/* Lobby Participants */}
          <div className="hnue-glass-surface min-w-0 max-w-full rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-xs sm:p-6 lg:col-span-7 dark:border-white/10 dark:bg-slate-900/85">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <Users className="h-5 w-5 text-indigo-500" />
                Người chơi trong phòng ({roomState.players.length})
              </h2>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {roomState.players.filter((p) => p.connected).length} đang trực tuyến
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3">
              {roomState.players.map((p) => (
                <div
                  key={p.id}
                  className="hnue-pop-in flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <UserAvatar src={p.avatarUrl} name={p.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                        {p.name}
                      </span>
                      {p.isHost && (
                        <span title="Chủ phòng" className="inline-flex shrink-0">
                          <Crown className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          p.connected ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <span>{p.id === myPid ? 'Bạn' : p.connected ? 'Sẵn sàng' : 'Tạm rời'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* PERSONAL POWER-UP HUD BAR (Kahoot & Race) */}
      {canUsePowerHud && (
        <div
          className={`hnue-glass-surface rounded-2xl border p-3 transition-all ${
            shieldRemMs > 0
              ? 'border-emerald-400 bg-emerald-50/60 ring-2 ring-emerald-400/50 dark:border-emerald-500/80 dark:bg-emerald-950/35'
              : 'border-slate-200/90 bg-white/95 dark:border-white/10 dark:bg-slate-900/90'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {myPowerUps.mysteryBoxes > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    playPop();
                    setMysteryPickedBox(null);
                    setMysteryRevealedCard(null);
                    setMysteryModalOpen(true);
                  }}
                  className="hnue-box-shake inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 px-3.5 py-2 text-xs font-black text-white shadow-md hover:brightness-105"
                >
                  <Gift className="h-4 w-4" />
                  Mở Túi Bí Ẩn! ({myPowerUps.mysteryBoxes})
                </button>
              )}

              {myPowerUps.powerUps.map((card) => {
                const metaUi = POWERUP_META[card.type];
                const isFiftyLocked =
                  card.type === 'fifty_fifty' &&
                  roomState.mode === 'kahoot' &&
                  roomState.status !== 'question';
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={isFiftyLocked}
                    title={metaUi.desc}
                    onClick={() => handleActivateCard(card)}
                    className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold shadow-xs transition disabled:opacity-45 ${metaUi.cardCls}`}
                  >
                    <span className="text-sm">{metaUi.emoji}</span>
                    <span>{metaUi.shortTitle}</span>
                    <span className="rounded-md bg-black/10 px-1.5 py-0.5 text-[10px] font-black dark:bg-white/15">
                      {card.kind === 'attack' ? 'Chọn địch' : 'Dùng'}
                    </span>
                  </button>
                );
              })}

              {myPowerUps.mysteryBoxes === 0 &&
                myPowerUps.powerUps.length === 0 &&
                !myPowerUps.doubleNextActive &&
                !myPowerUps.streakSaverActive &&
                shieldRemMs <= 0 && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    {roomState.mode === 'kahoot'
                      ? 'Trả lời đúng 2 câu liên tiếp để mở Túi Bí Ẩn nhận Thẻ Kỹ Năng!'
                      : 'Cứ mỗi 2 câu trả lời đúng sẽ nhận 1 Túi Bí Ẩn mở Thẻ Kỹ Năng!'}
                  </span>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {shieldRemMs > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/80 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-black text-emerald-800 dark:text-emerald-200">
                  <Shield className="h-3.5 w-3.5" />
                  Khiên phản đòn • {Math.ceil(shieldRemMs / 1000)}s
                </span>
              )}
              {myPowerUps.doubleNextActive && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/80 bg-amber-400/20 px-2.5 py-1 text-[11px] font-black text-amber-900 dark:text-amber-200">
                  <Zap className="h-3.5 w-3.5" /> Đang bật x2 Điểm
                </span>
              )}
              {myPowerUps.streakSaverActive && (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/80 bg-rose-400/20 px-2.5 py-1 text-[11px] font-black text-rose-900 dark:text-rose-200">
                  <Heart className="h-3.5 w-3.5 fill-current" /> Đang bảo vệ chuỗi
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PHASE B: KAHOOT QUESTION / REVEAL */}
      {(roomState.status === 'question' || roomState.status === 'reveal') &&
        roomState.currentQuestion && (
          <div className="space-y-4">
            {/* Progress & Timer */}
            {(() => {
              const qIdx = roomState.currentIndex;
              const q = roomState.currentQuestion!;
              const durationMs = Math.max(
                1000,
                roomState.questionEndsAtMs - roomState.questionStartedAtMs,
              );
              const remainingMs =
                roomState.status === 'question'
                  ? Math.max(0, roomState.questionEndsAtMs - syncedNow)
                  : 0;
              const timePct =
                roomState.status === 'question'
                  ? Math.min(100, Math.max(0, Math.round((remainingMs / durationMs) * 100)))
                  : 0;
              const hasLocked = roomState.lockedPlayerIds.includes(myPid);
              const isReveal = roomState.status === 'reveal';

              return (
                <>
                  <div className="hnue-glass-surface rounded-2xl border border-slate-200/90 bg-white/95 p-4 dark:border-white/10 dark:bg-slate-900/90">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                      <span className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                        <Zap className="h-4 w-4" />
                        Câu {qIdx + 1} / {roomState.questionCount}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="text-slate-500 dark:text-slate-400">
                          Đã trả lời:{' '}
                          <strong>
                            {roomState.lockedPlayerIds.length}/{roomState.players.length}
                          </strong>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 font-mono text-sm font-black ${
                            remainingMs <= 5000 && roomState.status === 'question'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <Timer className="h-3.5 w-3.5" />
                          {isReveal ? 'Hết giờ' : formatCountdown(remainingMs)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-150 ${
                          remainingMs <= 5000 ? 'bg-rose-500' : 'bg-indigo-600'
                        }`}
                        style={{ width: `${timePct}%` }}
                      />
                    </div>
                  </div>

                  {/* Question Card */}
                  <div className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm sm:p-6 dark:border-white/10 dark:bg-slate-900/90">
                    <div className="relative overflow-hidden rounded-2xl">
                      <div className={inkRemMs > 0 ? 'pointer-events-none blur-[8px] select-none' : ''}>
                        {q.passage && (
                          <div className="mb-4 max-h-48 overflow-y-auto rounded-2xl border border-indigo-200/70 bg-indigo-50/50 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-slate-200">
                            <MathChemRenderer content={q.passage} />
                          </div>
                        )}

                        <div className="mb-4 text-base leading-relaxed font-bold text-slate-900 sm:text-lg dark:text-white">
                          <MathChemRenderer content={q.content} />
                        </div>

                        {q.image_url && (
                          <div className="mb-4 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                            <img
                              src={q.image_url}
                              alt="Hình minh họa câu hỏi"
                              className="mx-auto max-h-72 object-contain"
                            />
                          </div>
                        )}
                      </div>

                      {inkRemMs > 0 && (
                        <div className="hnue-arena-ink-overlay absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 rounded-2xl p-4 text-center text-white">
                          <div className="flex items-center gap-2 text-sm font-black">
                            <Droplets className="h-5 w-5 text-violet-300" />
                            <span>
                              {inkEffect?.reflected
                                ? `Bị phản đòn Mực mù! (${Math.ceil(inkRemMs / 1000)}s)`
                                : `${inkEffect?.fromName || 'Đối thủ'} thả Mực mù! (${Math.ceil(inkRemMs / 1000)}s)`}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              playTap();
                              const next = inkTapCount + 1;
                              if (next >= 3) {
                                setInkEffect(null);
                                setInkTapCount(0);
                              } else {
                                setInkTapCount(next);
                              }
                            }}
                            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-black text-slate-900 shadow-lg hover:bg-slate-100"
                          >
                            <Eraser className="h-3.5 w-3.5 text-violet-600" />
                            Lau sạch màn hình ({inkTapCount}/3)
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="relative rounded-2xl">
                      <ArenaQuestionInteractive
                        question={q}
                        value={answersByIdx[qIdx] ?? {}}
                        locked={hasLocked || isReveal || freezeRemMs > 0}
                        revealMode={isReveal}
                        roundDistribution={roomState.roundDistribution}
                        eliminatedIndices={eliminatedByQIdx[qIdx]}
                        kahootCards
                        onChange={(nextVal) =>
                          setAnswersByIdx((prev) => ({ ...prev, [qIdx]: nextVal }))
                        }
                        onQuickSubmitMcq={(selectedIndex) => {
                          const resp = { selectedIndex };
                          setAnswersByIdx((prev) => ({ ...prev, [qIdx]: resp }));
                          sendWs({ type: 'answer', questionIndex: qIdx, response: resp });
                        }}
                        onSubmitComplex={() => {
                          sendWs({
                            type: 'answer',
                            questionIndex: qIdx,
                            response: answersByIdx[qIdx] ?? {},
                          });
                        }}
                      />

                      {freezeRemMs > 0 && !isReveal && (
                        <div className="hnue-arena-ice-overlay absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 rounded-2xl p-4 text-center">
                          <div className="flex items-center gap-2 text-sm font-black text-sky-950 dark:text-sky-100">
                            <Snowflake className="h-5 w-5 animate-spin text-sky-600 dark:text-sky-300" />
                            <span>
                              {freezeEffect?.reflected
                                ? `Bị phản đòn Đóng băng! (${Math.ceil(freezeRemMs / 1000)}s)`
                                : `${freezeEffect?.fromName || 'Đối thủ'} đóng băng bạn! (${Math.ceil(freezeRemMs / 1000)}s)`}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              playTap();
                              const next = freezeTapCount + 1;
                              if (next >= 4) {
                                setFreezeEffect(null);
                                setFreezeTapCount(0);
                              } else {
                                setFreezeTapCount(next);
                              }
                            }}
                            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-black text-white shadow-lg hover:bg-sky-500"
                          >
                            <Hammer className="h-3.5 w-3.5" />
                            Gõ nhanh để phá băng ({freezeTapCount}/4)
                          </button>
                        </div>
                      )}
                    </div>

                    {hasLocked && !isReveal && (
                      <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/80 py-3 text-xs font-bold text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-200">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đã chốt đáp án! Chờ những bạn khác hoặc hết giờ để mở kết quả...
                      </div>
                    )}

                    {isReveal && (
                      <div className="mt-5 space-y-4 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                        {mePlayer && (
                          <div
                            className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-sm font-extrabold ${
                              mePlayer.lastDeltaPoints > 0
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                                : mePlayer.lastDeltaPoints < 0
                                  ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                                  : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
                            }`}
                          >
                            <span>
                              {mePlayer.lastDeltaPoints > 0
                                ? '🎉 Chính xác! Tuyệt vời!'
                                : mePlayer.lastDeltaPoints < 0
                                  ? '💡 Sai rồi — bị trừ điểm! Xem giải thích nhé'
                                  : '⏱️ Bạn chưa chọn đáp án'}
                            </span>
                            <span>
                              {mePlayer.lastDeltaPoints > 0
                                ? `+${mePlayer.lastDeltaPoints.toLocaleString('vi-VN')} điểm`
                                : mePlayer.lastDeltaPoints < 0
                                  ? `${mePlayer.lastDeltaPoints.toLocaleString('vi-VN')} điểm`
                                  : '+0 điểm'}
                            </span>
                          </div>
                        )}

                        {q.explanation && (
                          <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-4 text-xs leading-relaxed text-slate-800 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-slate-200">
                            <span className="mb-1 block font-extrabold text-sky-800 dark:text-sky-300">
                              Giải thích:
                            </span>
                            <MathChemRenderer content={q.explanation} />
                          </div>
                        )}

                        {/* Top 5 Round Leaderboard */}
                        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                          <div className="mb-2 text-xs font-extrabold text-slate-700 dark:text-slate-200">
                            Top 5 tạm dẫn đầu
                          </div>
                          <div className="space-y-1.5">
                            {roomState.players.slice(0, 5).map((p, idx) => (
                              <div
                                key={p.id}
                                className={`flex items-center justify-between rounded-xl px-3 py-1.5 text-xs ${
                                  p.id === myPid
                                    ? 'bg-indigo-100/90 font-extrabold text-indigo-950 dark:bg-indigo-950/70 dark:text-indigo-100'
                                    : 'bg-white/80 font-semibold text-slate-700 dark:bg-slate-900/70 dark:text-slate-200'
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="w-5 font-black text-slate-400">#{idx + 1}</span>
                                  <UserAvatar src={p.avatarUrl} name={p.name} size="xs" />
                                  <span className="truncate">{p.name}</span>
                                </div>
                                <span className="font-mono font-extrabold text-indigo-600 dark:text-indigo-400">
                                  {p.score.toLocaleString('vi-VN')}đ
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Fair Consensus Next Question Bar (for ALL online players) */}
                        {(() => {
                          const onlinePlayers = roomState.players.filter((p) => p.connected);
                          const onlineCount = Math.max(1, onlinePlayers.length || roomState.players.length);
                          const onlinePidSet = new Set(
                            (onlinePlayers.length > 0 ? onlinePlayers : roomState.players).map((p) => p.id),
                          );
                          const readyIds = Array.isArray(roomState.readyPlayerIds)
                            ? roomState.readyPlayerIds
                            : [];
                          const readyOnlineCount = readyIds.filter((id) => onlinePidSet.has(id)).length;
                          const isReadyMe = readyIds.includes(myPid);
                          const revealLeftMs = Math.max(0, (roomState.revealEndsAtMs || 0) - syncedNow);
                          const revealPct = Math.min(
                            100,
                            Math.max(0, Math.round((revealLeftMs / 12_000) * 100)),
                          );

                          return (
                            <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/70 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/35">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-0.5 text-xs">
                                  <div className="font-extrabold text-indigo-950 dark:text-indigo-100">
                                    {qIdx + 1 >= roomState.questionCount
                                      ? `Tự động mở Podium sau ${Math.ceil(revealLeftMs / 1000)}s`
                                      : `Tự động sang câu tiếp sau ${Math.ceil(revealLeftMs / 1000)}s`}
                                  </div>
                                  <div className="text-[11px] font-semibold text-indigo-700/90 dark:text-indigo-300">
                                    Đã sẵn sàng: <strong>{readyOnlineCount}/{onlineCount}</strong>{' '}
                                    người đang online (đủ 100% sẽ chuyển ngay)
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  disabled={isReadyMe}
                                  onClick={() => sendWs({ type: 'ready_next' })}
                                  className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                                    isReadyMe
                                      ? 'border border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-200'
                                      : 'hnue-cta-gloss bg-indigo-600 text-white shadow-sm hover:bg-indigo-700'
                                  }`}
                                >
                                  {isReadyMe ? (
                                    <>
                                      <CheckCircle2 className="h-4 w-4" />
                                      Đã sẵn sàng ({readyOnlineCount}/{onlineCount})
                                    </>
                                  ) : qIdx + 1 >= roomState.questionCount ? (
                                    <>
                                      <Trophy className="h-4 w-4" />
                                      Sẵn sàng xem Podium ({readyOnlineCount}/{onlineCount})
                                    </>
                                  ) : (
                                    <>
                                      <Zap className="h-4 w-4" />
                                      Sẵn sàng câu tiếp ({readyOnlineCount}/{onlineCount})
                                    </>
                                  )}
                                </button>
                              </div>
                              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-200/70 dark:bg-indigo-900/50">
                                <div
                                  className="h-full rounded-full bg-indigo-600 transition-all duration-150 dark:bg-indigo-400"
                                  style={{ width: `${revealPct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        )}

      {/* PHASE C: RACE MODE */}
      {roomState.status === 'racing' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {(() => {
            const raceQuestions = roomState.raceQuestions ?? [];
            const activeQ = raceQuestions[raceCursor] ?? null;
            const remainingMs = Math.max(0, roomState.raceEndsAtMs - syncedNow);
            const isFinishedMe = Boolean(mePlayer?.finishedAtMs);
            const myAnsweredCount = Object.values(answersByIdx).filter(isArenaInputAnswered).length;

            return (
              <>
                <div className="min-w-0 max-w-full space-y-4 lg:col-span-8">
                  <div className="hnue-glass-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 dark:border-white/10 dark:bg-slate-900/90">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                      Đã trả lời: <strong>{myAnsweredCount}</strong> / {roomState.questionCount} câu
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 font-mono text-xs font-black ${
                          remainingMs <= 60_000
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" /> {formatCountdown(remainingMs)}
                      </span>
                      {!isFinishedMe && (
                        <button
                          type="button"
                          onClick={() => sendWs({ type: 'race_submit', answers: answersByIdx })}
                          className="hnue-spring-btn rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                        >
                          Nộp bài 🏁
                        </button>
                      )}
                    </div>
                  </div>

                  {isFinishedMe ? (
                    <div className="hnue-glass-surface rounded-3xl border border-emerald-300 bg-emerald-50/70 p-8 text-center dark:border-emerald-800/70 dark:bg-emerald-950/40">
                      <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-emerald-600 dark:text-emerald-400" />
                      <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                        Bạn đã hoàn thành bài đua!
                      </h2>
                      <p className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                        Điểm hiện tại: {mePlayer?.score.toLocaleString('vi-VN')}đ • Đúng{' '}
                        {mePlayer?.correctCount}/{roomState.questionCount} câu
                      </p>
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Theo dõi bảng đua bên cạnh hoặc chờ mọi người hoàn tất để mở Podium &amp;
                        lời giải chi tiết.
                      </p>
                    </div>
                  ) : activeQ ? (
                    <div className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm sm:p-6 dark:border-white/10 dark:bg-slate-900/90">
                      <div className="mb-3 flex items-center justify-between text-xs font-bold text-indigo-600 dark:text-indigo-400">
                        <span>
                          Câu {raceCursor + 1} / {raceQuestions.length}
                        </span>
                      </div>

                      <div className="relative overflow-hidden rounded-2xl">
                        <div className={inkRemMs > 0 ? 'pointer-events-none blur-[8px] select-none' : ''}>
                          {activeQ.passage && (
                            <div className="mb-4 max-h-44 overflow-y-auto rounded-2xl border border-indigo-200/70 bg-indigo-50/50 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-slate-200">
                              <MathChemRenderer content={activeQ.passage} />
                            </div>
                          )}

                          <div className="mb-4 text-base leading-relaxed font-bold text-slate-900 dark:text-white">
                            <MathChemRenderer content={activeQ.content} />
                          </div>

                          {activeQ.image_url && (
                            <div className="mb-4 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                              <img
                                src={activeQ.image_url}
                                alt="Hình minh họa"
                                className="mx-auto max-h-64 object-contain"
                              />
                            </div>
                          )}
                        </div>

                        {inkRemMs > 0 && (
                          <div className="hnue-arena-ink-overlay absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 rounded-2xl p-4 text-center text-white">
                            <div className="flex items-center gap-2 text-sm font-black">
                              <Droplets className="h-5 w-5 text-violet-300" />
                              <span>
                                {inkEffect?.reflected
                                  ? `Bị phản đòn Mực mù! (${Math.ceil(inkRemMs / 1000)}s)`
                                  : `${inkEffect?.fromName || 'Đối thủ'} thả Mực mù! (${Math.ceil(inkRemMs / 1000)}s)`}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                playTap();
                                const next = inkTapCount + 1;
                                if (next >= 3) {
                                  setInkEffect(null);
                                  setInkTapCount(0);
                                } else {
                                  setInkTapCount(next);
                                }
                              }}
                              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-black text-slate-900 shadow-lg hover:bg-slate-100"
                            >
                              <Eraser className="h-3.5 w-3.5 text-violet-600" />
                              Lau sạch màn hình ({inkTapCount}/3)
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="relative rounded-2xl">
                        <ArenaQuestionInteractive
                          question={activeQ}
                          value={answersByIdx[raceCursor] ?? {}}
                          locked={freezeRemMs > 0}
                          revealMode={false}
                          eliminatedIndices={eliminatedByQIdx[raceCursor]}
                          onChange={(nextVal) => {
                            setAnswersByIdx((prev) => ({ ...prev, [raceCursor]: nextVal }));
                            sendWs({
                              type: 'race_progress',
                              questionIndex: raceCursor,
                              response: nextVal,
                            });
                          }}
                        />

                        {freezeRemMs > 0 && (
                          <div className="hnue-arena-ice-overlay absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 rounded-2xl p-4 text-center">
                            <div className="flex items-center gap-2 text-sm font-black text-sky-950 dark:text-sky-100">
                              <Snowflake className="h-5 w-5 animate-spin text-sky-600 dark:text-sky-300" />
                              <span>
                                {freezeEffect?.reflected
                                  ? `Bị phản đòn Đóng băng! (${Math.ceil(freezeRemMs / 1000)}s)`
                                  : `${freezeEffect?.fromName || 'Đối thủ'} đóng băng bạn! (${Math.ceil(freezeRemMs / 1000)}s)`}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                playTap();
                                const next = freezeTapCount + 1;
                                if (next >= 4) {
                                  setFreezeEffect(null);
                                  setFreezeTapCount(0);
                                } else {
                                  setFreezeTapCount(next);
                                }
                              }}
                              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-black text-white shadow-lg hover:bg-sky-500"
                            >
                              <Hammer className="h-3.5 w-3.5" />
                              Gõ nhanh để phá băng ({freezeTapCount}/4)
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
                        <button
                          type="button"
                          disabled={raceCursor <= 0}
                          onClick={() => setRaceCursor((c) => Math.max(0, c - 1))}
                          className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          ← Câu trước
                        </button>
                        <button
                          type="button"
                          disabled={raceCursor >= raceQuestions.length - 1}
                          onClick={() =>
                            setRaceCursor((c) => Math.min(raceQuestions.length - 1, c + 1))
                          }
                          className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
                        >
                          Câu tiếp →
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {/* Quick Question Palette */}
                  {!isFinishedMe && raceQuestions.length > 0 && (
                    <div className="hnue-glass-surface rounded-2xl border border-slate-200/90 bg-white/95 p-4 dark:border-white/10 dark:bg-slate-900/90">
                      <div className="mb-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                        Chuyển câu nhanh
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {raceQuestions.map((_, i) => {
                          const answered = isArenaInputAnswered(answersByIdx[i]);
                          const current = i === raceCursor;
                          return (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setRaceCursor(i)}
                              className={`h-8 w-8 rounded-lg text-xs font-bold transition ${
                                current
                                  ? 'bg-indigo-600 text-white ring-2 ring-indigo-300'
                                  : answered
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {i + 1}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Live Race Leaderboard */}
                <div className="min-w-0 max-w-full space-y-3 lg:col-span-4">
                  <div className="hnue-glass-surface sticky top-24 rounded-3xl border border-slate-200/90 bg-white/95 p-4 shadow-xs dark:border-white/10 dark:bg-slate-900/90">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
                        <Trophy className="h-4 w-4 text-amber-500" /> Bảng Đua Live
                      </h2>
                      {isHost && (
                        <button
                          type="button"
                          onClick={() => setConfirmEndOpen(true)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                        >
                          Kết thúc ngay
                        </button>
                      )}
                    </div>

                    <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
                      {roomState.players.map((p, idx) => {
                        const pct = Math.min(
                          100,
                          Math.round((p.answeredCount / Math.max(1, roomState.questionCount)) * 100),
                        );
                        return (
                          <div
                            key={p.id}
                            className={`rounded-2xl border p-2.5 text-xs ${
                              p.id === myPid
                                ? 'border-indigo-400 bg-indigo-50/75 dark:border-indigo-600 dark:bg-indigo-950/50'
                                : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="w-4 font-black text-slate-400">#{idx + 1}</span>
                                <UserAvatar src={p.avatarUrl} name={p.name} size="xs" />
                                <span className="truncate font-bold text-slate-900 dark:text-white">
                                  {p.name}
                                </span>
                                {p.finishedAtMs && (
                                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                                    ✓ Xong
                                  </span>
                                )}
                              </div>
                              <span className="font-mono font-black text-indigo-600 dark:text-indigo-400">
                                {p.score.toLocaleString('vi-VN')}
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="w-10 text-right text-[10px] font-bold text-slate-500">
                                {p.answeredCount}/{roomState.questionCount}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* PHASE D: PODIUM FINISHED */}
      {roomState.status === 'finished' && (
        <div className="space-y-6">
          <div className="hnue-glass-surface rounded-3xl border border-amber-200/80 bg-gradient-to-b from-amber-50/70 via-white/95 to-white p-6 text-center shadow-lg sm:p-8 dark:border-amber-900/50 dark:from-amber-950/30 dark:via-slate-900 dark:to-slate-900">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3.5 py-1 text-xs font-extrabold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
              <Trophy className="h-3.5 w-3.5 text-amber-500" /> Kết thúc Đấu Trường #{roomState.roomCode}
            </span>
            <h2 className="mt-2 font-editorial text-2xl font-black text-slate-900 sm:text-3xl dark:text-white">
              Bảng Vàng Chung Cuộc
            </h2>

            {/* Podium Top 3 */}
            <div className="mx-auto mt-8 grid max-w-2xl grid-cols-3 items-end gap-3 sm:gap-5">
              {[1, 0, 2].map((rankIdx) => {
                const p = roomState.players[rankIdx];
                if (!p) {
                  return <div key={rankIdx} className="h-24" />;
                }
                const isFirst = rankIdx === 0;
                const isSecond = rankIdx === 1;
                const barCls = isFirst
                  ? 'h-36 bg-gradient-to-t from-amber-500 to-yellow-400 text-slate-950 shadow-xl'
                  : isSecond
                    ? 'h-28 bg-gradient-to-t from-slate-400 to-slate-300 text-slate-950 shadow-md'
                    : 'h-22 bg-gradient-to-t from-amber-700 to-orange-500 text-white shadow-md';

                return (
                  <div key={p.id} className="hnue-pop-in flex flex-col items-center">
                    <div className="relative mb-2">
                      {isFirst && (
                        <Crown className="mx-auto mb-1 h-7 w-7 fill-amber-400 text-amber-500 drop-shadow-sm" />
                      )}
                      <UserAvatar src={p.avatarUrl} name={p.name} size={isFirst ? 'lg' : 'md'} />
                    </div>
                    <p className="max-w-full truncate text-xs font-extrabold text-slate-900 sm:text-sm dark:text-white">
                      {p.name}
                    </p>
                    <p className="mb-2 font-mono text-xs font-black text-indigo-600 dark:text-indigo-400">
                      {p.score.toLocaleString('vi-VN')}đ
                    </p>
                    <div
                      className={`flex w-full flex-col items-center justify-center rounded-t-2xl px-2 font-black ${barCls}`}
                    >
                      <span className="text-xl sm:text-2xl">#{rankIdx + 1}</span>
                      <span className="text-[11px] font-bold opacity-85">
                        {p.correctCount}/{roomState.questionCount} đúng
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-8 flex flex-wrap justify-center gap-3">
              {Array.isArray(roomState.reviewQuestions) && roomState.reviewQuestions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowReviewInFinished((v) => !v)}
                  className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  {showReviewInFinished ? 'Ẩn lời giải chi tiết' : 'Xem lại đáp án & giải thích'}
                </button>
              )}
              <Link
                to={`/arena?createQuizId=${roomState.quizId}`}
                className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Swords className="h-3.5 w-3.5" /> Chơi lại / Mở phòng mới
              </Link>
              <Link
                to={`/quiz/${roomState.quizId}`}
                className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Tự ôn lại bộ đề này
              </Link>
            </div>
          </div>

          {/* Full Ranking List */}
          <div className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-xs dark:border-white/10 dark:bg-slate-900/90">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
              <Medal className="h-4 w-4 text-indigo-500" /> Bảng xếp hạng đầy đủ (
              {roomState.players.length})
            </h3>
            <div className="space-y-1.5">
              {roomState.players.map((p, idx) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs ${
                    p.id === myPid
                      ? 'border border-indigo-300 bg-indigo-50 font-bold text-indigo-950 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-100'
                      : 'bg-slate-50/75 text-slate-700 dark:bg-slate-950/60 dark:text-slate-200'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-6 font-black text-slate-400">#{idx + 1}</span>
                    <UserAvatar src={p.avatarUrl} name={p.name} size="xs" />
                    <span className="truncate font-bold">{p.name}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-slate-500 dark:text-slate-400">
                      {p.correctCount}/{roomState.questionCount} đúng
                    </span>
                    <span className="font-mono font-black text-indigo-600 dark:text-indigo-400">
                      {p.score.toLocaleString('vi-VN')}đ
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Review All Questions & Explanations */}
          {showReviewInFinished && Array.isArray(roomState.reviewQuestions) && (
            <div className="space-y-4">
              {roomState.reviewQuestions.map((rq, idx) => (
                <div
                  key={rq.id}
                  className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-xs dark:border-white/10 dark:bg-slate-900/90"
                >
                  <div className="mb-2 text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                    Câu {idx + 1}
                  </div>
                  <div className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
                    <MathChemRenderer content={rq.content} />
                  </div>
                  <ArenaQuestionInteractive
                    question={rq}
                    value={answersByIdx[idx] ?? {}}
                    locked
                    revealMode
                    onChange={() => {}}
                  />
                  {rq.explanation && (
                    <div className="mt-3 rounded-2xl border border-sky-200/80 bg-sky-50/70 p-3.5 text-xs leading-relaxed text-slate-800 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-slate-200">
                      <strong className="text-sky-800 dark:text-sky-300">Giải thích: </strong>
                      <MathChemRenderer content={rq.explanation} inline />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mystery Box 3-Box Picker Modal */}
      {mysteryModalOpen && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4"
          onClick={() => {
            if (mysteryRevealedCard || mysteryPickedBox === null) {
              setMysteryModalOpen(false);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="hnue-liquid-modal w-full max-w-md rounded-3xl border border-amber-200/80 p-6 text-center dark:border-amber-800/60"
          >
            {mysteryRevealedCard ? (
              <div className="hnue-pop-in space-y-4">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-rose-500 text-3xl shadow-lg">
                  {POWERUP_META[mysteryRevealedCard.type].emoji}
                </div>
                <div>
                  <span className="inline-block rounded-full bg-amber-100 px-3 py-0.5 text-[11px] font-black text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
                    {mysteryRevealedCard.kind === 'attack' ? '⚔️ Thẻ Tấn Công' : '✨ Thẻ Bổ Trợ'}
                  </span>
                  <h3 className="mt-2 text-xl font-black text-slate-900 dark:text-white">
                    {mysteryRevealedCard.label}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {POWERUP_META[mysteryRevealedCard.type].desc}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playPop();
                    setMysteryModalOpen(false);
                    setMysteryRevealedCard(null);
                    setMysteryPickedBox(null);
                  }}
                  className="hnue-spring-btn hnue-cta-gloss w-full rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white hover:bg-indigo-700"
                >
                  Tuyệt! Cất vào khay thẻ
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white">
                    🎁 Chọn 1 Túi Bí Ẩn!
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Bấm chọn 1 trong 3 túi bên dưới để rút ngẫu nhiên Thẻ Kỹ Năng.
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-3 py-2">
                  {[0, 1, 2].map((boxIdx) => {
                    const isSpinning = mysteryPickedBox === boxIdx;
                    return (
                      <button
                        key={boxIdx}
                        type="button"
                        disabled={mysteryPickedBox !== null}
                        onClick={() => {
                          playTap();
                          setMysteryPickedBox(boxIdx);
                          sendWs({ type: 'open_mystery_box', choiceIndex: boxIdx });
                        }}
                        className={`hnue-spring-btn flex flex-col items-center justify-center gap-2 rounded-2xl border p-4 transition ${
                          isSpinning
                            ? 'scale-105 border-amber-500 bg-amber-100 ring-2 ring-amber-400 dark:bg-amber-950/60'
                            : 'border-amber-300/80 bg-gradient-to-b from-amber-50 to-orange-100/80 hover:-translate-y-1 hover:border-amber-500 dark:border-amber-700/70 dark:from-amber-950/50 dark:to-orange-950/40'
                        }`}
                      >
                        <span className={`text-3xl ${isSpinning ? 'animate-bounce' : ''}`}>🎁</span>
                        <span className="text-[11px] font-black text-amber-900 dark:text-amber-200">
                          Túi #{boxIdx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMysteryModalOpen(false);
                    setMysteryPickedBox(null);
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Đóng lại để mở sau
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Attack Target Picker Modal */}
      {targetPickerCard && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setTargetPickerCard(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="hnue-liquid-modal w-full max-w-md rounded-3xl border border-violet-200/80 p-5 dark:border-violet-800/60"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Crosshair className="h-5 w-5 text-rose-500" />
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    Chọn mục tiêu tung {POWERUP_META[targetPickerCard.type].emoji}{' '}
                    {targetPickerCard.label}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {POWERUP_META[targetPickerCard.type].desc}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTargetPickerCard(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {roomState.players.filter((p) => p.id !== myPid).length === 0 ? (
                <p className="rounded-xl bg-slate-50 py-6 text-center text-xs font-semibold text-slate-500 dark:bg-slate-800/60">
                  Hiện chưa có đối thủ nào khác trong phòng.
                </p>
              ) : (
                roomState.players
                  .map((p, idx) => ({ p, rank: idx + 1 }))
                  .filter(({ p }) => p.id !== myPid)
                  .map(({ p, rank }) => {
                    const isDoneRace = roomState.mode === 'race' && Boolean(p.finishedAtMs);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={isDoneRace}
                        onClick={() => {
                          playPop();
                          sendWs({
                            type: 'use_power_up',
                            powerUpId: targetPickerCard.id,
                            targetPid: p.id,
                          });
                          setTargetPickerCard(null);
                        }}
                        className="hnue-spring-btn flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white/90 px-3.5 py-2.5 text-left transition hover:border-rose-400 hover:bg-rose-50/50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700/80 dark:bg-slate-900/80 dark:hover:border-rose-600 dark:hover:bg-rose-950/35"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`w-6 text-center text-xs font-black ${
                              rank === 1
                                ? 'text-amber-500'
                                : rank <= 3
                                  ? 'text-indigo-500'
                                  : 'text-slate-400'
                            }`}
                          >
                            #{rank}
                          </span>
                          <UserAvatar src={p.avatarUrl} name={p.name} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                              {p.name}
                            </div>
                            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {p.score.toLocaleString('vi-VN')}đ
                              {rank < (myRank || 999) ? ' • Dẫn trước bạn' : ''}
                              {isDoneRace ? ' • Đã nộp bài' : ''}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-xl bg-rose-500 px-2.5 py-1 text-[11px] font-black text-white">
                          {isDoneRace ? 'Đã xong' : 'Tấn công!'}
                        </span>
                      </button>
                    );
                  })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm End Match Modal (Host Only) */}
      {confirmEndOpen && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setConfirmEndOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="hnue-liquid-modal w-full max-w-md rounded-3xl border border-rose-200/80 p-6 dark:border-rose-900/60"
          >
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                <Power className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Kết thúc Đấu Trường ngay?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Phòng #{roomState.roomCode}
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Bạn có chắc chắn muốn kết thúc trận đấu ngay cho <strong>TẤT CẢ</strong> mọi người
              không? Nếu chỉ muốn thoát riêng bạn mà vẫn để lớp thi tiếp, hãy chọn{' '}
              <strong>Rời phòng</strong>.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmEndOpen(false);
                  sendWs({ type: 'finish' });
                }}
                className="hnue-spring-btn rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-rose-700"
              >
                Xác nhận kết thúc ngay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invite Friends Modal */}
      {inviteOpen && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setInviteOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="hnue-liquid-modal w-full max-w-md rounded-3xl border p-5"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Mời bạn bè vào phòng #{roomState.roomCode}
              </h3>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {loadingFriends ? (
              <div className="flex items-center justify-center py-8 text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải danh sách bạn bè...
              </div>
            ) : friendsList.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Bạn chưa theo dõi ai. Hãy bấm <strong>Chép link mời</strong> rồi gửi cho lớp nhé!
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {friendsList.map((f) => {
                  const invited = invitedUserIds.has(f.id);
                  return (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar src={f.avatar_url} name={f.full_name} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            {f.full_name}
                          </p>
                          {f.student_class && (
                            <p className="truncate text-[11px] text-slate-500">{f.student_class}</p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={invited || invitingUid === f.id}
                        onClick={() => void handleSendArenaInvite(f.id)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                          invited
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50'
                        }`}
                      >
                        {invited ? 'Đã mời ✓' : invitingUid === f.id ? 'Đang gửi...' : 'Mời'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
