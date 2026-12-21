import { Platform } from 'react-native';
import { driverApiClient, driverTokenStorage } from './api';

let Notifications: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  Notifications = require('expo-notifications');
} catch {
  Notifications = null;
}

let handlerConfigured = false;
let lastRegisteredToken: string | null = null;

export function configureDriverNotificationHandler() {
  if (handlerConfigured || !Notifications) return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  } catch (err) {
    console.warn('[DriverPush] Failed to set notification handler:', err);
  }
}

export async function setupDriverNotificationChannels() {
  if (!Notifications || Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync('driver-trips', {
      name: 'Ride Dispatches & Trip Updates',
      importance: Notifications.AndroidImportance?.MAX ?? 5,
      vibrationPattern: [0, 300, 200, 300],
      lightColor: '#FA4F01',
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
    await Notifications.setNotificationChannelAsync('kyc-alerts', {
      name: 'KYC & Document Alerts',
      importance: Notifications.AndroidImportance?.HIGH ?? 4,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#f59e0b',
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
  } catch (err) {
    console.warn('[DriverPush] Failed to configure Android channels:', err);
  }
}

export async function registerDriverPushToken(): Promise<string | null> {
  if (!Notifications) return null;
  try {
    const authToken = await driverTokenStorage.getToken();
    if (!authToken) return null;

    configureDriverNotificationHandler();
    await setupDriverNotificationChannels();

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      return null;
    }

    let pushToken: string | null = null;
    try {
      // Native FCM device token on Android (works directly with firebase-admin FCM HTTP v1)
      const deviceToken = await Notifications.getDevicePushTokenAsync();
      if (deviceToken?.data && typeof deviceToken.data === 'string') {
        pushToken = deviceToken.data;
      }
    } catch {
      // Fallback to Expo Push token if running inside Expo Go
      try {
        const expoToken = await Notifications.getExpoPushTokenAsync();
        if (expoToken?.data && typeof expoToken.data === 'string') {
          pushToken = expoToken.data;
        }
      } catch {}
    }

    if (!pushToken) return null;
    if (pushToken === lastRegisteredToken) return pushToken;

    await driverApiClient.fetch('/api/driver/push-token', {
      method: 'POST',
      body: JSON.stringify({ token: pushToken }),
    });
    lastRegisteredToken = pushToken;
    return pushToken;
  } catch (err: any) {
    console.warn('[DriverPush] Token registration skipped:', err?.message || err);
    return null;
  }
}

export function addDriverNotificationResponseListener(
  onTap: (data: Record<string, any>) => void
): () => void {
  if (!Notifications || typeof Notifications.addNotificationResponseReceivedListener !== 'function') {
    return () => {};
  }
  const sub = Notifications.addNotificationResponseReceivedListener((response: any) => {
    const data = response?.notification?.request?.content?.data || {};
    onTap(data);
  });
  return () => {
    try {
      sub?.remove?.();
    } catch {}
  };
}
