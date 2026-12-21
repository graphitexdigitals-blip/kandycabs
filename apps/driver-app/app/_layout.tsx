import '../polyfills';

// Patch global Response to prevent whatwg-fetch RangeError on status 0
if (typeof global !== 'undefined' && (global as any).Response) {
  const OrigResponse = (global as any).Response;
  try {
    new OrigResponse(null, { status: 0 });
  } catch (_) {
    const SafeResponse = function (this: any, body?: any, init?: any) {
      if (init && typeof init.status === 'number' && (init.status < 200 || init.status > 599)) {
        init = {
          ...init,
          status: init.status === 0 ? 503 : Math.min(Math.max(init.status, 200), 599),
          statusText: init.statusText || (init.status === 0 ? 'Network Error' : 'Unknown'),
        };
      }
      return new OrigResponse(body, init);
    };
    SafeResponse.prototype = OrigResponse.prototype;
    Object.assign(SafeResponse, OrigResponse);
    try {
      (global as any).Response = SafeResponse;
    } catch (_) {}
  }
}

import '@kandy-cabs/shared';
import React, { useEffect } from 'react';
import { LogBox, Platform, PermissionsAndroid, Text, TextInput, AppState } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import '../lib/location-tracker';
import '../lib/i18n';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { InAppNotificationBanner } from '../components/InAppNotificationBanner';
import { APP_FONT, resolveRobotoStyle } from '../constants/typography';
import { driverApiClient, driverTokenStorage } from '../lib/api';
import { driverRealtimeClient } from '../lib/realtime-client';
import {
  registerDriverPushToken,
  addDriverNotificationResponseListener,
} from '../lib/push-notifications';

// Enforce global Roboto font family so custom phone themes/fonts do not override app typography
function patchRobotoRender(Component: any) {
  if (Component && Component.render && !Component.render.__robotoPatched) {
    const origRender = Component.render;
    Component.render = function (...args: any[]) {
      const element = origRender.apply(this, args);
      if (element && element.props) {
        const resolved = resolveRobotoStyle(element.props.style);
        if (resolved) {
          return React.cloneElement(element, {
            style: [element.props.style, resolved],
          });
        }
      }
      return element;
    };
    Component.render.__robotoPatched = true;
  }
}

try {
  if ((Text as any).defaultProps == null) (Text as any).defaultProps = {};
  (Text as any).defaultProps.style = [{ fontFamily: APP_FONT }, (Text as any).defaultProps.style];

  patchRobotoRender(Text);
} catch (_) {}

// Keep splash screen visible until fonts are loaded
SplashScreen.preventAutoHideAsync().catch(() => {});

// Suppress development yellow box overlays so they do not block driver workflow
LogBox.ignoreAllLogs(true);

export default function RootLayout() {
  const router = useRouter();

  const [fontsLoaded, fontError] = useFonts({
    'KandyRoboto-Regular': require('../assets/fonts/Roboto-Regular.ttf'),
    'KandyRoboto-Medium': require('../assets/fonts/Roboto-Medium.ttf'),
    'KandyRoboto-Bold': require('../assets/fonts/Roboto-Bold.ttf'),
    'KandyRoboto-Black': require('../assets/fonts/Roboto-Black.ttf'),
    'Roboto-Regular': require('../assets/fonts/Roboto-Regular.ttf'),
    'Roboto-Medium': require('../assets/fonts/Roboto-Medium.ttf'),
    'Roboto-Bold': require('../assets/fonts/Roboto-Bold.ttf'),
    'Roboto-Black': require('../assets/fonts/Roboto-Black.ttf'),
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  // Request Notification permission immediately on app startup (Android 13+ / API 33+)
  useEffect(() => {
    (async () => {
      if (Platform.OS === 'android' && Platform.Version >= 33) {
        try {
          const hasNotif = await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
          );
          if (!hasNotif) {
            await PermissionsAndroid.request(
              PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
            );
          }
        } catch (err) {
          console.warn('[RootLayout] Error requesting notification permission:', err);
        }
      }
    })();
  }, []);

  // Handle deep links from notifications when app is launched or opened from background
  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url) return;
      const parsed = Linking.parse(url);
      if (
        parsed.path === 'notifications' ||
        parsed.queryParams?.section === 'notifications' ||
        url.includes('notifications')
      ) {
        setTimeout(() => {
          router.push('/notifications');
        }, 150);
      }
    };

    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => handleUrl(event.url));
    return () => sub.remove();
  }, [router]);

  // Global Driver App single-device session guard (Event-Driven via WebSocket):
  // Receives instant SESSION_TERMINATED push over WS (0 polling!), plus 1 check on app foreground resume.
  useEffect(() => {
    let inFlight = false;
    const verifyDriverSession = async () => {
      if (inFlight) return;
      try {
        const token = await driverTokenStorage.getToken();
        if (!token) return;
        inFlight = true;
        await driverApiClient.fetch('/api/auth/me?app=driver', { timeoutMs: 10000 } as any);
      } catch {
        // ResilientDriverApiClient handles SESSION_TERMINATED / 401 -> clears token + redirects to /login
      } finally {
        inFlight = false;
      }
    };

    const unsubTerminated = driverRealtimeClient.on('SESSION_TERMINATED', async () => {
      await driverApiClient.removeToken();
      router.replace('/login');
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        driverRealtimeClient.start();
        verifyDriverSession();
        registerDriverPushToken().catch(() => {});
      }
    });

    // Register FCM / Expo push token on startup if already logged in
    registerDriverPushToken().catch(() => {});

    // Handle tapping on a system push notification
    const unsubNotifTap = addDriverNotificationResponseListener((data) => {
      if (data?.category === 'KYC_UPDATE' || data?.category === 'DOC_EXPIRY') {
        router.push('/documents');
      } else {
        router.push('/dashboard');
      }
    });

    return () => {
      unsubTerminated();
      unsubNotifTap();
      appStateSub.remove();
    };
  }, [router]);

  const isLoaded = fontsLoaded || !!fontError;

  useEffect(() => {
    if (isLoaded) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [isLoaded]);

  if (!isLoaded) {
    return null;
  }

  return (
    <ErrorBoundary>
      <Stack initialRouteName="index" screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#ffffff' } }}>
        <Stack.Screen name="index" options={{ contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="login" options={{ title: 'Driver Sign In', contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="onboarding" options={{ title: 'Driver Onboarding', contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="dashboard" options={{ title: 'Driver Dashboard', contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="documents" options={{ title: 'Driver Documents', contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="payout-details" options={{ title: 'Settlement & Bank Details', contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="wallet" options={{ title: 'Driver Wallet', contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications', contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="terms" options={{ title: 'Terms & Conditions', contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="trip" options={{ contentStyle: { backgroundColor: '#ffffff' } }} />
        <Stack.Screen name="+not-found" options={{ contentStyle: { backgroundColor: '#ffffff' } }} />
      </Stack>
      <InAppNotificationBanner />
    </ErrorBoundary>
  );
}
