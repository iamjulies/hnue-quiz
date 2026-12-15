const NOTIFY_SOUND_KEY = 'hnue-notify-sound';
const NOTIFY_PUSH_KEY = 'hnue-notify-push';
export const NOTIFICATIONS_SYNCED_EVENT = 'hnue-notifications-synced';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export function isNotifySoundEnabled(): boolean {
  try {
    return localStorage.getItem(NOTIFY_SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setNotifySoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIFY_SOUND_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function isBrowserPushEnabled(): boolean {
  try {
    return localStorage.getItem(NOTIFY_PUSH_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setBrowserPushEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIFY_PUSH_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      setBrowserPushEnabled(true);
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

/**
 * Plays a gentle 2-note chime (~200ms) using Web Audio API.
 * Respects user preference in localStorage and fails silently if blocked.
 */
export function playNotificationChime(): void {
  if (!isNotifySoundEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: now, duration: 0.09, peak: 0.065 }, // A5
      { freq: 1174.66, start: now + 0.085, duration: 0.13, peak: 0.055 }, // D6
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, note.start);

      gain.gain.setValueAtTime(0.0001, note.start);
      gain.gain.exponentialRampToValueAtTime(note.peak, note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, note.start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(note.start);
      osc.stop(note.start + note.duration + 0.01);
    }
  } catch {
    // ignore audio errors
  }
}

export interface BrowserNotificationOptions {
  title: string;
  body: string;
  tag?: string;
  onClick?: () => void;
}

/**
 * Shows a native OS/browser notification only when the tab is in background,
 * Notification permission is granted, and user has push alerts enabled.
 */
export function showBrowserNotification(options: BrowserNotificationOptions): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (typeof document !== 'undefined' && !document.hidden) return;
  if (Notification.permission !== 'granted' || !isBrowserPushEnabled()) return;

  try {
    const icon = `${import.meta.env.BASE_URL}pwa-192x192.png`;
    const notif = new Notification(options.title, {
      body: options.body,
      icon,
      tag: options.tag,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus errors
      }
      notif.close();
      options.onClick?.();
    };
  } catch {
    // ignore Notification constructor errors
  }
}
