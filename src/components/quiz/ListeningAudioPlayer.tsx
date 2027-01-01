import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  FileText,
  Headphones,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { parseAudioFenceBlock, type ListeningAudioBlockData } from '../../lib/listeningAudio';

export type ListeningPlaybackMode = 'exam' | 'study' | 'mistakes' | 'preview';

export interface ListeningTrackProgress {
  playsUsed: number;
  currentTime: number;
  inProgress: boolean;
}

const DEFAULT_TRACK_PROGRESS: ListeningTrackProgress = {
  playsUsed: 0,
  currentTime: 0,
  inProgress: false,
};

export interface ListeningPlaybackContextValue {
  mode: ListeningPlaybackMode;
  isSubmitted: boolean;
  quizId?: string;
  getTrackProgress: (audioKey: string) => ListeningTrackProgress;
  markTrackStarted: (audioKey: string, initialTime?: number) => void;
  saveTrackTime: (audioKey: string, currentTime: number, inProgress: boolean) => void;
  completeTrackRun: (audioKey: string) => void;
}

const DEFAULT_CONTEXT: ListeningPlaybackContextValue = {
  mode: 'study',
  isSubmitted: true,
  quizId: undefined,
  getTrackProgress: () => DEFAULT_TRACK_PROGRESS,
  markTrackStarted: () => {},
  saveTrackTime: () => {},
  completeTrackRun: () => {},
};

export const ListeningPlaybackContext =
  createContext<ListeningPlaybackContextValue>(DEFAULT_CONTEXT);

export function useListeningPlayback(): ListeningPlaybackContextValue {
  return useContext(ListeningPlaybackContext);
}

const LEGACY_PLAYS_STORAGE_PREFIX = 'hnue:listening-plays:v1:';
const LISTENING_STATE_STORAGE_PREFIX = 'hnue:listening-state:v2:';

function normalizeTrackProgress(raw: unknown): ListeningTrackProgress {
  if (typeof raw === 'number') {
    return {
      playsUsed: Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0,
      currentTime: 0,
      inProgress: false,
    };
  }
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_TRACK_PROGRESS };
  const obj = raw as Record<string, unknown>;
  const playsUsed = Number(obj.playsUsed);
  const currentTime = Number(obj.currentTime);
  const inProgress = Boolean(obj.inProgress);
  return {
    playsUsed: Number.isFinite(playsUsed) && playsUsed > 0 ? Math.floor(playsUsed) : 0,
    currentTime: Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0,
    inProgress,
  };
}

