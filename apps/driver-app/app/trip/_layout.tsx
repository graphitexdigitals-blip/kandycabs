import React, { useCallback } from 'react';
import { View, StatusBar, Platform } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FloatingCallAssistant, FLOATING_FOOTER_HEIGHT } from '../../components/FloatingCallAssistant';

export default function TripLayout() {
  const insets = useSafeAreaInsets();
  const reservedBottom = FLOATING_FOOTER_HEIGHT + (Platform.OS === 'android' ? 8 : Math.max(insets.bottom, 10));

  useFocusEffect(
    useCallback(() => {
      StatusBar.setBarStyle('dark-content', false);
      if (Platform.OS === 'android') {
        StatusBar.setBackgroundColor('#ffffff', false);
        StatusBar.setTranslucent(false);
      }
    }, [])
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#ffffff' }}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />
      <View style={{ flex: 1, paddingBottom: reservedBottom }}>
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'none',
            contentStyle: { backgroundColor: '#ffffff' },
          }}
        >
          <Stack.Screen name="inspection" />
          <Stack.Screen name="en-route" />
          <Stack.Screen name="odometer" />
          <Stack.Screen name="start" />
          <Stack.Screen name="active" />
          <Stack.Screen name="complete" />
        </Stack>
      </View>
      <FloatingCallAssistant />
    </View>
  );
}
