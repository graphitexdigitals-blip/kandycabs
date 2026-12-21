import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { customerRealtimeTracker } from '../lib/realtime-client';

interface BannerNotification {
  id: string;
  title: string;
  body: string;
  category?: string;
  data?: Record<string, any>;
}

function getCategoryAccent(category?: string): { bg: string; icon: string } {
  switch (category) {
    case 'TRIP_ASSIGNED':
      return { bg: '#2563eb', icon: 'car' };
    case 'TRIP_STARTED':
      return { bg: '#f0750f', icon: 'navigate' };
    case 'TRIP_ENDED':
      return { bg: '#059669', icon: 'checkmark-circle' };
    case 'TRIP_CANCELLED':
      return { bg: '#dc2626', icon: 'close-circle' };
    default:
      return { bg: '#f0750f', icon: 'notifications' };
  }
}

export function InAppNotificationBanner() {
  const router = useRouter();
  const [banner, setBanner] = useState<BannerNotification | null>(null);
  const slideAnim = useRef(new Animated.Value(-140)).current;
  const hideTimerRef = useRef<any>(null);
  const lastShownRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });

  const hideBanner = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    Animated.timing(slideAnim, {
      toValue: -140,
      duration: 220,
      useNativeDriver: true,
    }).start(() => {
      setBanner(null);
    });
  };

  const showBanner = (item: BannerNotification) => {
    const dedupeKey = `${item.title}|${item.body}`;
    const now = Date.now();
    if (lastShownRef.current.key === dedupeKey && now - lastShownRef.current.ts < 4000) {
      return;
    }
    lastShownRef.current = { key: dedupeKey, ts: now };

    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
    }

    setBanner(item);
    try {
      Vibration.vibrate(200);
    } catch {}

    slideAnim.setValue(-140);
    Animated.spring(slideAnim, {
      toValue: 0,
      useNativeDriver: true,
      bounciness: 6,
    }).start();

    hideTimerRef.current = setTimeout(() => {
      hideBanner();
    }, 6000);
  };

  useEffect(() => {
    const unsub = customerRealtimeTracker.on('PUSH_NOTIFICATION', (payload: any) => {
      if (!payload?.title && !payload?.body) return;
      showBanner({
        id: payload.id || String(Date.now()),
        title: String(payload.title || 'Kandy Cabs Update'),
        body: String(payload.body || ''),
        category: payload.category,
        data: payload.data || {},
      });
    });

    return () => {
      unsub();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (!banner) return null;

  const accent = getCategoryAccent(banner.category);

  const handlePress = () => {
    hideBanner();
    router.push('/my-bookings');
  };

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          transform: [{ translateY: slideAnim }],
        },
      ]}
      pointerEvents="box-none"
    >
      <TouchableOpacity activeOpacity={0.92} onPress={handlePress} style={styles.card}>
        <View style={[styles.iconBox, { backgroundColor: accent.bg }]}>
          <Ionicons name={accent.icon as any} size={20} color="#ffffff" />
        </View>
        <View style={styles.textWrap}>
          <Text style={styles.title} numberOfLines={1}>
            {banner.title}
          </Text>
          {banner.body ? (
            <Text style={styles.body} numberOfLines={2}>
              {banner.body}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          onPress={hideBanner}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={18} color="#94a3b8" />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    top: Platform.OS === 'android' ? 38 : 54,
    left: 14,
    right: 14,
    zIndex: 99999,
    elevation: 24,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#162636',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#334155',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 14,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  body: {
    color: '#cbd5e1',
    fontSize: 12,
    lineHeight: 16,
  },
  closeBtn: {
    paddingLeft: 8,
  },
});
