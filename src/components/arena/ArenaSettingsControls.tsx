import React, { useEffect, useState } from 'react';
import type { ArenaMode, ArenaVisibility } from '../../lib/cfDataApi';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';

export const ArenaSettingsControls: React.FC<{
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
