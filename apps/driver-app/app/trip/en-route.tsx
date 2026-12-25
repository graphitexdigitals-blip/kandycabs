import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  Linking,
  ActivityIndicator,
  Platform,
  StatusBar,
  Alert,
  BackHandler,
} from 'react-native';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { getDistanceInMeters } from '@kandy-cabs/shared';
import { driverApiClient } from '../../lib/api';
import { driverRealtimeClient } from '../../lib/realtime-client';
import { locationTracker } from '../../lib/location-tracker';
import { SlideToAccept } from '../../components/SlideToAccept';
import {
  setTripPickupReached,
  isTripPickupReached,
  isTripOdometerCompleted,
  setActiveDriverRoute,
  clearActiveDriverRoute,
  confirmExitTripToDashboard,
} from '../../lib/tripState';
import { TripFlowHeader } from '../../components/TripFlowHeader';
import { LinearGradient } from '../../components/SafeLinearGradient';
import { formatTripDateTime, findBookingInStatusResponse } from '../../lib/tripRequirements';
import { useTranslation } from 'react-i18next';
import { OlaRouteMapView } from '../../components/OlaRouteMapView';
import { parseViaStops } from '../dashboard';

export default function DriverEnRouteScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0);
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const [booking, setBooking] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [driverCoords, setDriverCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [isSlidingReached, setIsSlidingReached] = useState(false);
  const lastBookingSigRef = useRef<string>('');
  const lastDriverCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  // Persist active route while en-route so Android Activity recreation restores here
  useEffect(() => {
    if (bookingId) {
      setActiveDriverRoute('/trip/en-route', bookingId);
    }
  }, [bookingId]);

  // Confirm before exiting en-route trip screen on accidental hardware back / edge-swipe
  useEffect(() => {
    const onBackPress = () => {
      confirmExitTripToDashboard(router);
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [router]);

  const formatTripType = (type?: string) => {
    if (!type) return t('en_route.trip_types.oneway', 'ONEWAY');
    const key = type.toLowerCase().replace(/[- ]/g, '_');
    return t(`en_route.trip_types.${key}`, type.toUpperCase());
  };

  const fetchBooking = useCallback(async () => {
    try {
      const res = await driverApiClient.fetch('/api/driver/status');
      if (res.success) {
        const found = findBookingInStatusResponse(res, bookingId);
        if (found) {
          // If already completed in DB, go to dashboard
          if (found.status === 'COMPLETED' || found.status === 'TRIP_COMPLETED' || found.status === 'TRIP_ENDED') {
            router.replace('/dashboard');
            return;
          }
          // If already started in DB, go directly to active trip screen
          if (found.status === 'TRIP_STARTED' || found.status === 'ON_TRIP' || found.status === 'IN_PROGRESS') {
            router.replace({ pathname: '/trip/active', params: { bookingId: found.id } });
            return;
          }
          // If starting odometer already recorded in DB, go to OTP screen
          const isOdoDone = found.startingOdometer != null || (await isTripOdometerCompleted(found.id));
          if (isOdoDone) {
            router.replace({ pathname: '/trip/start', params: { bookingId: found.id, step: '2', arrived: 'true' } });
            return;
          }
          // If pickup was already reached, go to odometer screen
          const hasReachedPickup = (await isTripPickupReached(found.id)) ||
            found.tripEvents?.some((e: any) => e.type === 'DRIVER_ARRIVED_AT_PICKUP');
          if (hasReachedPickup) {
            router.replace({ pathname: '/trip/odometer', params: { bookingId: found.id } });
            return;
          }

          const sig = `${found.id}|${found.status}|${Boolean(found.customerPhoneReleased)}|${found.customer?.user?.phone || ''}|${found.customer?.liveLat ?? ''}|${found.customer?.liveLng ?? ''}`;
          if (sig !== lastBookingSigRef.current) {
            lastBookingSigRef.current = sig;
            setBooking(found);
          }
          setLoading(false);
          return;
        }
      }

      // Fallback: check /api/driver/trips
      const tripsRes = await driverApiClient.fetch('/api/driver/trips');
      if (tripsRes.success && Array.isArray(tripsRes.trips)) {
        const found = tripsRes.trips.find((b: any) => b.id === bookingId) || tripsRes.trips[0];
        if (found) {
          if (found.status === 'COMPLETED' || found.status === 'TRIP_COMPLETED' || found.status === 'TRIP_ENDED') {
            router.replace('/dashboard');
            return;
          }
          if (found.status === 'TRIP_STARTED' || found.status === 'ON_TRIP' || found.status === 'IN_PROGRESS') {
            router.replace({ pathname: '/trip/active', params: { bookingId: found.id } });
            return;
          }
          const fallbackSig = `${found.id}|${found.status}|${Boolean(found.customerPhoneReleased)}|${found.customer?.user?.phone || ''}|${found.customer?.liveLat ?? ''}|${found.customer?.liveLng ?? ''}`;
          if (fallbackSig !== lastBookingSigRef.current) {
            lastBookingSigRef.current = fallbackSig;
            setBooking(found);
          }
        }
      }
    } catch (err) {
      console.error('Failed to fetch en-route booking:', err);
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    // Start active trip background GPS tracking once for this booking
    if (bookingId) {
      locationTracker.startActiveTripTracking(bookingId);
      // Mark driver en-route on backend
      driverApiClient.fetch('/api/driver/trip/en-route', {
        method: 'POST',
        body: JSON.stringify({ bookingId }),
      }).catch(() => {});
    }
  }, [bookingId]);

  useFocusEffect(
    useCallback(() => {
      fetchBooking();

      const unsubLoc = locationTracker.addListener((lat, lng) => {
        if (lat != null && lng != null) {
          const prev = lastDriverCoordsRef.current;
          if (prev && getDistanceInMeters(prev.lat, prev.lng, lat, lng) < 3) {
            return;
          }
          const next = { lat, lng };
          lastDriverCoordsRef.current = next;
          setDriverCoords(next);
        }
      });

      const unsubTripWs = driverRealtimeClient.on('TRIP_STATUS', () => {
        fetchBooking();
      });

      // Fallback safety sync ONLY if WebSocket is disconnected (0 polling when WS is open)
      const interval = setInterval(() => {
        if (!driverRealtimeClient.isConnected()) {
          fetchBooking();
        }
      }, 45000);
      return () => {
        unsubLoc();
        unsubTripWs();
        clearInterval(interval);
      };
    }, [fetchBooking])
  );

  const openNavigation = useCallback(() => {
    if (!booking) return;
    const hasCoords = typeof booking.pickupLat === 'number' && typeof booking.pickupLng === 'number';
    const targetQuery = hasCoords
      ? `${booking.pickupLat},${booking.pickupLng}`
      : encodeURIComponent(booking.pickupAddress || '');

    const androidNavUrl = `google.navigation:q=${targetQuery}&mode=d`;
    const universalFallbackUrl = `https://www.google.com/maps/dir/?api=1&destination=${targetQuery}&travelmode=driving`;
    const iosUrl = `maps:0,0?q=${targetQuery}`;

    if (Platform.OS === 'android') {
      Linking.openURL(androidNavUrl).catch(() => {
        Linking.openURL(universalFallbackUrl).catch(() => {});
      });
    } else if (Platform.OS === 'ios') {
      Linking.openURL(iosUrl).catch(() => {
        Linking.openURL(universalFallbackUrl).catch(() => {});
      });
    } else {
      Linking.openURL(universalFallbackUrl).catch(() => {});
    }
  }, [booking?.pickupLat, booking?.pickupLng, booking?.pickupAddress]);

  const pickupDestinationLocation = useMemo(
    () =>
      typeof booking?.pickupLat === 'number' && typeof booking?.pickupLng === 'number'
        ? { lat: booking.pickupLat, lng: booking.pickupLng }
        : null,
    [booking?.pickupLat, booking?.pickupLng]
  );

  const isAirportTrip = String(booking?.tripType || '').toUpperCase().includes('AIRPORT');
  const pickupArrivalRadiusMeters = isAirportTrip ? 5000 : 1000; // 5 km for Airport, 1 km for all other trips
  const pickupRadiusLabel = isAirportTrip ? '5 km' : '1 km';

  const handleSlideReached = async () => {
    if (isSlidingReached) return;
    const hasPickupCoords =
      typeof booking?.pickupLat === 'number' &&
      typeof booking?.pickupLng === 'number' &&
      !(booking.pickupLat === 0 && booking.pickupLng === 0);

    if (hasPickupCoords) {
      if (!driverCoords) {
        Alert.alert(
          t('en_route.gps_required_title', 'Waiting for GPS'),
          t('en_route.gps_required_msg', 'Please wait for your GPS location to lock before marking Arrived at Pickup.')
        );
        return;
      }
      const dist = Math.round(
        getDistanceInMeters(driverCoords.lat, driverCoords.lng, booking.pickupLat, booking.pickupLng)
      );
      if (dist > pickupArrivalRadiusMeters) {
        Alert.alert(
          t('en_route.outside_radius_title', 'Too Far From Pickup'),
          t(
            'en_route.outside_radius_msg',
            `You must be within ${pickupRadiusLabel} of the customer pickup location to swipe Arrived at Pickup. You are currently ${(dist / 1000).toFixed(2)} km away.`
          )
        );
        return;
      }
    }

    setIsSlidingReached(true);
    const targetBookingId = booking?.id || bookingId;
    try {
      if (targetBookingId) {
        const res = await driverApiClient.fetch('/api/driver/trip/en-route', {
          method: 'POST',
          body: JSON.stringify({
            bookingId: targetBookingId,
            action: 'REACHED',
            driverLat: driverCoords?.lat,
            driverLng: driverCoords?.lng,
          }),
        });
        if (res && res.success === false) {
          Alert.alert(
            t('en_route.outside_radius_title', 'Cannot Mark Arrived'),
            res.message || `You must be within ${pickupRadiusLabel} of the customer pickup location.`
          );
          return;
        }
        await setTripPickupReached(targetBookingId, true);
      }
      router.replace({
        pathname: '/trip/odometer',
        params: { bookingId: targetBookingId },
      });
    } catch (err) {
      console.error('Error on handleSlideReached:', err);
      Alert.alert(
        t('en_route.network_error_title', 'Unable to Confirm Arrival'),
        t('en_route.network_error_msg', 'Please check your internet connection and try again.')
      );
    } finally {
      setIsSlidingReached(false);
    }
  };

  if (loading || !booking) {
    return (
      <View style={[styles.container, { justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color="#f59e0b" />
      </View>
    );
  }

  const isCustomerSharing = booking.customerLocationSharingEnabled !== false;
  const hasCustomerCoords =
    isCustomerSharing &&
    typeof booking.customerCurrentLat === 'number' &&
    typeof booking.customerCurrentLng === 'number';

  const distanceMeters =
    booking &&
    driverCoords &&
    typeof booking.pickupLat === 'number' &&
    typeof booking.pickupLng === 'number'
      ? Math.round(
          getDistanceInMeters(
            driverCoords.lat,
            driverCoords.lng,
            booking.pickupLat,
            booking.pickupLng
          )
        )
      : null;

  const hasPickupCoords =
    typeof booking?.pickupLat === 'number' &&
    typeof booking?.pickupLng === 'number' &&
    !(booking.pickupLat === 0 && booking.pickupLng === 0);

  const isWithinPickupRadius =
    !hasPickupCoords || (distanceMeters !== null && distanceMeters <= pickupArrivalRadiusMeters);
  const isNearPickup = distanceMeters !== null && distanceMeters <= pickupArrivalRadiusMeters;
  const isArrived = distanceMeters !== null && distanceMeters <= 50;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />

      {/* 6-Step Flow Header: 1. Verify -> 2. Pickup (Active) -> 3. Odometer -> 4. OTP -> 5. On Trip -> 6. Drop */}
      <TripFlowHeader currentStep={2} />

      <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Top Action: ARRIVED AT PICKUP (Locked until driver is within 5 km for Airport, 1 km for others) */}
        <View style={{ paddingHorizontal: 0, paddingTop: 4, marginBottom: 4 }}>
          <SlideToAccept
            onAccept={handleSlideReached}
            isAccepting={isSlidingReached}
            disabled={!isWithinPickupRadius}
            title={
              isWithinPickupRadius
                ? t('en_route.slide_arrived', 'ARRIVED AT PICKUP')
                : distanceMeters === null
                ? t('en_route.locating_gps', 'CHECKING GPS LOCATION...')
                : `REACH WITHIN ${pickupRadiusLabel.toUpperCase()} OF PICKUP`
            }
            acceptingTitle={t('en_route.starting_trip', 'STARTING TRIP...')}
          />
          {hasPickupCoords && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 6,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 8,
                backgroundColor: isWithinPickupRadius ? '#ecfdf5' : '#fffbeb',
                borderWidth: 1,
                borderColor: isWithinPickupRadius ? '#a7f3d0' : '#fde68a',
                gap: 6,
              }}
            >
              <Ionicons
                name={isWithinPickupRadius ? 'checkmark-circle' : 'location-outline'}
                size={14}
                color={isWithinPickupRadius ? '#16a34a' : '#b45309'}
              />
              <Text
                style={{
                  fontSize: 11.5,
                  fontWeight: '700',
                  color: isWithinPickupRadius ? '#166534' : '#92400e',
                }}
              >
                {distanceMeters === null
                  ? `Acquiring GPS to verify ${pickupRadiusLabel} pickup radius...`
                  : isWithinPickupRadius
                  ? `Within ${pickupRadiusLabel} pickup radius (${distanceMeters >= 1000 ? `${(distanceMeters / 1000).toFixed(2)} km` : `${distanceMeters} m`} away) — Slide to arrive`
                  : `${(distanceMeters / 1000).toFixed(2)} km from pickup — Unlocks within ${pickupRadiusLabel}`}
              </Text>
            </View>
          )}
        </View>

        {/* Unified Customer & Trip Details Card */}
        <View style={styles.unifiedCard}>
          {/* Bottom Section: White Background Trip Details */}
          <View style={styles.tripDetailsBottom}>
            {/* Customer Name Row */}
            <View style={[styles.infoDetailRow, { alignItems: 'center', justifyContent: 'space-between' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
                <Text style={styles.detailLabelLeft}>{t('en_route.customer_name_label', 'Customer Name:')}</Text>
                <Text style={[styles.detailValDark, { flex: 1 }]} numberOfLines={1}>
                  {booking.customer?.user?.fullName || booking.customer?.name || booking.customerName || booking.passengerName || 'Customer'}
                </Text>
              </View>
              {(() => {
                const isPhoneReleased = (() => {
                  if (Boolean(booking.customerPhoneReleased)) return true;
                  if (['DRIVER_EN_ROUTE', 'TRIP_STARTED', 'ON_TRIP', 'COMPLETED'].includes(booking.status)) return true;
                  if (!booking.scheduledAt) return false;
                  const d = new Date(booking.scheduledAt);
                  if (isNaN(d.getTime())) return false;
                  const diffHours = (d.getTime() - Date.now()) / (1000 * 60 * 60);
                  return diffHours <= 5 && diffHours >= -4;
                })();
                const custPhone = isPhoneReleased
                  ? (booking.customer?.user?.phone || booking.customerPhone || booking.phone)
                  : null;
                return (
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: isPhoneReleased ? '#16a34a' : '#f1f5f9',
                      minWidth: 96,
                      paddingHorizontal: 18,
                      paddingVertical: 5.5,
                      borderRadius: 999,
                      gap: 5,
                    }}
                    onPress={() => {
                      if (!isPhoneReleased) {
                        Alert.alert(
                          'Phone Protected',
                          'Customer phone is protected and will unlock 5 hours before scheduled pickup, or when authorized by Admin.'
                        );
                      } else if (custPhone) {
                        Linking.openURL(`tel:${custPhone}`);
                      } else {
                        Alert.alert(
                          t('en_route.customer_contact_title', 'Customer Contact'),
                          t('en_route.customer_contact_msg', 'Customer contact will be available upon arrival.')
                        );
                      }
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name={isPhoneReleased ? 'call' : 'lock-closed'} size={13} color={isPhoneReleased ? '#ffffff' : '#64748b'} />
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: isPhoneReleased ? '#ffffff' : '#64748b' }}>
                      {isPhoneReleased ? t('en_route.call_btn', 'Call') : 'Locked'}
                    </Text>
                  </TouchableOpacity>
                );
              })()}
            </View>

            {/* Line Separator between rows */}
            <View style={styles.divider} />

            {/* Pickup Location Row */}
            <TouchableOpacity
              style={styles.infoDetailRow}
              onPress={openNavigation}
              activeOpacity={0.7}
            >
              <Text style={styles.detailLabelLeft}>{t('en_route.pickup_location_label', 'Pickup Location:')}</Text>
              <Text style={styles.detailValDark} numberOfLines={2}>{booking.pickupAddress}</Text>
            </TouchableOpacity>

            {/* Line Separator between rows */}
            <View style={styles.divider} />

            {/* Pickup Timing Row */}
            <View style={styles.infoDetailRow}>
              <Text style={styles.detailLabelLeft}>{t('en_route.pickup_timing_label', 'Pickup Timing:')}</Text>
              <Text style={styles.detailValDark}>
                {formatTripDateTime(booking?.scheduledAt, t).fullText}
              </Text>
            </View>

            {/* Line Separator between rows */}
            <View style={styles.divider} />

            {/* Trip Type Row */}
            <View style={styles.infoDetailRow}>
              <Text style={styles.detailLabelLeft}>{t('en_route.trip_type_label', 'Trip Type:')}</Text>
              <Text style={styles.detailValOrange}>
                {formatTripType(booking.tripType)}
                {booking.distanceKm ? ` (${booking.distanceKm} ${t('en_route.km', 'km')})` : ''}
              </Text>
            </View>
          </View>
        </View>

        {/* Real Interactive Ola Maps View with Pinch & Zoom */}
        <View style={styles.mapCard}>
          <OlaRouteMapView
            driverLocation={driverCoords}
            destinationLocation={pickupDestinationLocation}
            destinationAddress={booking.pickupAddress || t('en_route.pickup_point_fallback', 'Pickup Point')}
            isPickup={true}
            fillHeight={true}
            borderRadius={0}
            onOpenNavigation={openNavigation}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  topHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  headerBackBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerDividerV: {
    width: 1,
    height: 28,
    backgroundColor: '#e2e8f0',
    marginHorizontal: 8,
  },
  headerTextCol: {
    flex: 1,
  },
  headerStepBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  headerStepText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.8,
  },
  headerLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16a34a',
  },
  headerLiveRadarText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#16a34a',
    letterSpacing: 0.8,
  },
  headerMainTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#0f172a',
    marginTop: 2,
    letterSpacing: -0.2,
  },
  headerSubtitleText: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  headerRefCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    gap: 5,
  },
  headerRefText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563eb',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    letterSpacing: 0.2,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 0,
  },
  pickupHeaderSection: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 12,
  },
  statusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  greenPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#16a34a',
    marginRight: 8,
  },
  statusBadgeText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#16a34a',
    letterSpacing: 0.6,
  },
  pickupDestinationTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0f172a',
    letterSpacing: -0.4,
    marginBottom: 8,
  },
  pickupInstructionsSubtitle: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 19,
  },
  mapCard: {
    flex: 1,
    minHeight: 340,
    marginHorizontal: 0,
    marginTop: 0,
    backgroundColor: '#ffffff',
    borderRadius: 0,
    padding: 0,
    overflow: 'hidden',
    borderWidth: 0,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
    marginBottom: 0,
  },
  mapCanvas: {
    height: 220,
    borderRadius: 0,
    backgroundColor: '#f1f5f9',
    overflow: 'hidden',
    position: 'relative',
  },
  mapWaterArea: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '32%',
    backgroundColor: '#dbeafe',
    borderTopRightRadius: 60,
    borderBottomRightRadius: 100,
    opacity: 0.85,
  },
  mapRoadH1: {
    position: 'absolute',
    top: 60,
    left: 0,
    right: 0,
    height: 7,
    backgroundColor: '#e2e8f0',
    transform: [{ rotate: '-8deg' }],
  },
  mapRoadH2: {
    position: 'absolute',
    top: 140,
    left: 0,
    right: 0,
    height: 8,
    backgroundColor: '#e2e8f0',
    transform: [{ rotate: '14deg' }],
  },
  mapRoadDiag1: {
    position: 'absolute',
    top: -20,
    bottom: -20,
    left: '42%',
    width: 6,
    backgroundColor: '#e2e8f0',
    transform: [{ rotate: '28deg' }],
  },
  mapRoadDiag2: {
    position: 'absolute',
    top: -20,
    bottom: -20,
    right: '25%',
    width: 5,
    backgroundColor: '#e2e8f0',
    transform: [{ rotate: '-32deg' }],
  },
  mapRouteCurve1: {
    position: 'absolute',
    top: 120,
    left: '40%',
    width: 72,
    height: 5,
    backgroundColor: '#2563eb',
    transform: [{ rotate: '-38deg' }],
    borderRadius: 3,
  },
  mapRouteCurve2: {
    position: 'absolute',
    top: 75,
    left: '52%',
    width: 78,
    height: 5,
    backgroundColor: '#2563eb',
    transform: [{ rotate: '-20deg' }],
    borderRadius: 3,
  },
  driverMarkerContainer: {
    position: 'absolute',
    top: 135,
    left: '38%',
    transform: [{ translateX: -16 }, { translateY: -16 }],
  },
  driverMarkerOuterRing: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(37, 99, 235, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverMarkerInner: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#1d63ed',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  destinationPinContainer: {
    position: 'absolute',
    top: 55,
    right: 140,
  },
  destinationTagPill: {
    position: 'absolute',
    top: 60,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
    maxWidth: '45%',
  },
  destinationTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#0f172a',
  },
  floatingNavBtn: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: '#1d63ed',
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
  floatingNavBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  unifiedCard: {
    marginHorizontal: 0,
    marginTop: 0,
    marginBottom: 0,
    borderRadius: 0,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  customerBannerTop: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    position: 'relative',
    overflow: 'hidden',
  },
  sectionDivider: {
    height: 1,
    backgroundColor: '#fed7aa',
  },
  tripDetailsBottom: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 8,
    paddingVertical: 0,
  },
  customerBannerCard: {
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 10,
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#fed7aa',
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#ea580c',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  decorativeBlob1: {
    position: 'absolute',
    top: -40,
    right: -25,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(253, 186, 116, 0.45)',
  },
  decorativeBlob2: {
    position: 'absolute',
    bottom: -50,
    right: 40,
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: 'rgba(254, 215, 170, 0.5)',
  },
  customerHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  customerLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  customerAvatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#dbeafe',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
  },
  customerInfoCol: {
    flex: 1,
    justifyContent: 'center',
  },
  customerTagText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 0.5,
  },
  customerName: {
    fontSize: 15,
    fontWeight: '900',
    color: '#0f172a',
    letterSpacing: -0.3,
  },
  customerIdText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
    marginTop: 0.5,
  },
  callNowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingVertical: 5.5,
    paddingHorizontal: 10,
    borderRadius: 18,
    gap: 5,
    borderWidth: 1,
    borderColor: '#ffedd5',
    shadowColor: '#ea580c',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  callNowPillText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  tripDetailsCard: {
    backgroundColor: '#ffffff',
    marginHorizontal: 16,
    marginBottom: 14,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  infoCard: {
    backgroundColor: '#ffffff',
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 14,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  releasedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  releasedBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#059669',
  },
  lockedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  lockedBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2563eb',
  },
  disclaimerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 6,
    gap: 6,
  },
  disclaimerText: {
    fontSize: 11.5,
    color: '#64748b',
    fontStyle: 'italic',
    flex: 1,
  },
  callButton: {
    backgroundColor: '#059669',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginTop: 10,
    marginBottom: 6,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  callButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  divider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginVertical: 0,
  },
  infoDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  detailLabelLeft: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
    minWidth: 106,
  },
  detailValDark: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0f172a',
    lineHeight: 18,
    flex: 1,
  },
  detailValOrange: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#ea580c',
    flex: 1,
  },
  bottomBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  arrivedInstructionsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 4,
    marginBottom: 10,
  },
  arrivedInstructionsText: {
    fontSize: 12.5,
    color: '#475569',
    lineHeight: 18,
    flex: 1,
    fontWeight: '500',
  },
  arrivedNoticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 4,
    paddingVertical: 4,
    marginBottom: 10,
  },
  arrivedNoticeText: {
    fontSize: 12.5,
    color: '#059669',
    lineHeight: 18,
    flex: 1,
    fontWeight: '600',
  },
  highlightText: {
    color: '#0f172a',
    fontWeight: '800',
  },
  highlightGreen: {
    color: '#059669',
    fontWeight: '900',
  },
  arrivedButton: {
    backgroundColor: '#059669',
    borderRadius: 30,
    paddingVertical: 16,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  arrivedButtonPulse: {
    backgroundColor: '#047857',
    borderWidth: 2,
    borderColor: '#34d399',
  },
  ctaIconCircleWhite: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrivedButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  amberPulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#f59e0b',
  },
  proximityRadarCard: {
    marginHorizontal: 16,
    marginBottom: 14,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
  },
  proximityCardNormal: {
    backgroundColor: '#eff6ff',
    borderColor: '#93c5fd',
  },
  proximityCardNear: {
    backgroundColor: '#fffbeb',
    borderColor: '#f59e0b',
  },
  proximityCardArrived: {
    backgroundColor: '#ecfdf5',
    borderColor: '#10b981',
  },
  proximityHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  proximityPulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotBlue: {
    backgroundColor: '#2563eb',
  },
  dotAmber: {
    backgroundColor: '#f59e0b',
  },
  dotGreen: {
    backgroundColor: '#10b981',
  },
  proximityStatusTitle: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  textBlue: {
    color: '#1d4ed8',
  },
  textAmber: {
    color: '#b45309',
  },
  textGreen: {
    color: '#047857',
  },
  proximityDistanceRow: {
    flexDirection: 'column',
    gap: 2,
  },
  proximityDistanceVal: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  proximityDistanceSub: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '500',
    marginTop: 2,
  },
});
