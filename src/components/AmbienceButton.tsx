import React, { useEffect, useRef, useState } from 'react';
import {
  CloudRain,
  Flame,
  Headphones,
  Music,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  Waves,
  Wind,
} from 'lucide-react';
import {
  AMBIENCE_CHANNELS,
  AMBIENCE_PRESETS,
  useAmbience,
  type AmbienceChannelId,
  type AmbienceTimerMinutes,
} from '../lib/ambience';

interface AmbienceButtonProps {
  compact?: boolean;
}

const CHANNEL_ICONS: Record<AmbienceChannelId, React.ComponentType<{ className?: string }>> = {
  rain: CloudRain,
  lofi: Music,
  brown: Waves,
  white: Wind,
  fire: Flame,
};

const TIMER_OPTIONS: readonly { minutes: AmbienceTimerMinutes; label: string }[] = [
  { minutes: 0, label: 'Không giới hạn' },
  { minutes: 15, label: '15p' },
  { minutes: 25, label: '25p' },
  { minutes: 45, label: '45p' },
  { minutes: 60, label: '60p' },
];

function formatCountdown(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AmbienceButton: React.FC<AmbienceButtonProps> = ({ compact = false }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const {
    isPlaying,
    masterVolume,
    volumes,
    activePresetId,
    activeChannelCount,
    timerMinutes,
    remainingSeconds,
    isDucked,
    togglePlay,
    setMasterVolume,
    setChannelVolume,
    applyPreset,
    setSleepTimer,
    resetAll,
  } = useAmbience();

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node | null)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const activeNow = isPlaying && activeChannelCount > 0;
  const masterPercent = Math.round(masterVolume * 100);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Không gian Âm thanh Tập trung"
        title={
          activeNow
            ? `Đang phát âm thanh tập trung (${activeChannelCount} kênh)`
            : 'Không gian Âm thanh Tập trung'
        }
        className={`relative inline-flex items-center gap-1.5 rounded-xl border p-1.5 text-xs font-semibold transition sm:p-2 ${
          activeNow
            ? 'border-indigo-300 bg-indigo-50 text-indigo-600 shadow-xs hover:bg-indigo-100/80 dark:border-indigo-700/70 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
        }`}
      >
        <Headphones className="h-4 w-4 shrink-0" />
        {activeNow && (
          <>
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5 items-center justify-center"
            >
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-slate-900" />
            </span>
            {!compact && remainingSeconds > 0 && (
              <span className="hidden text-[10px] font-bold tabular-nums lg:inline">
                {Math.ceil(remainingSeconds / 60)}p
              </span>
            )}
          </>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Bảng trộn âm thanh tập trung"
          className="hnue-pop-in hnue-liquid-popover fixed inset-x-3 top-16 z-50 max-h-[82vh] overflow-y-auto rounded-2xl border p-3.5 sm:inset-x-auto sm:absolute sm:top-full sm:right-0 sm:mt-2 sm:w-[348px]"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2 border-b border-slate-200/70 pb-3 dark:border-white/10">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
                <Headphones className="h-4 w-4 shrink-0 text-indigo-500" />
                <span className="truncate">Âm thanh Tập trung</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>
                  {activeNow
                    ? `Đang phát • ${activeChannelCount} kênh`
                    : 'Đang tắt • Bấm để nghe nền'}
                </span>
                {activeNow && isDucked && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    Đang nhường giọng đọc AI
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={resetAll}
                title="Đặt lại & tắt toàn bộ âm thanh"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white/80 px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-white/10 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Tắt hết</span>
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className={`hnue-spring-btn inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-white shadow-xs transition ${
                  activeNow
                    ? 'bg-rose-500 hover:bg-rose-600'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {activeNow ? (
                  <>
                    <Pause className="h-3.5 w-3.5 fill-current" />
                    <span>Tạm dừng</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Phát</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Master Volume */}
          <div className="mt-3 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
              <span className="inline-flex items-center gap-1.5">
                <Volume2 className="h-3.5 w-3.5 text-indigo-500" />
                Âm lượng tổng
              </span>
              <span className="tabular-nums text-indigo-600 dark:text-indigo-400">
                {masterPercent}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={masterPercent}
              aria-label="Âm lượng tổng"
              onChange={(e) => setMasterVolume(Number(e.target.value) / 100)}
              className="h-1.5 w-full cursor-pointer accent-indigo-600"
            />
          </div>

          {/* Presets */}
          <div className="mt-3">
            <div className="mb-1.5 text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Gợi ý 1 chạm
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {AMBIENCE_PRESETS.map((preset) => {
                const selected = activeNow && activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition ${
                      selected
                        ? 'border-indigo-400 bg-indigo-50/90 text-indigo-900 shadow-2xs dark:border-indigo-500/70 dark:bg-indigo-950/60 dark:text-indigo-100'
                        : 'border-slate-200/80 bg-white/75 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="text-xs font-extrabold">
                      {preset.emoji} {preset.name}
                    </span>
                    <span className="mt-0.5 line-clamp-1 text-[10px] text-slate-500 dark:text-slate-400">
                      {preset.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5 Mixer Channels */}
          <div className="mt-3 space-y-2">
            <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Trộn 5 kênh âm thanh
            </div>
            {AMBIENCE_CHANNELS.map((ch) => {
              const Icon = CHANNEL_ICONS[ch.id];
              const pct = Math.round((volumes[ch.id] ?? 0) * 100);
              const isChannelOn = pct > 0;
              return (
                <div
                  key={ch.id}
                  className="rounded-xl border border-slate-200/70 bg-white/60 px-2.5 py-2 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setChannelVolume(ch.id, isChannelOn ? 0 : 0.55)}
                      title={isChannelOn ? `Tắt ${ch.label}` : `Bật ${ch.label}`}
                      className="flex min-w-0 items-center gap-2 text-left"
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition ${
                          isChannelOn && activeNow
                            ? 'bg-indigo-600 text-white'
                            : isChannelOn
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                          {ch.label}
                        </div>
                      </div>
                    </button>
                    <span className="shrink-0 text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                      {pct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={pct}
                    aria-label={`Âm lượng ${ch.label}`}
                    onChange={(e) => setChannelVolume(ch.id, Number(e.target.value) / 100)}
                    className="h-1.5 w-full cursor-pointer accent-indigo-600"
                  />
                </div>
              );
            })}
          </div>

          {/* Sleep / Focus Timer */}
          <div className="mt-3 border-t border-slate-200/70 pt-3 dark:border-white/10">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <Timer className="h-3.5 w-3.5 text-indigo-500" />
                Hẹn giờ tắt tự động
              </span>
              {activeNow && remainingSeconds > 0 && (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-700 tabular-nums dark:bg-indigo-950/60 dark:text-indigo-300">
                  Còn {formatCountdown(remainingSeconds)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TIMER_OPTIONS.map((opt) => {
                const selected = timerMinutes === opt.minutes;
                return (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => setSleepTimer(opt.minutes)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                      selected
                        ? 'border-indigo-500 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-white/80 text-slate-600 hover:border-indigo-300 hover:text-indigo-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
