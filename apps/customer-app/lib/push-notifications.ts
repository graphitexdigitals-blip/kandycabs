import { Platform, PermissionsAndroid } from 'react-native';
import { customerApiClient, customerTokenStorage } from './api';

let Notifications: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  Notifications = require('expo-notifications');
} catch {
  Notifications = null;
}

let handlerConfigured = false;
let lastRegisteredToken: string | null = null;

export function configureCustomerNotificationHandler() {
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
    console.warn('[CustomerPush] Failed to set notification handler:', err);
  }
}

export async function setupCustomerNotificationChannels() {
  if (!Notifications || Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync('customer-rides', {
      name: 'Ride & Booking Updates',
      importance: Notifications.AndroidImportance?.MAX ?? 5,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#f0750f',
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
  } catch (err) {
    console.warn('[CustomerPush] Failed to configure Android channels:', err);
  }
}

export async function registerCustomerPushToken(): Promise<string | null> {
  if (!Notifications) return null;
  try {
    const authToken = await customerTokenStorage.getTokenAsync();
    if (!authToken) return null;

    if (Platform.OS === 'android' && Number(Platform.Version) >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
      try {
        const hasNotif = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (!hasNotif) {
          await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        }
      } catch {}
    }

    configureCustomerNotificationHandler();
    await setupCustomerNotificationChannels();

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
      const deviceToken = await Notifications.getDevicePushTokenAsync();
      if (deviceToken?.data && typeof deviceToken.data === 'string') {
        pushToken = deviceToken.data;
      }
    } catch {
      try {
        const expoToken = await Notifications.getExpoPushTokenAsync();
        if (expoToken?.data && typeof expoToken.data === 'string') {
          pushToken = expoToken.data;
        }
      } catch {}
    }

    if (!pushToken) return null;
    if (pushToken === lastRegisteredToken) return pushToken;

    await customerApiClient.fetch('/api/customer/push-token', {
      method: 'POST',
      body: JSON.stringify({ token: pushToken }),
    });
    lastRegisteredToken = pushToken;
    return pushToken;
  } catch (err: any) {
    console.warn('[CustomerPush] Token registration skipped:', err?.message || err);
    return null;
  }
}

export function addCustomerNotificationResponseListener(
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
