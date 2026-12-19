import '../polyfills';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, ActivityIndicator, Image, TouchableOpacity, StatusBar, SafeAreaView, Platform, PermissionsAndroid } from 'react-native';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { driverApiClient } from '../lib/api';
import { getActiveDriverRoute, clearActiveDriverRoute, isTripDestinationReached } from '../lib/tripState';
import { findBookingInStatusResponse } from '../lib/tripRequirements';

export default function DriverAppIndex() {
  const router = useRouter();
  const [networkError, setNetworkError] = useState(false);

  useEffect(() => {
    // Request notification permission immediately when app launches
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
        .then((hasPerm) => {
          if (!hasPerm) {
            PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
          }
        })
        .catch(() => {});
    }

    let isMounted = true;
    const timer = setTimeout(() => {
      if (isMounted) {
        checkDriverStatus();
      }
    }, 120);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, []);

  const checkDriverStatus = async () => {
    setNetworkError(false);

    try {
      // 1. Check if an authentication token exists (Case 1: No token)
      const token = await driverApiClient.getToken();
      if (!token) {
        // Navigate to login safely
        router.replace('/login');
        return;
      }

      // Check if we have cached driver info for instant resilience
      const cached = await SecureStore.getItemAsync('kandy_cached_driver').catch(() => null);

      // 2. Token exists -> Verify token with /api/driver/status (20s timeout for mobile resilience)
      try {
        const statusRes = await driverApiClient.fetch('/api/driver/status', { timeoutMs: 20000 } as any);
        if (statusRes?.success && statusRes?.driver) {
          try {
            await SecureStore.setItemAsync('kandy_cached_driver', JSON.stringify(statusRes.driver));
          } catch (_) {}
          const d = statusRes.driver;
          const docsSubmitted = !!(
            d.licenseDocUrl ||
            d.rcDocUrl ||
            d.profilePhotoUrl ||
            d.insuranceDocUrl ||
            (d.licenseNumber && d.licenseNumber !== 'PENDING') ||
            (d.vehicle?.plateNumber && d.vehicle.plateNumber !== 'PENDING' && !d.vehicle.plateNumber.startsWith('KA 01 TR 0000')) ||
            (d.vehicles && d.vehicles.length > 0 && d.vehicles[0]?.plateNumber && d.vehicles[0]?.plateNumber !== 'PENDING')
          );
          const hasSubmitted = d.verificationStatus === 'APPROVED' || (d.verificationStatus === 'PENDING' && docsSubmitted);

          const savedRoute = await getActiveDriverRoute();
          if (savedRoute?.pathname === '/documents') {
            router.replace('/documents');
            return;
          }
          if (savedRoute?.pathname?.startsWith('/trip/') && savedRoute.bookingId) {
            const matched = findBookingInStatusResponse(statusRes, savedRoute.bookingId);
            if (
              matched &&
              !['COMPLETED', 'TRIP_COMPLETED', 'TRIP_ENDED', 'CANCELLED'].includes(
                String(matched.status || '').toUpperCase()
              )
            ) {
              router.replace({
                pathname: savedRoute.pathname as any,
                params: { bookingId: savedRoute.bookingId },
              });
              return;
            }
            await clearActiveDriverRoute();
          }

          // Always resume an active on-trip ride directly if DB reports TRIP_STARTED/ON_TRIP/IN_PROGRESS
          const allAssigned: any[] = [
            ...(statusRes.activeBooking ? [statusRes.activeBooking] : []),
            ...(Array.isArray(statusRes.upcomingBookings) ? statusRes.upcomingBookings : []),
          ];
          const startedRide = allAssigned.find((b) =>
            ['TRIP_STARTED', 'ON_TRIP', 'IN_PROGRESS'].includes(String(b?.status || '').toUpperCase())
          );
          if (startedRide?.id) {
            const reached =
              Boolean(startedRide.isDestinationReached) ||
              (await isTripDestinationReached(startedRide.id)) ||
              Boolean(
                startedRide.tripEvents?.some(
                  (e: any) => e.type === 'DRIVER_ARRIVED_AT_DESTINATION' || e.type === 'DESTINATION_REACHED'
                )
              );
            router.replace({
              pathname: (reached ? '/trip/complete' : '/trip/active') as any,
              params: { bookingId: startedRide.id },
            });
            return;
          }

          if (hasSubmitted) {
            router.replace('/dashboard');
          } else {
            router.replace('/documents');
          }
          return;
        } else if (
          statusRes?.success === false &&
          (statusRes?.message?.includes('Unauthorized') ||
            statusRes?.message?.includes('deactivated') ||
            statusRes?.message?.includes('deleted'))
        ) {
          // Token is invalidated on server
          await driverApiClient.removeToken();
          await SecureStore.deleteItemAsync('kandy_cached_driver').catch(() => {});
          router.replace('/login');
          return;
        }
      } catch (fetchErr: any) {
        // If server explicitly returned 401/403, remove token & go to login
        if (
          fetchErr?.status === 401 ||
          fetchErr?.status === 403 ||
          fetchErr?.message?.includes('Unauthorized') ||
          fetchErr?.message?.includes('deactivated')
        ) {
          await driverApiClient.removeToken();
          await SecureStore.deleteItemAsync('kandy_cached_driver').catch(() => {});
          router.replace('/login');
          return;
        }

        // If network/server timed out but we have a valid cached driver session, restore interrupted route or proceed to dashboard!
        if (cached) {
          const savedRoute = await getActiveDriverRoute();
          if (savedRoute?.pathname === '/documents') {
            router.replace('/documents');
            return;
          }
          if (savedRoute?.pathname?.startsWith('/trip/') && savedRoute.bookingId) {
            router.replace({
              pathname: savedRoute.pathname as any,
              params: { bookingId: savedRoute.bookingId },
            });
            return;
          }
          router.replace('/dashboard');
          return;
        }

        // No cache and server failed -> show retry UI
        setNetworkError(true);
        return;
      }

      // If statusRes didn't have driver, check saved active trip route before falling back to dashboard
      const savedRouteFallback = await getActiveDriverRoute();
      if (savedRouteFallback?.pathname?.startsWith('/trip/') && savedRouteFallback.bookingId) {
        router.replace({
          pathname: savedRouteFallback.pathname as any,
          params: { bookingId: savedRouteFallback.bookingId },
        });
        return;
      }

      if (cached) {
        router.replace('/dashboard');
        return;
      }

      router.replace('/dashboard');
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        await driverApiClient.removeToken();
        await SecureStore.deleteItemAsync('kandy_cached_driver').catch(() => {});
        router.replace('/login');
      } else {
        setNetworkError(true);
      }
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />

      <View style={styles.centerBox}>
        <Image
          source={require('../assets/images/logo.png')}
          style={styles.logoImage}
          resizeMode="contain"
        />

        {networkError ? (
          <View style={styles.errorContainer}>
            <Text style={styles.errorTitle}>Connection Issue</Text>
            <Text style={styles.errorSubtitle}>
              Unable to connect to server. Please check your internet connection.
            </Text>
            <TouchableOpacity style={styles.retryButton} onPress={checkDriverStatus} activeOpacity={0.85}>
              <Text style={styles.retryButtonText}>Retry Connection</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.loginFallbackButton}
              onPress={async () => {
                await driverApiClient.removeToken();
                router.replace('/login');
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.loginFallbackText}>Go to Login Screen</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.spinnerWrapper}>
            <ActivityIndicator size="large" color="#ea580c" />
            <Text style={styles.loadingText}>Starting Driver App...</Text>
          </View>
        )}
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Safe • Reliable • 24/7 Outstation & City Cabs</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 18,
    paddingHorizontal: 20,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  logoImage: {
    width: 235,
    height: 115,
    marginBottom: 8,
  },
  spinnerWrapper: {
    marginTop: 20,
    alignItems: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  errorContainer: {
    marginTop: 32,
    alignItems: 'center',
    paddingHorizontal: 16,
    width: '100%',
    maxWidth: 320,
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ef4444',
    marginBottom: 6,
  },
  errorSubtitle: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 18,
  },
  retryButton: {
    backgroundColor: '#ea580c',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 10,
    marginBottom: 10,
    width: '100%',
    alignItems: 'center',
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '700',
  },
  loginFallbackButton: {
    paddingVertical: 8,
  },
  loginFallbackText: {
    color: '#64748b',
    fontSize: 12,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  footer: {
    paddingBottom: 8,
  },
  footerText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '500',
  },
});
