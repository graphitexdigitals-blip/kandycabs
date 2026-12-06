import React, { useEffect, useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Linking, Keyboard, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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

  if (keyboardOpen) return null;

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

  return (
    <View
      style={[
        styles.footerBar,
        { paddingBottom: Math.max(insets.bottom, 12) },
      ]}
    >
      <TouchableOpacity
        style={styles.footerItem}
        onPress={handleWhatsApp}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel="WhatsApp"
      >
        <Ionicons name="logo-whatsapp" size={28} color="#25D366" />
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
        <Ionicons name="call" size={26} color="#4ade80" />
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
        <Ionicons name="headset" size={28} color="#60a5fa" />
        <Text style={styles.footerLabel} numberOfLines={1}>
          App Support
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#152232',
    borderTopWidth: 1,
    borderTopColor: '#24354a',
    paddingTop: 12,
    paddingHorizontal: 10,
  },
  footerItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  footerLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#ffffff',
    textAlign: 'center',
  },
  footerDivider: {
    width: 1,
    height: 32,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
});
