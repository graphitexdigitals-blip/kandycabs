import fs from 'fs';
import { prisma } from '@kandy-cabs/db';
import { RealtimeEvents } from '@/lib/realtime-events';

interface PushNotificationPayload {
  to: string | string[];
  title: string;
  body: string;
  data?: Record<string, any>;
  sound?: 'default' | null;
  priority?: 'default' | 'normal' | 'high';
  channelId?: string;
}

export type NotificationCategory =
  | 'DISPATCH'
  | 'PHONE_RELEASED'
  | 'TRIP_REMINDER'
  | 'ADMIN_UPDATE'
  | 'TRIP_CANCELLED'
  | 'KYC_UPDATE'
  | 'DOC_EXPIRY'
  | 'TRIP_ASSIGNED'
  | 'TRIP_STARTED'
  | 'TRIP_ENDED';

let firebaseMessagingInstance: any = null;
let firebaseInitAttempted = false;

function getFirebaseMessaging(): any | null {
  if (firebaseInitAttempted) {
    return firebaseMessagingInstance;
  }
  firebaseInitAttempted = true;

  try {
    let serviceAccount: any = null;
    const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
    const jsonPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();

    if (rawJson && rawJson.startsWith('{')) {
      serviceAccount = JSON.parse(rawJson);
    } else if (jsonPath && fs.existsSync(jsonPath)) {
      serviceAccount = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    }

    if (!serviceAccount) {
      return null;
    }

    // Modular firebase-admin v13+ API (firebase-admin/app + firebase-admin/messaging)
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { initializeApp, getApps, cert } = require('firebase-admin/app');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getMessaging } = require('firebase-admin/messaging');

    const apps = getApps();
    const app = apps.length > 0 ? apps[0] : initializeApp({ credential: cert(serviceAccount) });
    firebaseMessagingInstance = getMessaging(app);
    return firebaseMessagingInstance;
  } catch (err: any) {
    console.warn('[FCM] Initialization skipped:', err?.message || err);
    return null;
  }
}

function stringifyDataValues(data?: Record<string, any>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!data) return out;
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined || v === null) continue;
    out[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  return out;
}

/**
 * Universal Cloud Push Notification dispatcher
 * - Native FCM HTTP v1 via firebase-admin (preferred for Android APKs)
 * - Expo Push API (for ExponentPushToken[...] tokens)
 */
export async function sendCloudPushNotification(
  payload: PushNotificationPayload
): Promise<{ success: boolean; result?: any; error?: string }> {
  const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];
  const validTokens = recipients.filter((t) => typeof t === 'string' && t.trim().length > 0);

  if (validTokens.length === 0) {
    return { success: false, error: 'No valid push tokens provided' };
  }

  const expoTokens = validTokens.filter(
    (t) => t.startsWith('ExponentPushToken[') || t.startsWith('ExpoPushToken[')
  );
  const fcmTokens = validTokens.filter(
    (t) => !t.startsWith('ExponentPushToken[') && !t.startsWith('ExpoPushToken[')
  );

  const results: any[] = [];

  // 1. Dispatch via Expo Push Service
  if (expoTokens.length > 0) {
    try {
      const messages = expoTokens.map((token) => ({
        to: token,
        sound: payload.sound === null ? undefined : payload.sound || 'default',
        title: payload.title,
        body: payload.body,
        data: payload.data || {},
        priority: payload.priority || 'high',
        channelId: payload.channelId || 'kandy-alerts',
      }));

      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
      });

      const resData = await res.json().catch(() => ({}));
      results.push({ service: 'expo', data: resData });
    } catch (err: any) {
      console.error('[CloudPush] Expo push failed:', err?.message || err);
    }
  }

  // 2. Dispatch via Native FCM HTTP v1 (firebase-admin)
  if (fcmTokens.length > 0) {
    const messaging = getFirebaseMessaging();
    if (messaging) {
      const dataStrings = stringifyDataValues(payload.data);
      const channelId = payload.channelId || 'kandy-alerts';

      await Promise.all(
        fcmTokens.map(async (token) => {
          try {
            const messageId = await messaging.send({
              token,
              notification: {
                title: payload.title,
                body: payload.body,
              },
              data: dataStrings,
              android: {
                priority: 'high',
                notification: {
                  channelId,
                  sound: payload.sound === null ? undefined : 'default',
                  defaultVibrateTimings: true,
                },
              },
              apns: {
                payload: {
                  aps: {
                    sound: payload.sound === null ? undefined : 'default',
                    'content-available': 1,
                  },
                },
              },
            });
            results.push({ service: 'fcm-v1', messageId });
          } catch (err: any) {
            console.error('[CloudPush] FCM v1 send failed:', err?.message || err);
          }
        })
      );
    }
  }

  return { success: results.length > 0, result: results };
}

