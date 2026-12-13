import React, { useEffect, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Linking, Keyboard, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const FLOATING_FOOTER_HEIGHT = 60;

const WHATSAPP_NUMBER = '919008890090';
const HELPLINE_PHONE = '+919900887777';
const TECH_SUPPORT_PHONE = '+919187336058';

export function FloatingCallAssistant() {
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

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

  const handleWhatsApp = () => {
    const msg = encodeURIComponent(
      'Hello Kandy Cabs! 🚖 Need assistance with booking / trip support.'
    );
    Linking.openURL(`https://wa.me/${WHATSAPP_NUMBER}?text=${msg}`).catch(() => {});
  };

  const handleCall = () => {
    Linking.openURL(`tel:${HELPLINE_PHONE}`).catch(() => {});
  };

  const handleCallAppSupport = () => {
    Linking.openURL(`tel:${TECH_SUPPORT_PHONE}`).catch(() => {});
  };

  const bottomPad = Platform.OS === 'android' ? 8 : Math.max(insets.bottom, 10);

  return (
    <View
      pointerEvents={keyboardOpen ? 'none' : 'auto'}
      style={[
        styles.footerBar,
        {
          height: FLOATING_FOOTER_HEIGHT + bottomPad,
          paddingBottom: bottomPad,
          opacity: keyboardOpen ? 0 : 1,
          transform: [{ translateY: keyboardOpen ? 140 : 0 }],
        },
      ]}
    >
      <TouchableOpacity
        style={styles.footerItem}
        onPress={handleWhatsApp}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel="WhatsApp"
      >
        <Ionicons name="logo-whatsapp" size={24} color="#25D366" />
        <Text style={styles.footerLabel} numberOfLines={1}>
          WhatsApp
        </Text>
      </TouchableOpacity>

      <View style={styles.footerDivider} />

      <TouchableOpacity
        style={styles.footerItem}
        onPress={handleCall}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel="Call"
      >
        <Ionicons name="call" size={23} color="#4ade80" />
        <Text style={styles.footerLabel} numberOfLines={1}>
          Call
        </Text>
      </TouchableOpacity>

      <View style={styles.footerDivider} />

      <TouchableOpacity
        style={styles.footerItem}
        onPress={handleCallAppSupport}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel="App Support"
      >
        <Ionicons name="headset" size={24} color="#60a5fa" />
        <Text style={styles.footerLabel} numberOfLines={1}>
          App Support
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  footerBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
    elevation: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#152232',
    borderTopWidth: 1,
    borderTopColor: '#24354a',
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  footerItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  footerLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#ffffff',
    textAlign: 'center',
    letterSpacing: 0.1,
  },
  footerDivider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
});
