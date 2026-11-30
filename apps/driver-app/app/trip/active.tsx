import React, { useState, useEffect, useCallback, useRef } from 'react';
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
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from '../../components/SafeLinearGradient';
import { TripFlowHeader } from '../../components/TripFlowHeader';
import { useTranslation } from 'react-i18next';
import { OlaRouteMapView } from '../../components/OlaRouteMapView';
import { getDistanceInMeters } from '@kandy-cabs/shared';
import { driverApiClient } from '../../lib/api';
import { locationTracker } from '../../lib/location-tracker';
import { reverseGeocodeAddress } from '../../lib/reverse-geocoding';
import { parseViaStops } from '../dashboard';
import {
  formatTripDateTime,
  parseCustomerRequirements,
  extractCustomerNotes,
} from '../../lib/tripRequirements';
import {
  setTripWaitingState,
  getTripWaitingState,
  getTripWaitingStateSync,
  getTripWaitingStateAsync,
  clearTripWaitingState,
  setTripDestinationReached,
  isTripDestinationReached,
  isTripDestinationReachedSync,
  WaitingSession,
} from '../../lib/tripState';

const formatTimerDisplay = (totalSecs: number) => {
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const formatTimeOfDay = (date: Date = new Date()) => {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const getOrdinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

const formatSessionDuration = (totalSecs: number) => {
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  if (hrs > 0) {
    return `${hrs}h ${mins}m ${secs}s`;
  }
  if (mins > 0) {
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
};

const formatSessionTimeRange = (s: any) => {
  const sessionDate = s.id && !isNaN(Number(s.id)) ? new Date(Number(s.id)) : new Date();
  const dayName = sessionDate.toLocaleDateString('en-US', { weekday: 'short' });
  const dayNum = sessionDate.getDate();
  const ordinal = getOrdinal(dayNum);
  const hours = sessionDate.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';

  const start = String(s.startedAt || '—').trim();
  const stop = String(s.stoppedAt || '—').trim();
  const cleanStart = start.replace(/\s*(AM|PM)/i, '');
  return `${dayName}, ${ordinal} ${ampm} • ${cleanStart}–${stop}`;
};

export default function DriverTripActiveScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const topInset = Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0);
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const [booking, setBooking] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const fetchTrip = useCallback(async () => {
    if (!bookingId) return;
    try {
      const res = await driverApiClient.fetch('/api/driver/status');
      if (res.success && res.activeBooking && res.activeBooking.id === bookingId) {
        const s = res.activeBooking.status;
        // If already completed in DB, go home — don't re-show trip screen
        if (s === 'COMPLETED' || s === 'TRIP_COMPLETED' || s === 'TRIP_ENDED') {
          router.replace('/dashboard');
          return;
        }
        // If destination was already reached & confirmed, advance to complete/drop screen
        const hasReachedDest =
          res.activeBooking.isDestinationReached ||
          isTripDestinationReachedSync(bookingId) ||
          (await isTripDestinationReached(bookingId)) ||
          res.activeBooking.tripEvents?.some(
            (e: any) => e.type === 'DRIVER_ARRIVED_AT_DESTINATION' || e.type === 'DESTINATION_REACHED'
          );
        if (hasReachedDest) {
          router.replace({ pathname: '/trip/complete', params: { bookingId } });
          return;
        }
        // If not on-trip yet, redirect back to pickup/OTP screen
        if (s !== 'TRIP_STARTED' && s !== 'IN_PROGRESS' && s !== 'ON_TRIP') {
          router.replace({ pathname: '/trip/start', params: { bookingId } });
          return;
        }
        setBooking(res.activeBooking);
        if (res.activeBooking?.waitingState) {
          const ws = res.activeBooking.waitingState;
          const id = res.activeBooking.id;
          const currentLocal = getTripWaitingStateSync(id);
          if (!currentLocal || (!currentLocal.sessions?.length && ws.sessions?.length)) {
            setTripWaitingState(id, ws);
            setWaitingSessions(ws.sessions || []);
            setTotalAccumulatedSeconds(ws.totalAccumulatedSeconds || 0);
            setDisplaySeconds(ws.totalAccumulatedSeconds || 0);
          }
        }
      } else if (res.success && !res.activeBooking) {
        // No active booking — trip must be done, go home
        router.replace('/dashboard');
      }
    } catch (err) {
      console.error('Failed to fetch active trip:', err);
    } finally {
      setLoading(false);
    }
  }, [bookingId, router]);

  useEffect(() => {
    fetchTrip();
    if (bookingId) {
      // Active-Trip tier GPS logging (every 10s into TripTracking)
      locationTracker.startActiveTripTracking(bookingId);
    }
  }, [bookingId, fetchTrip]);

  // Block going back to previous screens; if back is pressed, direct to driver home dashboard
  useEffect(() => {
    const onBackPress = () => {
      router.replace('/dashboard');
      return true; // Prevent default pop behavior
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [router]);

  const openDropNavigation = () => {
    if (!booking) return;
    const hasCoords = typeof booking.dropLat === 'number' && typeof booking.dropLng === 'number';
    const targetQuery = hasCoords
      ? `${booking.dropLat},${booking.dropLng}`
      : encodeURIComponent(booking.dropAddress || '');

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
  };

  const handleProceedToComplete = () => {
    const targetBookingId = bookingId || booking?.id;
    Alert.alert(
      t('active_trip.confirm_destination_title', 'Confirm Destination Reached'),
      t('active_trip.confirm_destination_msg', 'Please confirm that you have reached the drop-off location.'),
      [
        {
          text: t('active_trip.cancel'),
          style: 'cancel',
        },
        {
          text: t('active_trip.confirm_and_complete'),
          onPress: async () => {
            if (targetBookingId) {
              await setTripDestinationReached(targetBookingId, true);
              driverApiClient.fetch('/api/driver/trip/reach-destination', {
                method: 'POST',
                body: JSON.stringify({
                  bookingId: targetBookingId,
                  lat: currentCoords?.lat ?? booking?.dropLat,
                  lng: currentCoords?.lng ?? booking?.dropLng,
                  address: booking?.dropAddress,
                }),
              }).catch((e) => console.warn('Destination reach log error:', e));
            }
            router.replace({
              pathname: '/trip/complete',
              params: { bookingId: targetBookingId },
            });
          },
        },
      ]
    );
  };

  const handleCallKandyCabs = () => {
    Linking.openURL('tel:+919900887777');
  };

  const handleVehicleBreakdown = () => {
    Alert.alert(
      t('active_trip.emergency_report_title'),
      t('active_trip.emergency_report_msg'),
      [
        { text: t('active_trip.cancel'), style: 'cancel' },
        {
          text: t('active_trip.report_and_call'),
          style: 'destructive',
          onPress: async () => {
            try {
              const coords = locationTracker.getCurrentCoordinates();
              const lat = coords.lat ?? 0;
              const lng = coords.lng ?? 0;
              let landmark = 'Live Highway GPS Location';
              try {
                if (lat && lng) {
                  const addr = await reverseGeocodeAddress(lat, lng);
                  if (addr) landmark = addr;
                }
              } catch (e) {
                // ignore
              }

              // 1. Send live GPS breakdown incident to backend -> triggers Admin Siren & Modal
              await driverApiClient.fetch('/api/driver/trip/breakdown', {
                method: 'POST',
                body: JSON.stringify({
                  bookingId,
                  latitude: lat,
                  longitude: lng,
                  landmark,
                  issueType: 'VEHICLE_BREAKDOWN',
                  notes: 'Driver reported vehicle breakdown from active trip screen.',
                }),
              });

              // 2. Immediately trigger direct normal phone call to Admin Helpline
              Linking.openURL('tel:+919900887777');
            } catch (err: any) {
              console.error('Breakdown report error:', err);
              // Fallback to direct call on any network issue
              Linking.openURL('tel:+919900887777');
            }
          },
        },
      ]
    );
  };

  // Waiting Timer State
  const [isWaitingActive, setIsWaitingActive] = useState(false);
  const [isWaitingPaused, setIsWaitingPaused] = useState(false);
  const [totalAccumulatedSeconds, setTotalAccumulatedSeconds] = useState(0);
  const [activeRunningStartedAt, setActiveRunningStartedAt] = useState<number | null>(null);
  const [displaySeconds, setDisplaySeconds] = useState(0);
  const [currentSessionSeconds, setCurrentSessionSeconds] = useState(0);
  const [currentSessionStartTime, setCurrentSessionStartTime] = useState<string | null>(null);
  const [waitingSessions, setWaitingSessions] = useState<WaitingSession[]>([]);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isMovingWhileWaiting, setIsMovingWhileWaiting] = useState(false);

  const waitingStartCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  const movementAlertCountRef = useRef<number>(0);
  const lastMovementAlertTimeRef = useRef<number>(0);

  const isWaitingActiveRef = useRef(isWaitingActive);
  const isWaitingPausedRef = useRef(isWaitingPaused);
  const totalAccumulatedSecondsRef = useRef(totalAccumulatedSeconds);
  const activeRunningStartedAtRef = useRef(activeRunningStartedAt);
  const currentSessionStartTimeRef = useRef(currentSessionStartTime);
  const waitingSessionsRef = useRef(waitingSessions);

  useEffect(() => {
    isWaitingActiveRef.current = isWaitingActive;
    isWaitingPausedRef.current = isWaitingPaused;
    totalAccumulatedSecondsRef.current = totalAccumulatedSeconds;
    activeRunningStartedAtRef.current = activeRunningStartedAt;
    currentSessionStartTimeRef.current = currentSessionStartTime;
    waitingSessionsRef.current = waitingSessions;
  }, [
    isWaitingActive,
    isWaitingPaused,
    totalAccumulatedSeconds,
    activeRunningStartedAt,
    currentSessionStartTime,
    waitingSessions,
  ]);

  // Persist current waiting timer on unmount / navigation back
  useEffect(() => {
    return () => {
      const id = bookingId || booking?.id;
      if (!id) return;
      if (
        isWaitingActiveRef.current ||
        waitingSessionsRef.current.length > 0 ||
        totalAccumulatedSecondsRef.current > 0
      ) {
        setTripWaitingState(id, {
          isWaitingActive: isWaitingActiveRef.current,
          isWaitingPaused: isWaitingPausedRef.current,
          totalAccumulatedSeconds: totalAccumulatedSecondsRef.current,
          activeRunningStartedAt: activeRunningStartedAtRef.current,
          currentSessionStartTime: currentSessionStartTimeRef.current,
          sessions: waitingSessionsRef.current,
        });
      }
    };
  }, [bookingId, booking?.id]);

  // Restore saved waiting state for this booking (Sync + Async SecureStore + Server DB)
  useEffect(() => {
    const id = bookingId || booking?.id;
    if (!id) return;

    const applySavedState = (saved: any) => {
      if (!saved) return;
      setIsWaitingActive(Boolean(saved.isWaitingActive));
      setIsWaitingPaused(Boolean(saved.isWaitingPaused));
      const accSecs = Number(saved.totalAccumulatedSeconds || 0);
      setTotalAccumulatedSeconds(accSecs);
      setActiveRunningStartedAt(saved.activeRunningStartedAt || null);
      setCurrentSessionStartTime(saved.currentSessionStartTime || null);
      const sess = Array.isArray(saved.sessions) ? saved.sessions : [];
      setWaitingSessions(sess);

      let initialSecs = accSecs;
      let sessionSecs = 0;
      if (saved.isWaitingActive && !saved.isWaitingPaused && saved.activeRunningStartedAt) {
        sessionSecs = Math.max(0, Math.floor((Date.now() - saved.activeRunningStartedAt) / 1000));
        initialSecs += sessionSecs;
      }
      setCurrentSessionSeconds(sessionSecs);
      setDisplaySeconds(initialSecs);
    };

    // 1. Synchronous restore from memory or localStorage
    const syncSaved = getTripWaitingStateSync(id);
    if (syncSaved && (syncSaved.sessions?.length > 0 || syncSaved.totalAccumulatedSeconds > 0 || syncSaved.isWaitingActive)) {
      applySavedState(syncSaved);
    }

    // 2. Async restore from SecureStore (native mobile)
    getTripWaitingStateAsync(id).then((asyncSaved) => {
      if (asyncSaved && (asyncSaved.sessions?.length > 0 || asyncSaved.totalAccumulatedSeconds > 0 || asyncSaved.isWaitingActive)) {
        applySavedState(asyncSaved);
      } else if (booking?.waitingState) {
        // 3. Server fallback if local storage was cleared
        applySavedState(booking.waitingState);
      }
    });
  }, [bookingId, booking?.id, booking?.waitingState]);

  // Live timer interval
  useEffect(() => {
    let interval: any = null;
    if (isWaitingActive && !isWaitingPaused && activeRunningStartedAt) {
      const calcSecs = () => {
        const now = Date.now();
        const sessionElapsed = Math.max(0, Math.floor((now - activeRunningStartedAt) / 1000));
        setCurrentSessionSeconds(sessionElapsed);
        setDisplaySeconds(totalAccumulatedSeconds + sessionElapsed);
      };
      calcSecs();
      interval = setInterval(calcSecs, 1000);
    } else if (isWaitingPaused || !isWaitingActive) {
      setCurrentSessionSeconds(0);
      setDisplaySeconds(totalAccumulatedSeconds);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isWaitingActive, isWaitingPaused, activeRunningStartedAt, totalAccumulatedSeconds]);

  // Listen to live GPS location updates & detect movement while waiting timer is running
  useEffect(() => {
    const unsub = locationTracker.addListener((lat, lng) => {
      if (lat != null && lng != null) {
        setCurrentCoords((prev) => {
          if (!prev) return { lat, lng };
          if (Math.abs(prev.lat - lat) < 0.0001 && Math.abs(prev.lng - lng) < 0.0001) {
            return prev;
          }
          return { lat, lng };
        });

        // Auto-lock waiting starting location if not set yet
        if (isWaitingActive && !isWaitingPaused && !waitingStartCoordsRef.current) {
          waitingStartCoordsRef.current = { lat, lng };
          return;
        }

        // Check if vehicle is moving while waiting is running
        if (isWaitingActive && !isWaitingPaused && waitingStartCoordsRef.current) {
          const dist = getDistanceInMeters(
            waitingStartCoordsRef.current.lat,
            waitingStartCoordsRef.current.lng,
            lat,
            lng
          );

          // If moved > 40m from waiting stop location
          if (dist > 40) {
            setIsMovingWhileWaiting(true);
            const now = Date.now();

            // Popup reminder: Trigger immediately on first movement, and repeat every 30s while moving if not stopped
            if (
              movementAlertCountRef.current === 0 ||
              now - lastMovementAlertTimeRef.current >= 30000
            ) {
              movementAlertCountRef.current += 1;
              lastMovementAlertTimeRef.current = now;
              Alert.alert(
                '⚠️ Waiting in Progress',
                'Your waiting is still in progress, dont forget to stop.',
                [
                  {
                    text: 'Stop Waiting & Record',
                    style: 'default',
                    onPress: () => {
                      executeStopWaiting();
                    },
                  },
                  {
                    text: 'Keep Waiting',
                    style: 'cancel',
                  },
                ]
              );
            }
          } else {
            setIsMovingWhileWaiting(false);
          }
        }
      }
    });
    return () => unsub();
  }, [isWaitingActive, isWaitingPaused]);

  const handleStartWaiting = () => {
    const now = Date.now();
    const timeStr = formatTimeOfDay(new Date(now));
    setIsWaitingActive(true);
    setIsWaitingPaused(false);
    setActiveRunningStartedAt(now);
    setCurrentSessionStartTime(timeStr);
    setCurrentSessionSeconds(0);
    setIsMovingWhileWaiting(false);
    movementAlertCountRef.current = 0;
    lastMovementAlertTimeRef.current = 0;

    const latest = locationTracker.getCurrentCoordinates();
    const lat = latest.lat ?? currentCoords?.lat;
    const lng = latest.lng ?? currentCoords?.lng;
    if (lat != null && lng != null) {
      waitingStartCoordsRef.current = { lat, lng };
    }

    const id = bookingId || booking?.id;
    if (id) {
      setTripWaitingState(id, {
        isWaitingActive: true,
        isWaitingPaused: false,
        activeRunningStartedAt: now,
        currentSessionStartTime: timeStr,
        totalAccumulatedSeconds,
        sessions: waitingSessions,
      });
      driverApiClient.fetch('/api/driver/trip/waiting', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: id,
          action: 'START',
          isWaitingActive: true,
          isWaitingPaused: false,
          currentSessionStartTime: timeStr,
          totalAccumulatedSeconds,
          sessions: waitingSessions,
          lat,
          lng,
        }),
      }).catch(() => {});
    }
  };

  const handlePauseWaiting = () => {
    const now = Date.now();
    let additionalSecs = 0;
    if (activeRunningStartedAt) {
      additionalSecs = Math.max(0, Math.floor((now - activeRunningStartedAt) / 1000));
    }
    const newTotal = totalAccumulatedSeconds + additionalSecs;
    setTotalAccumulatedSeconds(newTotal);
    setDisplaySeconds(newTotal);
    setActiveRunningStartedAt(null);
    setIsWaitingPaused(true);
    setIsMovingWhileWaiting(false);

    const id = bookingId || booking?.id;
    if (id) {
      setTripWaitingState(id, {
        isWaitingActive: true,
        isWaitingPaused: true,
        totalAccumulatedSeconds: newTotal,
        activeRunningStartedAt: null,
        currentSessionStartTime,
        sessions: waitingSessions,
      });
      driverApiClient.fetch('/api/driver/trip/waiting', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: id,
          action: 'PAUSE',
          isWaitingActive: true,
          isWaitingPaused: true,
          totalAccumulatedSeconds: newTotal,
          sessions: waitingSessions,
        }),
      }).catch(() => {});
    }
  };

  const handleContinueWaiting = () => {
    const now = Date.now();
    setActiveRunningStartedAt(now);
    setIsWaitingPaused(false);
    setIsMovingWhileWaiting(false);
    movementAlertCountRef.current = 0;
    lastMovementAlertTimeRef.current = 0;

    const latest = locationTracker.getCurrentCoordinates();
    const lat = latest.lat ?? currentCoords?.lat;
    const lng = latest.lng ?? currentCoords?.lng;
    if (lat != null && lng != null) {
      waitingStartCoordsRef.current = { lat, lng };
    }

    const id = bookingId || booking?.id;
    if (id) {
      setTripWaitingState(id, {
        isWaitingActive: true,
        isWaitingPaused: false,
        activeRunningStartedAt: now,
        currentSessionStartTime,
        totalAccumulatedSeconds,
        sessions: waitingSessions,
      });
      driverApiClient.fetch('/api/driver/trip/waiting', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: id,
          action: 'START',
          isWaitingActive: true,
          isWaitingPaused: false,
          totalAccumulatedSeconds,
          sessions: waitingSessions,
          lat,
          lng,
        }),
      }).catch(() => {});
    }
  };

  const executeStopWaiting = async () => {
    const now = Date.now();
    let sessionSecs = 0;
    if (activeRunningStartedAt && !isWaitingPaused) {
      sessionSecs = Math.max(0, Math.floor((now - activeRunningStartedAt) / 1000));
    }
    const finalTotal = totalAccumulatedSeconds + sessionSecs;
    const stopTimeStr = formatTimeOfDay(new Date(now));

    const latest = locationTracker.getCurrentCoordinates();
    const stopLat = latest.lat ?? currentCoords?.lat ?? waitingStartCoordsRef.current?.lat;
    const stopLng = latest.lng ?? currentCoords?.lng ?? waitingStartCoordsRef.current?.lng;
    let stopAddress = '';
    if (stopLat != null && stopLng != null) {
      try {
        stopAddress = await reverseGeocodeAddress(stopLat, stopLng);
      } catch (_) {}
    }

    const newSession: WaitingSession = {
      id: String(Date.now()),
      startedAt: currentSessionStartTime || stopTimeStr,
      stoppedAt: stopTimeStr,
      durationSeconds: sessionSecs,
      lat: stopLat != null ? stopLat : undefined,
      lng: stopLng != null ? stopLng : undefined,
      address: stopAddress || undefined,
      location: (stopLat != null && stopLng != null) ? {
        lat: stopLat,
        lng: stopLng,
        address: stopAddress || undefined,
      } : null,
    };

    const updatedSessions = [...waitingSessions, newSession];

    setIsWaitingActive(false);
    setIsWaitingPaused(false);
    setActiveRunningStartedAt(null);
    setCurrentSessionStartTime(null);
    setCurrentSessionSeconds(0);
    setTotalAccumulatedSeconds(finalTotal);
    setDisplaySeconds(finalTotal);
    setWaitingSessions(updatedSessions);
    setIsMovingWhileWaiting(false);
    waitingStartCoordsRef.current = null;
    movementAlertCountRef.current = 0;

    const id = bookingId || booking?.id;
    if (id) {
      setTripWaitingState(id, {
        isWaitingActive: false,
        isWaitingPaused: false,
        activeRunningStartedAt: null,
        currentSessionStartTime: null,
        totalAccumulatedSeconds: finalTotal,
        sessions: updatedSessions,
      });
      // Sync waiting time live to backend
      driverApiClient.fetch('/api/driver/trip/waiting', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: id,
          action: 'STOP_RECORD',
          isWaitingActive: false,
          isWaitingPaused: false,
          totalAccumulatedSeconds: finalTotal,
          durationSeconds: finalTotal,
          waitingMinutes: Math.round(finalTotal / 60),
          sessions: updatedSessions,
          startedAt: currentSessionStartTime || stopTimeStr,
          stoppedAt: stopTimeStr,
          lat: stopLat,
          lng: stopLng,
          address: stopAddress,
        }),
      }).catch(() => {});
    }
  };

  const handleStopWaiting = () => {
    const sessionNum = waitingSessions.length + 1;
    Alert.alert(
      `Stop Waiting #${sessionNum}?`,
      `Do you want to stop and record the customer waiting time for session #${sessionNum}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Stop & Record',
          style: 'default',
          onPress: () => {
            executeStopWaiting();
          },
        },
      ]
    );
  };

  const handleResetWaiting = () => {
    Alert.alert(
      'Reset Waiting Timer?',
      'Are you sure you want to clear all waiting sessions and reset the timer?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset All',
          style: 'destructive',
          onPress: () => {
            setIsWaitingActive(false);
            setIsWaitingPaused(false);
            setTotalAccumulatedSeconds(0);
            setActiveRunningStartedAt(null);
            setDisplaySeconds(0);
            setCurrentSessionSeconds(0);
            setCurrentSessionStartTime(null);
            setWaitingSessions([]);
            setIsMovingWhileWaiting(false);
            waitingStartCoordsRef.current = null;
            movementAlertCountRef.current = 0;

            const id = bookingId || booking?.id;
            if (id) {
              clearTripWaitingState(id);
              driverApiClient.fetch('/api/driver/trip/waiting', {
                method: 'POST',
                body: JSON.stringify({
                  bookingId: id,
                  action: 'RESET',
                  isWaitingActive: false,
                  isWaitingPaused: false,
                  totalAccumulatedSeconds: 0,
                  waitingMinutes: 0,
                  sessions: [],
                }),
              }).catch(() => {});
            }
          },
        },
      ]
    );
  };

  if (loading || !booking) {
    return (
      <View style={[styles.container, { justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color="#f59e0b" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />

      {/* 6-Step Flow Header: 1. Verify (✓) -> 2. Start (✓) -> 3. Odometer (✓) -> 4. OTP (✓) -> 5. On Trip (Active) -> 6. Drop */}
      <TripFlowHeader currentStep={5} />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Destination Drop Point Card & Navigation (Top Placement) */}
        <View style={styles.dropCard}>
          <View style={styles.dropHeaderRow}>
            <Ionicons name="location-sharp" size={16} color="#059669" />
            <Text style={styles.dropCardLabel}>{t('active_trip.destination_drop_point')}</Text>
          </View>
          
          <Text style={styles.dropAddressText} numberOfLines={2}>
            {booking.dropAddress || 'Destination Drop Location'}
          </Text>

          {/* Real Interactive Ola Maps View with Pinch & Zoom */}
          <View style={{ marginTop: 12 }}>
            <OlaRouteMapView
              driverLocation={currentCoords}
              destinationLocation={
                typeof booking.dropLat === 'number' && typeof booking.dropLng === 'number'
                  ? { lat: booking.dropLat, lng: booking.dropLng }
                  : null
              }
              destinationAddress={booking.dropAddress || 'Destination Drop Location'}
              isPickup={false}
              height={230}
              onOpenNavigation={openDropNavigation}
            />
          </View>

          {/* Row 1: Quick Actions (Breakdown & Call KandyCabs) */}
          <View style={styles.emergencyActionsRow}>
            {/* 1. Breakdown Pill */}
            <TouchableOpacity
              style={styles.breakdownPillButton}
              onPress={handleVehicleBreakdown}
              activeOpacity={0.82}
            >
              <Ionicons name="warning" size={16} color="#dc2626" style={{ marginRight: 6 }} />
              <Text
                style={styles.breakdownPillText}
                numberOfLines={1}
              >
                {t('active_trip.vehicle_breakdown', 'Breakdown')}
              </Text>
              <Ionicons name="chevron-forward" size={14} color="#64748b" style={{ marginLeft: 'auto' }} />
            </TouchableOpacity>

            {/* 2. KandyCabs Helpline Pill */}
            <TouchableOpacity
              style={styles.callSupportPillButton}
              onPress={handleCallKandyCabs}
              activeOpacity={0.82}
            >
              <Ionicons name="call" size={16} color="#16a34a" style={{ marginRight: 6 }} />
              <Text
                style={styles.callSupportPillText}
                numberOfLines={1}
              >
                {t('active_trip.call_kandy_cabs', 'KandyCabs')}
              </Text>
              <Ionicons name="chevron-forward" size={14} color="#64748b" style={{ marginLeft: 'auto' }} />
            </TouchableOpacity>
          </View>

          {/* Row 2: Customer Waiting + Start Capsule (Redesigned Pill with Orange Clock & Rounded Gradient CTA) */}
          <View style={styles.waitingCapsuleCombined}>
            <TouchableOpacity
              style={styles.waitingCapsuleNavySide}
              onPress={isWaitingActive ? handleStopWaiting : handleStartWaiting}
              activeOpacity={0.85}
            >
              <Ionicons
                name={isWaitingActive ? 'time' : 'time-outline'}
                size={20}
                color="#FF6500"
                style={{ marginRight: 8 }}
              />
              <Text
                style={styles.waitingCapsuleNavyLabel}
                numberOfLines={1}
              >
                {isWaitingActive
                  ? `${getOrdinal(waitingSessions.length + 1)} Waiting: ${formatTimerDisplay(currentSessionSeconds)}`
                  : waitingSessions.length > 0
                  ? `Customer Waiting (${formatTimerDisplay(totalAccumulatedSeconds)})`
                  : 'Customer Waiting'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={isWaitingActive ? handleStopWaiting : handleStartWaiting}
              activeOpacity={0.88}
              style={styles.waitingStartBtnTouchWrap}
            >
              <LinearGradient
                colors={isWaitingActive ? ['#ef4444', '#dc2626'] : ['#FFA000', '#FF4E00']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0.8 }}
                style={styles.waitingStartBtnGradient}
              >
                <Ionicons
                  name={isWaitingActive ? 'stop' : 'play'}
                  size={13}
                  color="#ffffff"
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.waitingCapsuleActionLabel}>
                  {isWaitingActive ? 'Stop' : 'Start'}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>

          {/* Recorded Sessions Breakdown (Redesigned with Green Accent & Clean Time Range) */}
          {waitingSessions.length > 0 && (
            <View style={styles.waitingRecordedDrawer}>
              <View style={styles.waitingRecordedLeftBar} />
              <View style={styles.waitingRecordedDrawerHeader}>
                <View style={styles.waitingRecordedDot} />
                <Text style={styles.waitingRecordedDrawerTitle}>
                  Recorded Meeting{' '}
                  <Text style={styles.waitingRecordedTotalTime}>
                    {formatTimerDisplay(totalAccumulatedSeconds)}
                  </Text>{' '}
                  <Text style={styles.waitingRecordedSessionCount}>
                    ({waitingSessions.length} {waitingSessions.length === 1 ? 'session' : 'sessions'})
                  </Text>
                </Text>
              </View>

              <View style={styles.waitingSessionsListWrap}>
                {waitingSessions.map((s, idx) => (
                  <View
                    key={s.id || String(idx)}
                    style={[
                      styles.waitingSessionItemRow,
                      idx > 0 && styles.waitingSessionItemRowBorder,
                    ]}
                  >
                    <View style={styles.waitingSessionTimesCol}>
                      <Text style={styles.waitingSessionTimeRangeText} numberOfLines={1}>
                        {formatSessionTimeRange(s)}
                      </Text>
                      <View style={styles.waitingSessionLocationRow}>
                        <Ionicons
                          name="location-sharp"
                          size={12}
                          color="#ef4444"
                          style={{ marginRight: 3, marginTop: 1 }}
                        />
                        <Text style={styles.waitingSessionLocationText} numberOfLines={1}>
                          {s.address || s.location?.address || booking?.pickupAddress || 'Current Location'}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.waitingSessionDurationCol}>
                      <View style={styles.waitingSessionVerticalDivider} />
                      <Text style={styles.waitingSessionDurationText}>
                        {formatSessionDuration(s.durationSeconds)}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>

        {/* Multi-Drop Route Stops Card (if customer selected multiple locations, placed below main destination) */}
        {booking && parseViaStops(booking).length > 0 && (
          <View style={styles.multiStopsCard}>
            <View style={styles.multiStopsHeaderRow}>
              <View style={styles.multiStopsHeaderLeft}>
                <Ionicons name="git-commit-outline" size={17} color="#d97706" />
                <Text style={styles.multiStopsHeaderTitle}>Customer Selected Multiple Locations</Text>
              </View>
            </View>

            <View style={styles.stopsTimelineWrap}>
              {/* Pickup */}
              <View style={styles.timelinePoint}>
                <View style={styles.timelinePickupDot} />
                <View style={styles.timelineContent}>
                  <Text style={styles.timelineAddress}>{booking.pickupAddress}</Text>
                </View>
              </View>

              {/* Each Intermediate Stop */}
              {parseViaStops(booking).map((stopName: string, sIdx: number) => (
                <View key={`active-stop-${sIdx}`}>
                  <View style={styles.timelineConnector} />
                  <View style={styles.timelinePoint}>
                    <View style={styles.timelineViaBadge}>
                      <Text style={styles.timelineViaNum}>{sIdx + 1}</Text>
                    </View>
                    <View style={styles.timelineContent}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={[styles.timelineAddressBold, { flex: 1 }]}>{stopName}</Text>
                        <TouchableOpacity
                          style={styles.navigateStopSmallBtn}
                          onPress={() => {
                            const query = encodeURIComponent(stopName);
                            Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${query}&travelmode=driving`);
                          }}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="navigate" size={12} color="#2563eb" style={{ marginRight: 3 }} />
                          <Text style={styles.navigateStopSmallText}>Navigate</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                </View>
              ))}

              {/* Final Drop */}
              <View style={styles.timelineConnector} />
              <View style={styles.timelinePoint}>
                <View style={styles.timelineDropDot} />
                <View style={styles.timelineContent}>
                  <Text style={styles.timelineAddress}>{booking.dropAddress}</Text>
                </View>
              </View>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Pinned Bottom Complete CTA Bar */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <TouchableOpacity
          style={styles.completeButtonWrap}
          onPress={handleProceedToComplete}
          activeOpacity={0.88}
        >
          <LinearGradient
            colors={['#059669', '#047857']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.completeButtonGradient}
          >
            <Ionicons name="location-sharp" size={20} color="#ffffff" style={{ marginRight: 10 }} />
            <Text style={styles.completeButtonText}>{t('active_trip.reached_destination')}</Text>
            <Ionicons name="arrow-forward" size={20} color="#ffffff" />
          </LinearGradient>
        </TouchableOpacity>
      </View>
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
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  headerBackBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  headerDividerV: {
    width: 1,
    height: 28,
    backgroundColor: '#e2e8f0',
    marginHorizontal: 10,
  },
  headerTextCol: {
    flex: 1,
  },
  headerStepBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16a34a',
  },
  headerLiveRadarText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#16a34a',
    letterSpacing: 0.8,
  },
  headerMainTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0f172a',
    marginTop: 1,
    letterSpacing: -0.2,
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
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
  },
  telemetryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  telemetryIconCircle: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  telemetryTextCol: {
    flex: 1,
  },
  telemetryTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: '#1d63ed',
    letterSpacing: 0.2,
  },
  telemetrySubtitle: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 15,
  },
  telemetryShieldBadge: {
    marginLeft: 8,
  },
  dropCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  dropHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  dropCardLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.6,
  },
  dropAddressText: {
    fontSize: 20,
    fontWeight: '900',
    color: '#0f172a',
    marginBottom: 10,
    letterSpacing: -0.3,
  },
  mapCanvas: {
    height: 220,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 16,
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
  highlightBlack: {
    color: '#0f172a',
    fontWeight: '800',
  },
  navButton: {
    backgroundColor: '#1d63ed',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#1d63ed',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  navBtnLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  navButtonWrap: {
    borderRadius: 25,
    backgroundColor: '#1d4ed8',
    shadowColor: '#1d4ed8',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
  },
  navButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    height: 48,
    borderRadius: 25,
  },
  navIconSection: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navDividerV: {
    width: 1.2,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
    marginHorizontal: 10,
  },
  navButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.1,
    flex: 1,
  },
  emergencyActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
  },
  breakdownPillButton: {
    flex: 1,
    height: 42,
    borderRadius: 22,
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  breakdownPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  callSupportPillButton: {
    flex: 1,
    height: 42,
    borderRadius: 22,
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  callSupportPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  waitingCapsuleCombined: {
    width: '100%',
    height: 48,
    borderRadius: 24,
    backgroundColor: '#0a1728',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    overflow: 'hidden',
    marginTop: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 5,
    elevation: 4,
  },
  waitingCapsuleNavySide: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 8,
  },
  waitingCapsuleNavyLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: -0.1,
  },
  waitingStartBtnTouchWrap: {
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  waitingStartBtnGradient: {
    height: '100%',
    borderRadius: 24,
    paddingHorizontal: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  waitingCapsuleActionLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  waitingRecordedDrawer: {
    marginTop: 10,
    borderRadius: 14,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    position: 'relative',
    paddingVertical: 12,
    paddingHorizontal: 14,
    paddingLeft: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  waitingRecordedLeftBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4.5,
    backgroundColor: '#059669',
    borderTopLeftRadius: 14,
    borderBottomLeftRadius: 14,
  },
  waitingRecordedDrawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  waitingRecordedDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#059669',
    marginRight: 8,
  },
  waitingRecordedDrawerTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#064e3b',
  },
  waitingRecordedTotalTime: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#064e3b',
    fontVariant: ['tabular-nums'],
  },
  waitingRecordedSessionCount: {
    fontSize: 12,
    fontWeight: '500',
    color: '#64748b',
  },
  waitingActiveSessionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dbeafe',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginTop: 8,
    gap: 6,
  },
  waitingActivePulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2563eb',
  },
  waitingActiveBannerText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#1e40af',
  },
  movingAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 8,
  },
  movingAlertTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#92400e',
  },
  movingAlertSub: {
    fontSize: 10,
    color: '#b45309',
  },
  movingAlertBtn: {
    backgroundColor: '#d97706',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  movingAlertBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#ffffff',
  },
  waitingSessionsListWrap: {
    marginTop: 2,
  },
  waitingSessionItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
  },
  waitingSessionItemRowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  waitingSessionTimesCol: {
    flex: 1,
    marginRight: 6,
  },
  waitingSessionTimeRangeText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  waitingSessionLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  waitingSessionLocationText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#475569',
    flex: 1,
  },
  waitingSessionDurationCol: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  waitingSessionVerticalDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#e2e8f0',
    marginRight: 12,
  },
  waitingSessionDurationText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0f172a',
    fontVariant: ['tabular-nums'],
    minWidth: 32,
    textAlign: 'right',
  },
  metaCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  metaItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  metaDivider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginVertical: 10,
  },
  metaLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  metaIconCircle: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaLabel: {
    fontSize: 13.5,
    color: '#64748b',
    fontWeight: '600',
  },
  passengerRightCol: {
    alignItems: 'flex-end',
  },
  passengerNameText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  passengerCallCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    gap: 5,
    marginTop: 4,
  },
  passengerCallText: {
    color: '#059669',
    fontSize: 11.5,
    fontWeight: '800',
  },
  passengerLockedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  passengerLockedText: {
    color: '#64748b',
    fontSize: 10.5,
    fontWeight: '600',
  },
  tripTypeVal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#ea580c',
  },
  pickupRightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    justifyContent: 'flex-end',
    marginLeft: 10,
  },
  pickupLocationVal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f172a',
    textAlign: 'right',
  },
  odometerVal: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  odometerKmUnit: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0f172a',
  },
  bottomBar: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  destinationGuidanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 2,
    marginBottom: 12,
  },
  guidanceIconCircleGreen: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guidanceDividerV: {
    width: 1.2,
    height: 20,
    backgroundColor: '#10b981',
    marginHorizontal: 10,
  },
  destinationGuidanceText: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 17,
    flex: 1,
    fontWeight: '500',
  },
  highlightWhite: {
    color: '#0f172a',
    fontWeight: '800',
  },
  highlightGreenInline: {
    color: '#059669',
    fontWeight: '900',
  },
  completeButtonWrap: {
    borderRadius: 28,
    backgroundColor: '#059669',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  completeButtonGradient: {
    height: 50,
    borderRadius: 28,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  completeDividerV: {
    width: 1.2,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
    marginHorizontal: 12,
  },
  completeButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.5,
    flex: 1,
    textAlign: 'left',
  },
  multiStopsCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#fef3c7',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  multiStopsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#fef3c7',
  },
  multiStopsHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  multiStopsHeaderTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#92400e',
  },
  multiStopsCountPill: {
    backgroundColor: '#fef3c7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  multiStopsCountText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#b45309',
  },
  stopsTimelineWrap: {
    paddingLeft: 4,
  },
  timelinePoint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  timelinePickupDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#16a34a',
    marginTop: 2,
    marginLeft: 3,
  },
  timelineViaBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#fef3c7',
    borderWidth: 1.5,
    borderColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineViaNum: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#92400e',
  },
  timelineDropDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#dc2626',
    marginTop: 2,
    marginLeft: 3,
  },
  timelineConnector: {
    width: 2,
    height: 18,
    backgroundColor: '#fde68a',
    marginLeft: 8,
    marginVertical: 3,
  },
  timelineContent: {
    flex: 1,
  },
  timelineLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#16a34a',
    textTransform: 'uppercase',
  },
  timelineViaLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#b45309',
    textTransform: 'uppercase',
  },
  timelineDropLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#dc2626',
    textTransform: 'uppercase',
  },
  timelineAddress: {
    fontSize: 12.5,
    color: '#334155',
    fontWeight: '600',
    marginTop: 1,
  },
  timelineAddressBold: {
    fontSize: 13,
    color: '#0f172a',
    fontWeight: '700',
    marginTop: 2,
  },
  navigateStopSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  navigateStopSmallText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#2563eb',
  },
  tripDateValBold: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  todayPillActive: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#86efac',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    marginTop: 3,
  },
  todayPillActiveText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#15803d',
  },
  reqsHeadingActive: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  reqPillActive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  reqPillHighlightActive: {},
  reqPillWarningActive: {},
  reqPillInfoActive: {},
  reqLineSeparatorActive: {
    width: 1,
    height: 12,
    backgroundColor: '#cbd5e1',
    marginHorizontal: 8,
    alignSelf: 'center',
  },
  reqPillTextActive: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  reqPillTextHighlightActive: {
    color: '#9a3412',
  },
  reqPillTextWarningActive: {
    color: '#92400e',
  },
  reqPillTextInfoActive: {
    color: '#1d4ed8',
  },
  notesBoxActive: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginTop: 6,
  },
  notesTextActive: {
    flex: 1,
    fontSize: 11,
    fontStyle: 'italic',
    color: '#475569',
  },
});