/**
 * Send BOTH an instant WebSocket in-app pop-up banner AND a background FCM/Expo push to a driver.
 * Never throws so callers can fire-and-forget safely.
 */
export async function notifyDriver(params: {
  driverId: string;
  title: string;
  body: string;
  category: NotificationCategory;
  data?: Record<string, any>;
  channelId?: string;
}): Promise<void> {
  try {
    const eventPayload = {
      id: `drv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: params.title,
      body: params.body,
      category: params.category,
      data: params.data || {},
      createdAt: new Date().toISOString(),
    };

    // 1. Instant in-app pop-up over WebSocket (/ws)
    RealtimeEvents.emitToDriver(params.driverId, 'PUSH_NOTIFICATION', eventPayload);

    // 2. Background / lock-screen push via FCM v1 / Expo Push
    const driver = await prisma.driver.findUnique({
      where: { id: params.driverId },
      select: { pushToken: true },
    });
    if (driver?.pushToken) {
      await sendCloudPushNotification({
        to: driver.pushToken,
        title: params.title,
        body: params.body,
        channelId: params.channelId || 'driver-trips',
        data: {
          category: params.category,
          ...(params.data || {}),
        },
      });
    }
  } catch (err: any) {
    console.warn('[notifyDriver] Failed:', err?.message || err);
  }
}

/**
 * Send BOTH an instant WebSocket in-app pop-up banner AND a background FCM/Expo push to a customer.
 * Never throws so callers can fire-and-forget safely.
 */
export async function notifyCustomer(params: {
  customerId?: string | null;
  userId?: string | null;
  title: string;
  body: string;
  category: NotificationCategory;
  data?: Record<string, any>;
  channelId?: string;
}): Promise<void> {
  try {
    let resolvedUserId = params.userId || null;
    let pushToken: string | null = null;

    if (params.customerId) {
      const cust = await prisma.customer.findUnique({
        where: { id: params.customerId },
        select: { userId: true, pushToken: true },
      });
      if (cust) {
        resolvedUserId = resolvedUserId || cust.userId;
        pushToken = cust.pushToken || null;
      }
    } else if (resolvedUserId) {
      const cust = await prisma.customer.findUnique({
        where: { userId: resolvedUserId },
        select: { pushToken: true },
      });
      pushToken = cust?.pushToken || null;
    }

    const eventPayload = {
      id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: params.title,
      body: params.body,
      category: params.category,
      data: params.data || {},
      createdAt: new Date().toISOString(),
    };

    // 1. Instant in-app pop-up over WebSocket (/ws)
    if (resolvedUserId) {
      RealtimeEvents.emitToCustomer(resolvedUserId, 'PUSH_NOTIFICATION', eventPayload);
    }

    // 2. Background / lock-screen push via FCM v1 / Expo Push
    if (pushToken) {
      await sendCloudPushNotification({
        to: pushToken,
        title: params.title,
        body: params.body,
        channelId: params.channelId || 'customer-rides',
        data: {
          category: params.category,
          ...(params.data || {}),
        },
      });
    }
  } catch (err: any) {
    console.warn('[notifyCustomer] Failed:', err?.message || err);
  }
}
