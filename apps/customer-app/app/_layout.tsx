import '../polyfills';
import '@kandy-cabs/shared';
import '../lib/i18n';
import React, { useEffect, useState } from 'react';
import { AppState, LogBox, StatusBar, View, Text, TextInput } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { GlobalTripReviewWatcher } from '../components/GlobalTripReviewWatcher';
import { InAppNotificationBanner } from '../components/InAppNotificationBanner';
import { customerApiClient, customerTokenStorage } from '../lib/api';
import {
  registerCustomerPushToken,
  addCustomerNotificationResponseListener,
} from '../lib/push-notifications';
import { APP_FONT, resolveRobotoStyle } from '../constants/typography';

// Enforce locked bundled Roboto ('KandyRoboto-*') so OEM phone themes/fonts never override app typography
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

  if ((TextInput as any).defaultProps == null) (TextInput as any).defaultProps = {};
  (TextInput as any).defaultProps.style = [{ fontFamily: APP_FONT }, (TextInput as any).defaultProps.style];

  patchRobotoRender(Text);
  patchRobotoRender(TextInput);
} catch (_) {}

// Keep splash screen visible until custom Roboto fonts are loaded
SplashScreen.preventAutoHideAsync().catch(() => {});

// Suppress development yellow box overlays
LogBox.ignoreAllLogs(true);

export default function RootLayout() {
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);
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
    let mounted = true;
    const resolveInitialRoute = async () => {
      try {
        const token = await customerTokenStorage.getTokenAsync();
        if (!token) {
          if (mounted) router.replace('/login');
          return;
        }
        const cachedUser = await customerTokenStorage.getUserAsync();
        if (cachedUser) {
          if (mounted) router.replace('/');
          return;
        }
        // Token exists without cached user -> quick verify with timeout
        try {
          const res: any = await Promise.race([
            customerApiClient.fetch('/api/auth/me'),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
          ]);
          if (res?.user) {
            customerTokenStorage.setUser(res.user);
            if (mounted) router.replace('/');
            return;
          }
        } catch {
          // Fall through to login if unverified
        }
        customerTokenStorage.removeToken();
        if (mounted) router.replace('/login');
      } finally {
        if (mounted) setAuthReady(true);
      }
    };
    resolveInitialRoute();
    return () => {
      mounted = false;
    };
  }, [router]);

  useEffect(() => {
    if (!authReady) return;
    registerCustomerPushToken().catch(() => {});

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        registerCustomerPushToken().catch(() => {});
      }
    });

    const unsubTap = addCustomerNotificationResponseListener(() => {
      router.push('/my-bookings');
    });

    return () => {
      appSub.remove();
      unsubTap();
    };
  }, [authReady, router]);

  useEffect(() => {
    if ((!fontsLoaded && !fontError) || !authReady) return;
    const timer = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 80);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError, authReady]);

  return (
    <View style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      <StatusBar barStyle="light-content" backgroundColor="#162636" />
      <Stack
        initialRouteName="login"
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#f8fafc' },
        }}
      >
        <Stack.Screen name="login" />
        <Stack.Screen name="index" />
        <Stack.Screen name="select-trip-type" />
        <Stack.Screen name="trip-details" />
        <Stack.Screen name="select-cab" />
        <Stack.Screen name="additional-details" />
        <Stack.Screen name="booking/index" />
        <Stack.Screen name="my-bookings" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="support" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="dashboard" />
        <Stack.Screen name="terms" />
        <Stack.Screen name="+not-found" />
      </Stack>
      <GlobalTripReviewWatcher />
      <InAppNotificationBanner />
    </View>
  );
}