function readStoredProgressMap(quizId?: string): Record<string, ListeningTrackProgress> {
  if (!quizId || typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${LISTENING_STATE_STORAGE_PREFIX}${quizId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, ListeningTrackProgress> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      out[k] = normalizeTrackProgress(v);
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredProgressMap(
  quizId: string | undefined,
  map: Record<string, ListeningTrackProgress>,
): void {
  if (!quizId || typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${LISTENING_STATE_STORAGE_PREFIX}${quizId}`, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function clearExamListeningPlays(quizId?: string | null): void {
  if (!quizId || typeof window === 'undefined') return;
  try {
    localStorage.removeItem(`${LISTENING_STATE_STORAGE_PREFIX}${quizId}`);
  } catch {
    // ignore storage errors
  }
  try {
    sessionStorage.removeItem(`${LEGACY_PLAYS_STORAGE_PREFIX}${quizId}`);
  } catch {
    // ignore storage errors
  }
}

export const ListeningPlaybackProvider: React.FC<{
  mode: ListeningPlaybackMode;
  isSubmitted?: boolean;
  quizId?: string;
  children: React.ReactNode;
}> = ({ mode, isSubmitted = false, quizId, children }) => {
  const shouldPersist = (mode === 'exam' || mode === 'study') && !isSubmitted && Boolean(quizId);

  const [progressMap, setProgressMap] = useState<Record<string, ListeningTrackProgress>>(() =>
    shouldPersist ? readStoredProgressMap(quizId) : {},
  );
  const progressMapRef = useRef<Record<string, ListeningTrackProgress>>(progressMap);

  useEffect(() => {
    const nextMap = shouldPersist ? readStoredProgressMap(quizId) : {};
    progressMapRef.current = nextMap;
    setProgressMap(nextMap);
  }, [shouldPersist, quizId]);

  const getTrackProgress = useCallback(
    (audioKey: string): ListeningTrackProgress =>
      progressMap[audioKey] ?? progressMapRef.current[audioKey] ?? DEFAULT_TRACK_PROGRESS,
    [progressMap],
  );

  const commitProgressUpdate = useCallback(
    (
      audioKey: string,
      updater: (prev: ListeningTrackProgress) => ListeningTrackProgress,
      syncReactState: boolean,
    ) => {
      const prevEntry = progressMapRef.current[audioKey] ?? DEFAULT_TRACK_PROGRESS;
      const nextEntry = updater(prevEntry);
      const nextMap = { ...progressMapRef.current, [audioKey]: nextEntry };
      progressMapRef.current = nextMap;
      if (shouldPersist) {
        writeStoredProgressMap(quizId, nextMap);
      }
      if (syncReactState) {
        setProgressMap(nextMap);
      }
    },
    [shouldPersist, quizId],
  );

  const markTrackStarted = useCallback(
    (audioKey: string, initialTime?: number) => {
      commitProgressUpdate(
        audioKey,
        (prev) => ({
          playsUsed: prev.playsUsed,
          currentTime:
            typeof initialTime === 'number' && Number.isFinite(initialTime) && initialTime >= 0
              ? initialTime
              : prev.currentTime,
          inProgress: true,
        }),
        true,
      );
    },
    [commitProgressUpdate],
  );

  const saveTrackTime = useCallback(
    (audioKey: string, currentTime: number, inProgress: boolean) => {
      const safeTime = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
      commitProgressUpdate(
        audioKey,
        (prev) => ({
          playsUsed: prev.playsUsed,
          currentTime: safeTime,
          inProgress,
        }),
        false,
      );
    },
    [commitProgressUpdate],
  );

  const completeTrackRun = useCallback(
    (audioKey: string) => {
      commitProgressUpdate(
        audioKey,
        (prev) => ({
          playsUsed: prev.playsUsed + 1,
          currentTime: 0,
          inProgress: false,
        }),
        true,
      );
    },
    [commitProgressUpdate],
  );

  const value = useMemo<ListeningPlaybackContextValue>(
    () => ({
      mode,
      isSubmitted,
      quizId,
      getTrackProgress,
      markTrackStarted,
      saveTrackTime,
      completeTrackRun,
    }),
    [mode, isSubmitted, quizId, getTrackProgress, markTrackStarted, saveTrackTime, completeTrackRun],
  );

  return (
    <ListeningPlaybackContext.Provider value={value}>{children}</ListeningPlaybackContext.Provider>
  );
};

function formatAudioClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const SPEED_OPTIONS = [0.85, 1, 1.15] as const;
const TIME_SAVE_THROTTLE_MS = 1500;

interface ListeningAudioPlayerProps {
  code?: string;
  data?: ListeningAudioBlockData | null;
  className?: string;
  compact?: boolean;
  compactLabel?: string;
}

export const ListeningAudioPlayer: React.FC<ListeningAudioPlayerProps> = ({
  code,
  data,
  className = '',
  compact = false,
  compactLabel,
}) => {
  const ctx = useListeningPlayback();
  const parsed = useMemo(() => {
    if (data) return data;
    if (code) return parseAudioFenceBlock(code);
    return null;
  }, [code, data]);

  const audioUrl = parsed?.url || '';
  const transcript = parsed?.transcript || '';
  const title = parsed?.title || '';
  const maxPlays = parsed?.maxPlays ?? 2;
  const audioStorageKey = audioUrl || `transcript:${transcript.slice(0, 64)}`;

  const savedTrack = ctx.getTrackProgress(audioStorageKey);
  const hasSavedResume = savedTrack.inProgress && savedTrack.currentTime > 0;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingResumeTimeRef = useRef<number | null>(
    hasSavedResume ? savedTrack.currentTime : null,
  );
  const lastSavedAtRef = useRef<number>(0);
  const latestStateRef = useRef<{
    key: string;
    currentTime: number;
    inProgress: boolean;
  }>({
    key: audioStorageKey,
    currentTime: hasSavedResume ? savedTrack.currentTime : 0,
    inProgress: savedTrack.inProgress,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(() =>
    hasSavedResume ? savedTrack.currentTime : 0,
  );
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [muted, setMuted] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const isExamLocked = ctx.mode === 'exam' && !ctx.isSubmitted;
  const playsUsed = isExamLocked ? savedTrack.playsUsed : 0;
  const isTrackInProgress = savedTrack.inProgress;
  const hasPlayLimit = isExamLocked && maxPlays > 0;
  const isExhausted = hasPlayLimit && !isTrackInProgress && playsUsed >= maxPlays;
  const canSeek = !isExamLocked;
  const canViewTranscript = !isExamLocked && Boolean(transcript.trim());
  const canResumePrompt = !isPlaying && isTrackInProgress && currentTime > 0;

  // Keep refs updated for unload/unmount flush
  useEffect(() => {
    latestStateRef.current.key = audioStorageKey;
    latestStateRef.current.inProgress = isTrackInProgress || isPlaying;
  }, [audioStorageKey, isTrackInProgress, isPlaying]);

  useEffect(() => {
    const freshSaved = ctx.getTrackProgress(audioStorageKey);
    const resumeTime = freshSaved.inProgress && freshSaved.currentTime > 0 ? freshSaved.currentTime : 0;
    pendingResumeTimeRef.current = resumeTime > 0 ? resumeTime : null;
    latestStateRef.current = {
      key: audioStorageKey,
      currentTime: resumeTime,
      inProgress: freshSaved.inProgress,
    };
    setIsPlaying(false);
    setCurrentTime(resumeTime);
    setDuration(0);
    setAudioError(null);
    setIsBuffering(false);
    setShowTranscript(false);

    // If audio element already has loadedmetadata from cache, apply resume position immediately
    const el = audioRef.current;
    if (el && resumeTime > 0 && el.readyState >= 1) {
      const d = el.duration;
      const clamped =
        Number.isFinite(d) && d > 0.5 ? Math.min(resumeTime, d - 0.25) : resumeTime;
      el.currentTime = clamped;
      setCurrentTime(clamped);
      pendingResumeTimeRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioUrl, audioStorageKey]);

  // Flush current playback position on beforeunload / pagehide and unmount
  useEffect(() => {
    const flushPosition = () => {
      const snap = latestStateRef.current;
      const elTime = audioRef.current?.currentTime;
      const timeToSave =
        typeof elTime === 'number' && Number.isFinite(elTime) && elTime > 0
          ? elTime
          : snap.currentTime;
      if (snap.inProgress || timeToSave > 0) {
        ctx.saveTrackTime(snap.key, timeToSave, snap.inProgress);
      }
    };

    window.addEventListener('beforeunload', flushPosition);
    window.addEventListener('pagehide', flushPosition);
    return () => {
      flushPosition();
      window.removeEventListener('beforeunload', flushPosition);
      window.removeEventListener('pagehide', flushPosition);
    };
  }, [ctx]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.playbackRate = playbackRate;
    }
  }, [playbackRate, audioUrl]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.muted = muted;
    }
  }, [muted]);

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    setAudioError(null);

    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
      const t = el.currentTime || 0;
      latestStateRef.current.currentTime = t;
      ctx.saveTrackTime(audioStorageKey, t, isTrackInProgress || t > 0);
      return;
    }

    if (hasPlayLimit && !isTrackInProgress && playsUsed >= maxPlays) {
      return;
    }

    if (pendingResumeTimeRef.current !== null && el.readyState >= 1) {
      const d = el.duration;
      const target =
        Number.isFinite(d) && d > 0.5
          ? Math.min(pendingResumeTimeRef.current, d - 0.25)
          : pendingResumeTimeRef.current;
      el.currentTime = target;
      setCurrentTime(target);
      pendingResumeTimeRef.current = null;
    }

    try {
      setIsBuffering(true);
      el.playbackRate = playbackRate;
      await el.play();
      const startedAt = el.currentTime || currentTime || 0;
      latestStateRef.current.inProgress = true;
      latestStateRef.current.currentTime = startedAt;
      ctx.markTrackStarted(audioStorageKey, startedAt);
      setIsPlaying(true);
    } catch (err) {
      setAudioError(
        err instanceof Error && err.message
          ? `Không phát được âm thanh (${err.message}).`
          : 'Không thể phát file âm thanh lúc này.',
      );
      setIsPlaying(false);
    } finally {
      setIsBuffering(false);
    }
  };

  const handleSeekTo = (nextTime: number) => {
    if (!canSeek || !audioRef.current || !Number.isFinite(duration) || duration <= 0) return;
    const clamped = Math.max(0, Math.min(duration, nextTime));
    audioRef.current.currentTime = clamped;
    latestStateRef.current.currentTime = clamped;
    setCurrentTime(clamped);
    ctx.saveTrackTime(audioStorageKey, clamped, isTrackInProgress || clamped > 0);
  };

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  if (!parsed) {
    return null;
  }

  const audioElementNode = audioUrl ? (
    <audio
      ref={audioRef}
      src={audioUrl}
      preload="metadata"
      onLoadedMetadata={(e) => {
        const d = e.currentTarget.duration;
        if (Number.isFinite(d) && d > 0) setDuration(d);
        e.currentTarget.playbackRate = playbackRate;
        if (pendingResumeTimeRef.current !== null && pendingResumeTimeRef.current > 0) {
          const clamped =
            Number.isFinite(d) && d > 0.5
              ? Math.min(pendingResumeTimeRef.current, d - 0.25)
              : pendingResumeTimeRef.current;
          e.currentTarget.currentTime = clamped;
          latestStateRef.current.currentTime = clamped;
          setCurrentTime(clamped);
          pendingResumeTimeRef.current = null;
        }
      }}
      onTimeUpdate={(e) => {
        const t = e.currentTarget.currentTime || 0;
        latestStateRef.current.currentTime = t;
        setCurrentTime(t);
        const now = Date.now();
        if (now - lastSavedAtRef.current >= TIME_SAVE_THROTTLE_MS) {
          lastSavedAtRef.current = now;
          ctx.saveTrackTime(audioStorageKey, t, true);
        }
      }}
      onPause={(e) => {
        const el = e.currentTarget;
        if (!el.ended) {
          const t = el.currentTime || 0;
          latestStateRef.current.currentTime = t;
          ctx.saveTrackTime(audioStorageKey, t, latestStateRef.current.inProgress || t > 0);
          setIsPlaying(false);
        }
      }}
      onWaiting={() => setIsBuffering(true)}
      onCanPlay={() => setIsBuffering(false)}
      onEnded={() => {
        setIsPlaying(false);
        latestStateRef.current.inProgress = false;
        latestStateRef.current.currentTime = 0;
        pendingResumeTimeRef.current = null;
        ctx.completeTrackRun(audioStorageKey);
        setCurrentTime(0);
      }}
      onError={() => {
        setIsPlaying(false);
        setIsBuffering(false);
        setAudioError('Không tải được file âm thanh Listening.');
      }}
    />
  ) : null;

  if (compact) {
    const shortLabel = compactLabel || title || 'Listening';
    return (
      <div
        className={`listening-audio-player-box hnue-glass-surface overflow-hidden rounded-2xl border border-teal-200/90 bg-white/90 px-3 py-2 shadow-xl backdrop-blur-xl ring-1 ring-white/40 dark:border-teal-700/60 dark:bg-slate-900/90 dark:ring-white/15 ${className}`}
      >
        {audioElementNode}

        {!audioUrl ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-amber-800 dark:text-amber-200">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <Headphones className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              {shortLabel}
            </span>
            <span className="inline-flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" /> Chưa có file .mp3
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Short Part badge */}
            <span
              title={title || shortLabel}
              className="inline-flex max-w-[165px] items-center gap-1 truncate rounded-lg bg-teal-50 px-2 py-1 text-[11px] font-extrabold text-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
            >
              <Headphones className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-400" />
              <span className="truncate">{shortLabel}</span>
            </span>

            {/* Play / Pause */}
            <button
              type="button"
              disabled={isExhausted}
              onClick={() => void handleTogglePlay()}
              className={`hnue-spring-btn inline-flex h-8 shrink-0 items-center gap-1 rounded-xl px-2.5 text-[11px] font-extrabold shadow-2xs transition ${
                isExhausted
                  ? 'cursor-not-allowed bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  : 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white hover:from-teal-700 hover:to-emerald-700'
              }`}
            >
              {isBuffering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              <span>
                {isExhausted
                  ? `Hết ${maxPlays}/${maxPlays}`
                  : isPlaying
                    ? 'Tạm dừng'
                    : canResumePrompt
                      ? `Tiếp (${formatAudioClock(currentTime)})`
                      : isTrackInProgress
                        ? 'Tiếp tục'
                        : 'Nghe'}
              </span>
            </button>

            {canSeek && (
              <div className="hidden items-center gap-1 sm:flex">
                <button
                  type="button"
                  onClick={() => handleSeekTo(currentTime - 5)}
                  title="Tua lùi 5 giây"
                  className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  5s
                </button>
                <button
                  type="button"
                  onClick={() => handleSeekTo(currentTime + 5)}
                  title="Tua tới 5 giây"
                  className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  5s
                  <RotateCw className="h-2.5 w-2.5" />
                </button>
              </div>
            )}

            {/* Slim progress bar + clock */}
            <div className="flex min-w-[115px] flex-1 items-center gap-1.5">
              <span className="w-9 shrink-0 font-mono text-[10px] font-bold text-slate-600 tabular-nums dark:text-slate-300">
                {formatAudioClock(currentTime)}
              </span>
              <div className="relative flex flex-1 items-center">
                {canSeek ? (
                  <input
                    type="range"
                    min={0}
                    max={duration > 0 ? duration : 100}
                    step={0.25}
                    value={duration > 0 ? currentTime : 0}
                    onChange={(e) => handleSeekTo(Number(e.target.value))}
                    aria-label="Thanh tiến trình bài nghe"
                    className="h-1.5 w-full cursor-pointer accent-teal-600"
                  />
                ) : (
                  <div
                    title="Chế độ Thi thử: không cho phép tua nhanh"
                    className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800"
                  >
                    <div
                      style={{ width: `${progressPct}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-[width] duration-150"
                    />
                  </div>
                )}
              </div>
              <span className="w-9 shrink-0 text-right font-mono text-[10px] font-bold text-slate-500 tabular-nums dark:text-slate-400">
                {duration > 0 ? formatAudioClock(duration) : '--:--'}
              </span>
            </div>

            {/* Compact speed pills */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white/90 p-0.5 dark:border-slate-700 dark:bg-slate-900">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackRate(spd)}
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                    playbackRate === spd
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {spd === 1 ? '1x' : `${spd}x`}
                </button>
              ))}
            </div>

            {/* Mute toggle */}
            <button
              type="button"
              onClick={() => setMuted((v) => !v)}
              aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>

            {/* Play count badge */}
            {hasPlayLimit ? (
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
                  isExhausted
                    ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                Lượt {Math.min(playsUsed, maxPlays)}/{maxPlays}
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                ∞
              </span>
            )}

            {/* Compact Transcript icon / lock tooltip */}
            {transcript.trim() &&
              (canViewTranscript ? (
                <button
                  type="button"
                  onClick={() => setShowTranscript((v) => !v)}
                  title={showTranscript ? 'Ẩn Transcript đối chiếu' : 'Xem Transcript đối chiếu'}
                  aria-label="Transcript đối chiếu"
                  className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition ${
                    showTranscript
                      ? 'border-teal-500 bg-teal-600 text-white'
                      : 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300'
                  }`}
                >
                  <FileText className="h-3 w-3" />
                  <span className="hidden sm:inline">Script</span>
                </button>
              ) : (
                <span
                  title="Transcript sẽ tự động mở khóa sau khi nộp bài (Chế độ Thi thử)"
                  aria-label="Transcript đang khóa trong chế độ Thi thử"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300"
                >
                  <Lock className="h-3 w-3" />
                </span>
              ))}
          </div>
        )}

        {audioError && (
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
            <AlertCircle className="h-3 w-3 shrink-0" />
            <span>{audioError}</span>
          </div>
        )}

        {canViewTranscript && showTranscript && transcript.trim() && (
          <div className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-2.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/85 dark:text-slate-200">
            {transcript.split('\n').map((line, lIdx) => {
              const clean = line.trim();
              if (!clean) return null;
              const speakerMatch = clean.match(/^([A-Za-zÀ-ỹ0-9 ._-]{1,24}:)\s*(.+)$/);
              if (speakerMatch) {
                return (
                  <p key={lIdx} className="leading-relaxed">
                    <strong className="mr-1.5 font-extrabold text-teal-700 dark:text-teal-300">
                      {speakerMatch[1]}
                    </strong>
                    <span>{speakerMatch[2]}</span>
                  </p>
                );
              }
              return (
                <p key={lIdx} className="leading-relaxed">
                  {clean}
                </p>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`listening-audio-player-box hnue-glass-surface my-2 overflow-hidden rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/85 via-white/95 to-sky-50/75 p-3.5 shadow-xs sm:p-4 dark:border-teal-800/60 dark:from-teal-950/50 dark:via-slate-900/95 dark:to-slate-950/90 ${className}`}
    >
      {audioElementNode}

      {/* Header row */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-emerald-600 text-white shadow-xs">
            <Headphones className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
              {title || 'Audio Listening'}
            </div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {isExamLocked
                ? 'Chế độ Thi thử • Khóa tua nhanh'
                : 'Chế độ Ôn tập • Tua & xem Transcript tự do'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canResumePrompt && (
            <span className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 tabular-nums dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200">
              Nghe tiếp từ {formatAudioClock(currentTime)}
            </span>
          )}
          {hasPlayLimit ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                isExhausted
                  ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              <Lock className="h-3 w-3" />
              Lượt nghe: {Math.min(playsUsed, maxPlays)}/{maxPlays}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-700 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
              ∞ Nghe tự do
            </span>
          )}
        </div>
      </div>

      {/* Main Controls */}
      {!audioUrl ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            Chưa có file âm thanh (.mp3) cho đoạn hội thoại này.
            {transcript.trim() ? ' Tác giả có thể tạo Audio Azure AI từ Transcript bên trong Trình soạn.' : ''}
          </span>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              type="button"
              disabled={isExhausted}
              onClick={() => void handleTogglePlay()}
              className={`hnue-spring-btn inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold shadow-xs transition ${
                isExhausted
                  ? 'cursor-not-allowed bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  : 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white hover:from-teal-700 hover:to-emerald-700'
              }`}
            >
              {isBuffering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
              <span>
                {isExhausted
                  ? `Hết ${maxPlays}/${maxPlays} lượt`
                  : isPlaying
                    ? 'Tạm dừng'
                    : canResumePrompt
                      ? `Nghe tiếp từ ${formatAudioClock(currentTime)}`
                      : isTrackInProgress
                        ? 'Tiếp tục'
                        : playsUsed > 0 && isExamLocked
                          ? `Nghe lại (${playsUsed}/${maxPlays})`
                          : 'Nghe bài'}
              </span>
            </button>

            {canSeek && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleSeekTo(currentTime - 5)}
                  title="Tua lùi 5 giây"
                  className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  5s
                </button>
                <button
                  type="button"
                  onClick={() => handleSeekTo(currentTime + 5)}
                  title="Tua tới 5 giây"
                  className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  5s
                  <RotateCw className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* Progress bar */}
            <div className="flex min-w-[160px] flex-1 items-center gap-2">
              <span className="w-10 shrink-0 font-mono text-[11px] font-bold text-slate-600 tabular-nums dark:text-slate-300">
                {formatAudioClock(currentTime)}
              </span>

              <div className="relative flex flex-1 items-center">
                {canSeek ? (
                  <input
                    type="range"
                    min={0}
                    max={duration > 0 ? duration : 100}
                    step={0.25}
                    value={duration > 0 ? currentTime : 0}
                    onChange={(e) => handleSeekTo(Number(e.target.value))}
                    aria-label="Thanh tiến trình bài nghe"
                    className="h-2 w-full cursor-pointer accent-teal-600"
                  />
                ) : (
                  <div
                    title="Chế độ Thi thử: không cho phép tua nhanh"
                    className="relative h-2 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800"
                  >
                    <div
                      style={{ width: `${progressPct}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-[width] duration-150"
                    />
                  </div>
                )}
              </div>

              <span className="w-10 shrink-0 text-right font-mono text-[11px] font-bold text-slate-500 tabular-nums dark:text-slate-400">
                {duration > 0 ? formatAudioClock(duration) : '--:--'}
              </span>
            </div>

            {/* Speed & mute */}
            <div className="flex items-center gap-1">
              <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white/90 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                {SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackRate(spd)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                      playbackRate === spd
                        ? 'bg-teal-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    {spd === 1 ? '1.0x' : `${spd}x`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setMuted((v) => !v)}
                aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {audioError && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{audioError}</span>
            </div>
          )}
        </div>
      )}

      {/* Transcript footer */}
      {transcript.trim() && (
        <div className="mt-3 border-t border-teal-200/60 pt-2.5 dark:border-teal-800/50">
          {canViewTranscript ? (
            <>
              <button
                type="button"
                onClick={() => setShowTranscript((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-white/90 px-3 py-1.5 text-xs font-bold text-teal-800 transition hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/60"
              >
                <FileText className="h-3.5 w-3.5" />
                {showTranscript ? 'Ẩn Transcript đối chiếu' : 'Xem Transcript đối chiếu'}
                {showTranscript ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showTranscript && (
                <div className="mt-2.5 max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/85 dark:text-slate-200">
                  {transcript.split('\n').map((line, lIdx) => {
                    const clean = line.trim();
                    if (!clean) return null;
                    const speakerMatch = clean.match(/^([A-Za-zÀ-ỹ0-9 ._-]{1,24}:)\s*(.+)$/);
                    if (speakerMatch) {
                      return (
                        <p key={lIdx} className="leading-relaxed">
                          <strong className="mr-1.5 font-extrabold text-teal-700 dark:text-teal-300">
                            {speakerMatch[1]}
                          </strong>
                          <span>{speakerMatch[2]}</span>
                        </p>
                      );
                    }
                    return (
                      <p key={lIdx} className="leading-relaxed">
                        {clean}
                      </p>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Transcript sẽ tự động mở khóa sau khi nộp bài (Chế độ Thi thử).</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
