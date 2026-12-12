import React, { useCallback } from 'react';
import { View, StatusBar, Platform } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { FloatingCallAssistant } from '../../components/FloatingCallAssistant';

export default function TripLayout() {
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
      <FloatingCallAssistant />
    </View>
  );
}
