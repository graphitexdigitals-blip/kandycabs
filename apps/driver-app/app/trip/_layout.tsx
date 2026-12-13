import React, { useCallback, useEffect, useState } from 'react';
import { View, StatusBar, Platform, Keyboard } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FloatingCallAssistant, FLOATING_FOOTER_HEIGHT } from '../../components/FloatingCallAssistant';

export default function TripLayout() {
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const reservedBottom = FLOATING_FOOTER_HEIGHT + (Platform.OS === 'android' ? 8 : Math.max(insets.bottom, 10));

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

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
      <View style={{ flex: 1, paddingBottom: keyboardOpen ? 0 : reservedBottom }}>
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
