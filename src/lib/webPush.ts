import { setBrowserPushEnabled } from './notifyAlert';
import { supabase } from './supabase';

const DEFAULT_VAPID_PUBLIC_KEY =
  'BHLZTolgqgokO0Tbev13SBsnVLVLCzUZ3gKuTFDLU5KIjLi-Q_A-gHyhgrMvzZOBSbyUzvFWF2yKt5co2gKgLt4';

export type WebPushStatus =
  | 'enabled'
  | 'disabled'
  | 'denied'
  | 'ios_install_required'
  | 'unsupported'
  | 'missing_vapid';

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  return Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

export function isIosSafariNotStandalone(): boolean {
  return isIosDevice() && !isStandalonePwa();
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getWebPushStatus(): Promise<WebPushStatus> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIosSafariNotStandalone()) return 'ios_install_required';
  if (
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return 'unsupported';
  }
  const vapidKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY || DEFAULT_VAPID_PUBLIC_KEY).trim();
  if (!vapidKey) return 'missing_vapid';
  if (Notification.permission === 'denied') return 'denied';

  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (Notification.permission === 'granted' && sub) {
      return 'enabled';
    }
    return 'disabled';
  } catch {
    return 'disabled';
  }
}

export async function enableWebPush(userId: string): Promise<WebPushStatus> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIosSafariNotStandalone()) return 'ios_install_required';
  if (
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return 'unsupported';
  }

  const vapidKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY || DEFAULT_VAPID_PUBLIC_KEY).trim();
  if (!vapidKey) return 'missing_vapid';
  if (Notification.permission === 'denied') return 'denied';

  const perm =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();

  if (perm === 'denied') return 'denied';
  if (perm !== 'granted') return 'disabled';

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error('Không lấy được thông tin khóa PushSubscription từ trình duyệt.');
  }

  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: sub.endpoint,
      p256dh,
      auth,
      user_agent: navigator.userAgent.slice(0, 300),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' },
  );

  if (error) throw error;
  setBrowserPushEnabled(true);
  return 'enabled';
}

export async function disableWebPush(userId?: string): Promise<WebPushStatus> {
  setBrowserPushEnabled(false);
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return 'disabled';
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe();
      if (userId && endpoint) {
        await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', userId)
          .eq('endpoint', endpoint);
      }
    }
  } catch {
    // ignore unsubscribe errors
  }

  return getWebPushStatus();
}
