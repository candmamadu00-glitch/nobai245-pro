import fs from 'fs';
import path from 'path';
import webpush from 'web-push';

interface StoredPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  adminId?: string;
  userAgent?: string;
  updatedAt: string;
}

interface VapidConfig {
  publicKey: string;
  privateKey: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAPID_FILE = path.join(DATA_DIR, 'vapid-keys.json');
const SUBS_FILE = path.join(DATA_DIR, 'admin-push-subscriptions.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getOrCreateVapidKeys(): VapidConfig {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
    };
  }

  ensureDataDir();
  if (fs.existsSync(VAPID_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
      if (parsed?.publicKey && parsed?.privateKey) {
        return parsed;
      }
    } catch {}
  }

  const generated = webpush.generateVAPIDKeys();
  fs.writeFileSync(VAPID_FILE, JSON.stringify(generated, null, 2), 'utf8');
  return generated;
}

const vapidKeys = getOrCreateVapidKeys();
webpush.setVapidDetails(
  'mailto:operacoes@nobai245.com',
  vapidKeys.publicKey,
  vapidKeys.privateKey
);

function readSubscriptions(): StoredPushSubscription[] {
  ensureDataDir();
  if (!fs.existsSync(SUBS_FILE)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeSubscriptions(list: StoredPushSubscription[]) {
  ensureDataDir();
  fs.writeFileSync(SUBS_FILE, JSON.stringify(list, null, 2), 'utf8');
}

export function getAdminVapidPublicKey(): string {
  return vapidKeys.publicKey;
}

export function saveAdminPushSubscription(
  subscription: any,
  adminId?: string,
  userAgent?: string
) {
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    throw new Error('Assinatura Push inválida.');
  }

  const list = readSubscriptions().filter((s) => s.endpoint !== subscription.endpoint);
  list.push({
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime ?? null,
    keys: {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    adminId,
    userAgent,
    updatedAt: new Date().toISOString(),
  });

  writeSubscriptions(list);
  return list.length;
}

export function removeAdminPushSubscription(endpoint: string) {
  if (!endpoint) return;
  const list = readSubscriptions().filter((s) => s.endpoint !== endpoint);
  writeSubscriptions(list);
}

export async function sendAdminWebPush(payload: {
  title: string;
  body: string;
  route?: string;
  tag?: string;
  urgent?: boolean;
}) {
  const subs = readSubscriptions();
  if (subs.length === 0) return { sent: 0, total: 0 };

  const message = JSON.stringify({
    title: payload.title,
    body: payload.body,
    route: payload.route || '/',
    tag: payload.tag || `nobai-alert-${Date.now()}`,
    urgent: Boolean(payload.urgent),
    timestamp: Date.now(),
  });

  const validSubs: StoredPushSubscription[] = [];
  let sentCount = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          message,
          {
            TTL: 86400,
            urgency: payload.urgent ? 'high' : 'normal',
          }
        );
        validSubs.push(sub);
        sentCount++;
      } catch (err: any) {
        const statusCode = err?.statusCode;
        if (statusCode !== 404 && statusCode !== 410) {
          validSubs.push(sub);
        }
      }
    })
  );

  if (validSubs.length !== subs.length) {
    writeSubscriptions(validSubs);
  }

  return { sent: sentCount, total: validSubs.length };
}