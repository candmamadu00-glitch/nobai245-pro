import { api } from './api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerAdminServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    return reg;
  } catch (err) {
    console.warn('[PWA/SW] Falha ao registrar Service Worker:', err);
    return null;
  }
}

export async function syncAdminWebPushSubscription(): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window) || !('PushManager' in window)) {
      return false;
    }
    if (Notification.permission !== 'granted') return false;

    const token = localStorage.getItem('@bai245:admin_token');
    if (!token) return false;

    const reg = await registerAdminServiceWorker();
    if (!reg) return false;

    await navigator.serviceWorker.ready;

    const keyRes = await api.get<{ publicKey: string }>('/admin/push/vapid-public-key');
    const vapidPublicKey = keyRes.data?.publicKey;
    if (!vapidPublicKey) return false;

    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });
    }

    await api.post('/admin/push/subscribe', {
      subscription: subscription.toJSON(),
    });

    return true;
  } catch (err) {
    console.warn('[WebPush] Não foi possível sincronizar assinatura:', err);
    return false;
  }
}

export async function triggerTestAdminAlarm(): Promise<{ sent: number; total: number }> {
  await syncAdminWebPushSubscription();
  const res = await api.post('/admin/push/test');
  return res.data;
}