import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  SafeAreaView,
  Alert,
  Platform,
  Linking,
  PermissionsAndroid,
  ImageBackground,
  StatusBar,
  Image,
  AppState,
  AppStateStatus,
  Animated,
  useWindowDimensions,
} from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { driverApiClient } from '../lib/api';
import { locationTracker, LocationState } from '../lib/location-tracker';
import { driverRealtimeClient } from '../lib/realtime-client';
import { BookingStatus, parseSafeIsoDate } from '@kandy-cabs/shared';
import { useTranslation } from 'react-i18next';
import {
  SUPPORTED_LANGUAGES,
  changeAppLanguage,
  isNewDriverLangPromptNeeded,
  markNewDriverLangPromptDone,
  clearNewDriverFlag,
} from '../lib/i18n';
import { SlideToAccept } from '../components/SlideToAccept';
import { LanguageSelectionModal } from '../components/LanguageSelectionModal';
import { NotificationsModal } from '../components/NotificationsModal';
import { NewTripsModal, NewTripsPinIcon } from '../components/NewTripsModal';
import { UpcomingTripsModal } from '../components/UpcomingTripsModal';
import { DriverProfileModal } from '../components/DriverProfileModal';
import { DriverVehiclesModal, VehicleData } from '../components/DriverVehiclesModal';
import { LinearGradient } from '../components/SafeLinearGradient';
import {
  getTripInProcessSync,
  getTripInProcess,
  setTripInProcess,
  subscribeTripState,
  isTripVerificationCompletedSync,
  isTripVerificationCompleted,
  setTripVerificationCompleted,
  isTripPickupReachedSync,
  isTripOdometerCompletedSync,
  isTripOdometerCompleted,
  getTripStartDraft,
  clearActiveDriverRoute,
} from '../lib/tripState';
import { getExpiringDocuments } from '../lib/documentExpiry';
import {
  CAPTAIN_AVATAR_BASE64,
  HERO_DRIVER_CARD_BASE64,
  getEmbeddedFleetImage,
} from '../assets/embeddedAssets';
import { getAdminRegisteredDriver, MOHAN_PHOTO_URL } from '../lib/adminDrivers';
import {
  formatTripDateTime,
  parseCustomerRequirements,
  extractCustomerNotes,
  sortTripsByDateTimeAscending,
  isTripPhoneReleased,
  getFleetDisplay,
} from '../lib/tripRequirements';

export function parseViaStops(booking: any): string[] {
  if (!booking) return [];
  const extractFromList = (list: any[]): string[] =>
    list
      .map((s: any) =>
        typeof s === 'string'
          ? s
          : s?.label || s?.address || s?.name || s?.location || s?.place || ''
      )
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0);

  const candidates = [booking.viaStops, booking.stops, booking.intermediateStops, booking.waypoints];
  for (const candidate of candidates) {
    if (Array.isArray(candidate) && candidate.length > 0) {
      const res = extractFromList(candidate);
      if (res.length > 0) return res;
    }
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      try {
        const parsed = JSON.parse(candidate);
        if (Array.isArray(parsed)) {
          const res = extractFromList(parsed);
          if (res.length > 0) return res;
        }
      } catch (_) {
        const parts = candidate.includes('➔')
          ? candidate.split('➔')
          : candidate.includes('->')
          ? candidate.split('->')
          : candidate.split(',');
        const res = parts.map((s: string) => s.trim()).filter((s: string) => s.length > 0);
        if (res.length > 0) return res;
      }
    }
  }

  const texts = [booking.specialRequirements, booking.specialRequests, booking.notes].filter(Boolean);
  for (const t of texts) {
    const match = String(t).match(/(?:Intermediate Stops|Via Stops(?:\s*\(\d+\))?|Stops(?:\s*\(\d+\))?|Via)\s*:\s*([^|;\n]+)/i);
    if (match && match[1]) {
      const parts = match[1].includes('➔')
        ? match[1].split('➔')
        : match[1].includes('->')
        ? match[1].split('->')
        : match[1].split(',');
      const result = parts.map((p) => p.trim()).filter(Boolean);
      if (result.length > 0) return result;
    }
  }
  return [];
}

const parseSafeDate = (val?: string | Date | null): Date | null => {
  if (!val) return null;
  const d = parseSafeIsoDate(val);
  return isNaN(d.getTime()) ? null : d;
};

export default function DriverDashboardScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ openNotifications?: string; inspectionSaved?: string; showLangModal?: string }>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isSmallDevice = windowWidth < 375;
  const { t, i18n } = useTranslation();
  const [driver, setDriver] = useState<any>(null);
  const [payoutInfo, setPayoutInfo] = useState<any>(null);
  const [onlineStatus, setOnlineStatus] = useState(false);
  const [activeBooking, setActiveBooking] = useState<any>(null);
  const [upcomingBookings, setUpcomingBookings] = useState<any[]>([]);
  const [dispatches, setDispatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [acceptedDispatches, setAcceptedDispatches] = useState<Record<string, string>>({});
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [isStartingTrip, setIsStartingTrip] = useState(false);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsState, setGpsState] = useState<LocationState>(locationTracker.getState());
  const [tripInProcessRev, setTripInProcessRev] = useState(0);
  const [isLangModalOpen, setIsLangModalOpen] = useState(false);
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);
  const [isNewTripsModalOpen, setIsNewTripsModalOpen] = useState(false);
  const [isUpcomingTripsModalOpen, setIsUpcomingTripsModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isVehicleModalOpen, setIsVehicleModalOpen] = useState(false);
  const [selectedFleetVehicleIndex, setSelectedFleetVehicleIndex] = useState(0);

  const registeredFleets = React.useMemo(() => {
    if (Array.isArray(driver?.vehicles) && driver.vehicles.length > 0) {
      return driver.vehicles;
    }
    if (driver?.vehicle && driver.vehicle.plateNumber && driver.vehicle.plateNumber !== 'PENDING' && !driver.vehicle.plateNumber.startsWith('KA 01 TR 0000')) {
      return [
        {
          id: driver.vehicle.id || 'veh-1',
          plateNumber: driver.vehicle.plateNumber,
          category: driver.vehicle.category || 'SEDAN',
          carModel: driver.vehicle.model || (driver.vehicle.category === 'SUV' ? 'Toyota Innova Crysta' : 'Maruti Suzuki Dzire'),
          fuelType: driver.vehicle.fuelType || 'DIESEL',
          seatCount: driver.vehicle.seatCount || 4,
          carriageCapacity: 'Yes',
          rcDocUrl: driver.rcDocUrl || 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=800&auto=format&fit=crop&q=80',
          insuranceDocUrl: driver.insuranceDocUrl || 'https://images.unsplash.com/photo-1450133064473-71024230f91b?w=800&auto=format&fit=crop&q=80',
          docDates: driver.docDates,
        }
      ];
    }
    const cleanPhone = (driver?.phone || '').replace(/\D/g, '').slice(-10);
    const adminDriver = cleanPhone ? getAdminRegisteredDriver(cleanPhone) : null;
    if (adminDriver && Array.isArray(adminDriver.vehicles) && adminDriver.vehicles.length > 0) {
      return adminDriver.vehicles;
    }
    return [];
  }, [driver]);

  const safeFleetIdx = Math.min(selectedFleetVehicleIndex, Math.max(0, registeredFleets.length - 1));
  const activeFleetVeh = registeredFleets[safeFleetIdx] || registeredFleets[0];

  const hasVehiclePendingDocs = React.useMemo(() => {
    if (!registeredFleets || registeredFleets.length === 0) return true;
    return registeredFleets.some((v: any) => {
      const docs = [
        v.rcDocUrl,
        v.insuranceDocUrl,
        v.fitnessDocUrl,
        v.taxDocUrl,
        v.permitDocUrl,
        v.pucDocUrl,
      ].filter(Boolean);
      return docs.length < 6;
    });
  }, [registeredFleets]);

  const hasKycPendingDocs = React.useMemo(() => {
    if (!driver) return true;
    if (driver.verificationStatus === 'REJECTED') return true;

    // Check personal driver KYC documents (License, Aadhaar, PAN)
    const hasDriverDocs = Boolean(
      driver.licenseDocUrl &&
      driver.aadhaarDocUrl &&
      driver.panDocUrl
    );
    if (!hasDriverDocs) return true;

    // Check all vehicle compliance documents (6/6 required)
    if (hasVehiclePendingDocs) return true;

    return false;
  }, [driver, hasVehiclePendingDocs]);

  const hasBankPendingDetails = React.useMemo(() => {
    const source = payoutInfo || driver;
    if (!source) return true;
    const method = source.payoutMethod || 'BANK';
    if (method === 'UPI') {
      return !source.payoutUpiId || !String(source.payoutUpiId).trim();
    }
    const hasAcc = Boolean(source.bankAccountNumber && String(source.bankAccountNumber).trim());
    const hasIfsc = Boolean(source.bankIfsc && String(source.bankIfsc).trim());
    return !(hasAcc && hasIfsc);
  }, [payoutInfo, driver]);

  // If opened via notification intent / deep-link query parameter
  useEffect(() => {
    if (params?.openNotifications === 'true') {
      router.push('/notifications');
    }
  }, [params?.openNotifications, router]);

  // If redirected after saving vehicle inspection
  useEffect(() => {
    if (params?.inspectionSaved === 'true') {
      Alert.alert(
        'Vehicle Inspection Saved',
        'Vehicle inspection saved. You can start your trip 30 to 45 minutes before the pickup time according to your location.',
        [{ text: 'OK' }]
      );
      router.setParams({ inspectionSaved: undefined });
    }
  }, [params?.inspectionSaved, router]);

  // Check if initial language selection popup is needed (shown once for new drivers)
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const checkDriverLang = async () => {
        try {
          const cleanPhone = (driver?.phone || '').replace(/\D/g, '').slice(-10);
          if (params?.showLangModal === '1' && active) {
            setTimeout(() => {
              if (active) setIsLangModalOpen(true);
            }, 350);
            return;
          }
          const needed = await isNewDriverLangPromptNeeded(cleanPhone);
          if (needed && active) {
            setTimeout(() => {
              if (active) setIsLangModalOpen(true);
            }, 350);
          }
        } catch (err) {
          console.warn('Driver language prompt check error:', err);
        }
      };

      checkDriverLang();
      return () => {
        active = false;
      };
    }, [driver?.phone, params?.showLangModal])
  );

  // Request runtime notification permission on Android 13+ (API 33+)
  useEffect(() => {
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
    }
  }, []);

  // Immediately hydrate cached driver session to prevent blank/green screen on offline boot
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const cached = await SecureStore.getItemAsync('kandy_cached_driver');
        const cachedVehicles = await SecureStore.getItemAsync('kandy_cached_vehicles');
        let initialVehicles: any[] = [];
        if (cachedVehicles) {
          try {
            const pv = JSON.parse(cachedVehicles);
            if (Array.isArray(pv) && pv.length > 0) initialVehicles = pv;
          } catch (_) {}
        }

        const savedOnlinePref = await SecureStore.getItemAsync('kandy_driver_online_status').catch(() => null);
        if (savedOnlinePref !== null && isMounted) {
          setOnlineStatus(savedOnlinePref === 'true');
        }

        const savedPhone = await SecureStore.getItemAsync('kandy_driver_phone').catch(() => null);

        if (cached && isMounted) {
          const parsed = JSON.parse(cached);
          if (parsed && typeof parsed === 'object') {
            const cleanPhone = (parsed.phone && parsed.phone !== '8888888888') ? parsed.phone.replace(/\D/g, '').slice(-10) : (savedPhone ? savedPhone.replace(/\D/g, '').slice(-10) : '');
            const adminData = cleanPhone ? getAdminRegisteredDriver(cleanPhone) : null;
            const enriched = {
              ...adminData,
              ...parsed,
              fullName: parsed.fullName || adminData?.fullName || '',
              phone: cleanPhone,
              verificationStatus: parsed.verificationStatus || adminData?.verificationStatus || 'PENDING',
              profilePhotoUrl: parsed.profilePhotoUrl || adminData?.profilePhotoUrl,
              vehicles: (initialVehicles.length ? initialVehicles : (parsed.vehicles?.length ? parsed.vehicles : adminData?.vehicles)) || [],
              vehicle: (parsed.vehicle?.plateNumber && parsed.vehicle.plateNumber !== 'PENDING') ? parsed.vehicle : (adminData?.vehicle || null),
              docDates: parsed.docDates || adminData?.docDates,
              expiringDocuments: parsed.expiringDocuments || adminData?.expiringDocuments || [],
            };

            // If this is a new driver and documents have not been submitted, redirect to /documents
            const cachedDocsStr = await SecureStore.getItemAsync('kandy_cached_documents').catch(() => null);
            const isSubmitted = Boolean(
              adminData ||
              cachedDocsStr ||
              enriched.verificationStatus === 'APPROVED' ||
              enriched.licenseDocUrl ||
              enriched.rcDocUrl ||
              enriched.insuranceDocUrl ||
              enriched.profilePhotoUrl ||
              (enriched.licenseNumber && enriched.licenseNumber !== 'PENDING') ||
              (enriched.vehicles && enriched.vehicles.length > 0 && enriched.vehicles[0]?.plateNumber && enriched.vehicles[0]?.plateNumber !== 'PENDING')
            );

            if (!isSubmitted) {
              router.replace('/documents');
              return;
            }

            setDriver((prev: any) => prev || enriched);
            return;
          }
        }

        // Check if documents were recently saved locally
        const cachedDocs = await SecureStore.getItemAsync('kandy_cached_documents');
        if (cachedDocs && isMounted) {
          try {
            const parsedDocs = JSON.parse(cachedDocs);
            if (parsedDocs && parsedDocs.fullName) {
              const cleanSavedPhone = savedPhone ? savedPhone.replace(/\D/g, '').slice(-10) : '';
              const adminData = cleanSavedPhone ? getAdminRegisteredDriver(cleanSavedPhone) : null;
              setDriver((prev: any) => prev || {
                fullName: parsedDocs.fullName || adminData?.fullName || '',
                phone: cleanSavedPhone || adminData?.phone || '',
                licenseNumber: parsedDocs.licenseNumber || adminData?.docDates?.license?.docNumber || 'PENDING',
                verificationStatus: adminData?.verificationStatus || 'PENDING',
                onlineStatus: false,
                profilePhotoUrl: adminData?.profilePhotoUrl,
                vehicles: adminData?.vehicles || initialVehicles || [],
                vehicle: adminData?.vehicle || {
                  plateNumber: parsedDocs.plateNumber || 'PENDING',
                  model: parsedDocs.carModel || 'Sedan',
                  category: parsedDocs.category || 'SEDAN',
                  fuelType: 'DIESEL',
                  seatCount: 4,
                },
                docDates: adminData?.docDates,
              });
              return;
            }
          } catch (_) {}
        }

        // Hydrate registered admin driver if current phone is explicitly in registry
        if (isMounted && savedPhone) {
          const cleanSavedPhone = savedPhone.replace(/\D/g, '').slice(-10);
          const defaultAdmin = getAdminRegisteredDriver(cleanSavedPhone);
          if (defaultAdmin) {
            setDriver((prev: any) => prev || defaultAdmin);
          } else {
            // New driver without cache -> redirect to documents
            router.replace('/documents');
            return;
          }
        }
      } catch (_) {}
    })();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeTripState(() => {
      setTripInProcessRev((r) => r + 1);
    });
    return () => unsub();
  }, []);

  // Bottom Navigation State: 'HOME' | 'MY_TRIPS' | 'SUPPORT' | 'PROFILE'
  const [activeBottomTab, setActiveBottomTab] = useState<'HOME' | 'MY_TRIPS' | 'SUPPORT' | 'PROFILE'>('HOME');

  // Dynamic time-of-day greeting (Good Morning, Good Afternoon, Good Evening)
  const greetingText = useMemo(() => {
    const hours = new Date().getHours();
    if (hours < 12) return t('header.good_morning', 'Good Morning');
    if (hours < 17) return t('header.good_afternoon', 'Good Afternoon');
    return t('header.good_evening', 'Good Evening');
  }, [t]);

  // Top Card Sub-Tab State: 'MY_TRIPS' | 'UPCOMING' | 'HISTORY'
  const [activeCardTab, setActiveCardTab] = useState<'MY_TRIPS' | 'UPCOMING' | 'HISTORY'>('MY_TRIPS');

  const [tripsLoading, setTripsLoading] = useState(false);
  const [tripsLoaded, setTripsLoaded] = useState(false);
  const [driverTrips, setDriverTrips] = useState<any[]>([]);
  const [earningsSummary, setEarningsSummary] = useState<any>({
    totalAllowanceEarned: 0,
    totalPayeeEarned: 0,
    totalEarnings: 0,
    totalSettled: 0,
    totalPending: 0,
    completedTripsCount: 0,
    totalTripsCount: 0,
  });

  // Monthly Earnings State
  const now = new Date();
  const defaultCurrentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(defaultCurrentMonthKey);
  const [monthlyBreakdown, setMonthlyBreakdown] = useState<any[]>([]);
  const [currentMonthSummary, setCurrentMonthSummary] = useState<any>(null);
  const [previousMonthSummary, setPreviousMonthSummary] = useState<any>(null);

  // Dynamically filter trips based on selected billing month
  const filteredTrips = useMemo(() => {
    if (selectedMonthKey === 'ALL') {
      return driverTrips;
    }
    return driverTrips.filter((t) => t.monthKey === selectedMonthKey);
  }, [driverTrips, selectedMonthKey]);

  // Dynamically calculate active KPI summary based on selected billing month
  const activeKpiSummary = useMemo(() => {
    let paidTripsCount = 0;
    let unpaidTripsCount = 0;
    let completedTripsCount = 0;
    filteredTrips.forEach((t) => {
      if (t.status === 'TRIP_COMPLETED') {
        completedTripsCount++;
        if (t.driverPaymentStatus === 'PAID') {
          paidTripsCount++;
        } else {
          unpaidTripsCount++;
        }
      }
    });
    return {
      paidTripsCount,
      unpaidTripsCount,
      completedTripsCount,
    };
  }, [filteredTrips]);

  // Check if any KYC document or driver profile photo is missing (unfilled)
  const hasPendingDocuments = useMemo(() => {
    if (!driver) return false;
    if (driver.verificationStatus === 'APPROVED') return false;
    if (!driver.profilePhotoUrl || !driver.licenseDocUrl || !driver.rcDocUrl || !driver.insuranceDocUrl) {
      return true;
    }
    return false;
  }, [driver]);

  // Aggregate pending status across Vehicle, KYC, Bank Payout, and Documents
  const hasAnyProfilePending = useMemo(() => {
    return Boolean(
      hasVehiclePendingDocs ||
      hasKycPendingDocs ||
      hasBankPendingDetails ||
      hasPendingDocuments
    );
  }, [hasVehiclePendingDocs, hasKycPendingDocs, hasBankPendingDetails, hasPendingDocuments]);

  // Check if driver has a valid real profile photo (disallowing cartoon/emoji pilot avatar)
  const hasValidProfilePhoto = useMemo(() => {
    const url = driver?.profilePhotoUrl;
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (trimmed.includes('base64,iVBORw0KGgoAAAANSUhEUgAAAIQAAACECA') || trimmed === CAPTAIN_AVATAR_BASE64) {
      return false;
    }
    return true;
  }, [driver?.profilePhotoUrl]);

  // Documents expiring within 5 days or already expired
  const expiringDocuments = useMemo(() => {
    if (Array.isArray(driver?.expiringDocuments) && driver.expiringDocuments.length > 0) {
      return driver.expiringDocuments;
    }
    if (driver?.docDates) {
      return getExpiringDocuments(driver.docDates, 5);
    }
    return [];
  }, [driver]);

  // Read notifications tracking from SecureStore
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(new Set());

  const loadReadNotifIds = useCallback(async () => {
    try {
      const stored = await SecureStore.getItemAsync('kandy_read_notifications');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setReadNotifIds(new Set(parsed));
        }
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    loadReadNotifIds();
  }, [loadReadNotifIds]);

  useFocusEffect(
    useCallback(() => {
      loadReadNotifIds();
    }, [loadReadNotifIds])
  );

  // Total unread updates count for header bell notification badge
  const unreadUpdatesCount = useMemo(() => {
    let count = 0;

    // 1. Pending Dispatches (only brand new dispatches, not accepted or declined)
    dispatches.forEach((d) => {
      const bId = d.bookingId || d.booking?.id || d.id;
      const isAccepted =
        d.isAccepted === true ||
        d.status === 'ACCEPTED' ||
        Boolean(acceptedDispatches[d.id]) ||
        Boolean(acceptedDispatches[bId]) ||
        d.booking?.status === BookingStatus.DRIVER_ACCEPTED ||
        d.booking?.status === 'DRIVER_ACCEPTED';
      const isDeclinedOrCancelled =
        d.status === 'DECLINED' ||
        d.status === 'EXPIRED' ||
        d.status === 'CANCELLED' ||
        d.booking?.status === BookingStatus.CANCELLED ||
        d.booking?.status === 'CANCELLED' ||
        d.isCancelRequested === true;

      if (!isAccepted && !isDeclinedOrCancelled) {
        const notifId = `dispatch-${d.id}`;
        if (!readNotifIds.has(notifId)) {
          count++;
        }
      }
    });

    // 2. Active Trip
    if (activeBooking) {
      const notifId = `trip-active-${activeBooking.id}`;
      if (!readNotifIds.has(notifId)) {
        count++;
      }
    }

    // 3. Upcoming Bookings
    upcomingBookings.forEach((ub) => {
      const notifId = `trip-upcoming-${ub.id}`;
      if (!readNotifIds.has(notifId)) {
        count++;
      }
    });

    // 4. KYC Status (Account Under Admin Review or Verified)
    if (driver) {
      const kycNotifId = `kyc-status-${driver.id || 'driver'}-${driver.verificationStatus || 'PENDING'}`;
      if (!readNotifIds.has(kycNotifId)) {
        count++;
      }
    }

    // 5. Expiring or Expired Documents
    expiringDocuments.forEach((ed: any) => {
      const docNotifId = `doc-expiry-${ed.docKey}-${ed.validTo}`;
      if (!readNotifIds.has(docNotifId)) {
        count++;
      }
    });

    // 6. Incomplete / Missing Documents Notice
    if (hasPendingDocuments) {
      const pendingDocNotifId = `pending-docs-${driver?.id || 'driver'}`;
      if (!readNotifIds.has(pendingDocNotifId)) {
        count++;
      }
    }

    return count;
  }, [dispatches, activeBooking, upcomingBookings, driver, expiringDocuments, hasPendingDocuments, readNotifIds]);

  // Check if a trip's pickup time is within 1 day (today, within 24 hours, or past pickup time today)
  const isWithinOneDayOfPickup = useCallback((scheduledAt?: string | Date | null): boolean => {
    if (!scheduledAt) return true;
    const tripDate = parseSafeDate(scheduledAt);
    if (!tripDate || isNaN(tripDate.getTime())) return true;
    const now = new Date();

    // 1. Same calendar day (Today)
    const isToday =
      tripDate.getDate() === now.getDate() &&
      tripDate.getMonth() === now.getMonth() &&
      tripDate.getFullYear() === now.getFullYear();
    if (isToday) return true;

    // 2. Scheduled time has arrived or passed
    const diffMs = tripDate.getTime() - now.getTime();
    if (diffMs <= 0) return true;

    // 3. Within 24 hours (1 day) of pickup time
    const diffHours = diffMs / (1000 * 60 * 60);
    return diffHours <= 24;
  }, []);

  // Combined list of all assigned/accepted bookings for this driver (including past-pickup trips)
  const allUpcomingTrips = useMemo(() => {
    const list: any[] = [];

    if (
      activeBooking &&
      activeBooking.status !== BookingStatus.TRIP_COMPLETED &&
      activeBooking.status !== 'COMPLETED' &&
      activeBooking.status !== BookingStatus.CANCELLED &&
      activeBooking.status !== 'CANCELLED'
    ) {
      list.push(activeBooking);
    }
    (upcomingBookings || []).forEach((ub) => {
      if (
        ub &&
        !list.some((item) => item.id === ub.id || item.humanReadableRef === ub.humanReadableRef) &&
        ub.status !== BookingStatus.TRIP_COMPLETED &&
        ub.status !== 'COMPLETED' &&
        ub.status !== BookingStatus.CANCELLED &&
        ub.status !== 'CANCELLED'
      ) {
        list.push(ub);
      }
    });
    return sortTripsByDateTimeAscending(list, activeBooking);
  }, [activeBooking, upcomingBookings, tripInProcessRev]);

  // Trips where customer phone is released (ready to start with slide to start trip)
  const phoneReleasedTrips = useMemo(() => {
    return sortTripsByDateTimeAscending(
      allUpcomingTrips.filter((trip) => isTripPhoneReleased(trip, activeBooking)),
      activeBooking
    );
  }, [allUpcomingTrips, activeBooking, tripInProcessRev]);

  // Trips strictly in Accepted Booking (exclude any trip already in Assigned Booking or already started)
  const acceptedOnlyTrips = useMemo(() => {
    const assignedIds = new Set(phoneReleasedTrips.map((t: any) => t?.id).filter(Boolean));
    return allUpcomingTrips.filter(
      (trip) =>
        !assignedIds.has(trip?.id) &&
        !isTripPhoneReleased(trip, activeBooking) &&
        trip?.status !== BookingStatus.TRIP_STARTED &&
        trip?.status !== BookingStatus.DRIVER_EN_ROUTE &&
        trip?.status !== 'TRIP_STARTED' &&
        trip?.status !== 'DRIVER_EN_ROUTE'
    );
  }, [allUpcomingTrips, phoneReleasedTrips, activeBooking, tripInProcessRev]);

  // Trips scheduled closer before 1 day (today, or within ~24h) — excluding Assigned Booking trips
  const upcomingWithinOneDayTrips = useMemo(() => {
    return acceptedOnlyTrips.filter((trip) => isWithinOneDayOfPickup(trip?.scheduledAt));
  }, [acceptedOnlyTrips, isWithinOneDayOfPickup]);

  // Helper to check if a booking is accepted or has a pending driver cancellation request
  const isBookingAcceptedOrCancelPending = useCallback((b: any) => {
    if (!b) return false;
    const cancelReqEvent = b.tripEvents?.find((e: any) => e.type === 'DRIVER_CANCEL_REQUESTED');
    const cancelAppEvent = b.tripEvents?.find((e: any) => e.type === 'DRIVER_CANCEL_APPROVED');
    const hasCancelRequested =
      Boolean(b.isCancelRequested) ||
      (Boolean(cancelReqEvent) &&
        (!cancelAppEvent || new Date(cancelReqEvent.createdAt) > new Date(cancelAppEvent.createdAt)));

    return (
      b.status === BookingStatus.DRIVER_ACCEPTED ||
      b.status === 'DRIVER_ACCEPTED' ||
      Boolean(acceptedDispatches[b.id]) ||
      Boolean(acceptedDispatches[b.humanReadableRef]) ||
      hasCancelRequested
    );
  }, [acceptedDispatches]);

  // Trips shown inside New Trips modal:
  // ONLY pending unaccepted dispatches from admin awaiting driver action (Accept or Decline)
  // Already accepted trips belong strictly in Upcoming Trips or as active trip on Dashboard
  const newTripsList = useMemo(() => {
    return (dispatches || []).filter((d: any) => {
      const b = d.booking || {};
      const bId = d.bookingId || b.id || d.id;

      // 1. If assigned to ANOTHER driver, do NOT show it!
      if (b.assignedDriverId && driver?.id && b.assignedDriverId !== driver.id) {
        return false;
      }

      // 2. If booking is already accepted or active/completed by someone else
      if (
        b.status &&
        b.status !== BookingStatus.PENDING_ADMIN &&
        b.status !== BookingStatus.DISPATCHED &&
        b.status !== 'PENDING_ADMIN' &&
        b.status !== 'DISPATCHED' &&
        b.status !== 'PENDING'
      ) {
        return false;
      }

      const isAccepted =
        d.isAccepted === true ||
        d.status === 'ACCEPTED' ||
        Boolean(acceptedDispatches[d.id]) ||
        Boolean(acceptedDispatches[bId]) ||
        b.status === BookingStatus.DRIVER_ACCEPTED ||
        b.status === 'DRIVER_ACCEPTED';
      const isDeclinedOrCancelled =
        d.status === 'DECLINED' ||
        d.status === 'EXPIRED' ||
        d.status === 'CANCELLED' ||
        b.status === BookingStatus.CANCELLED ||
        b.status === 'CANCELLED';

      return !isAccepted && !isDeclinedOrCancelled;
    });
  }, [dispatches, acceptedDispatches, driver?.id]);

  // Only count brand new dispatches assigned by admin that are awaiting driver action
  // Do NOT show count / badge if trip is accepted, declined, cancelled, or pending admin cancellation
  const pendingNewTripsCount = useMemo(() => {
    return (dispatches || []).filter((d: any) => {
      const b = d.booking || {};
      const bId = d.bookingId || b.id || d.id;

      // 1. If assigned to ANOTHER driver, do NOT count it!
      if (b.assignedDriverId && driver?.id && b.assignedDriverId !== driver.id) {
        return false;
      }

      // 2. If booking is already accepted or active/completed by someone else
      if (
        b.status &&
        b.status !== BookingStatus.PENDING_ADMIN &&
        b.status !== BookingStatus.DISPATCHED &&
        b.status !== 'PENDING_ADMIN' &&
        b.status !== 'DISPATCHED' &&
        b.status !== 'PENDING'
      ) {
        return false;
      }

      const isAccepted =
        d.isAccepted === true ||
        d.status === 'ACCEPTED' ||
        Boolean(acceptedDispatches[d.id]) ||
        Boolean(acceptedDispatches[bId]) ||
        b.status === BookingStatus.DRIVER_ACCEPTED ||
        b.status === 'DRIVER_ACCEPTED';
      const isDeclinedOrCancelled =
        d.status === 'DECLINED' ||
        d.status === 'EXPIRED' ||
        d.status === 'CANCELLED' ||
        b.status === BookingStatus.CANCELLED ||
        b.status === 'CANCELLED' ||
        d.isCancelRequested === true;

      return !isAccepted && !isDeclinedOrCancelled;
    }).length;
  }, [dispatches, acceptedDispatches, driver?.id]);

  // Detailed document verification status for KYC verification card
  const verificationDocs = useMemo(() => {
    // Only marked complete when document file/image is actually attached and present
    const isProfileDone = Boolean(driver?.profilePhotoUrl && String(driver.profilePhotoUrl).trim().length > 0);
    const isLicenseDone = Boolean(driver?.licenseDocUrl && String(driver.licenseDocUrl).trim().length > 0);
    const isRcDone = Boolean(driver?.rcDocUrl && String(driver.rcDocUrl).trim().length > 0);
    const isInsuranceDone = Boolean(driver?.insuranceDocUrl && String(driver.insuranceDocUrl).trim().length > 0);

    const docs: Array<{
      id: string;
      title: string;
      icon: 'person' | 'card' | 'car' | 'shield-checkmark';
      isCompleted: boolean;
    }> = [
      {
        id: 'profile',
        title: t('profile.profile_photo'),
        icon: 'person',
        isCompleted: isProfileDone,
      },
      {
        id: 'license',
        title: t('profile.driving_license'),
        icon: 'card',
        isCompleted: isLicenseDone,
      },
      {
        id: 'rc',
        title: t('profile.rc_book'),
        icon: 'car',
        isCompleted: isRcDone,
      },
      {
        id: 'insurance',
        title: t('profile.insurance'),
        icon: 'shield-checkmark',
        isCompleted: isInsuranceDone,
      },
    ];

    const completedCount = docs.filter((d) => d.isCompleted).length;
    return { docs, completedCount, totalCount: docs.length };
  }, [driver, i18n.language, t]);

  // Listen to live GPS changes directly from device hardware/emulator
  useEffect(() => {
    const unsub = locationTracker.addListener((lat, lng, state) => {
      if (lat != null && lng != null) {
        setCurrentCoords({ lat, lng });
      }
      setGpsState(state);
    });
    return () => unsub();
  }, []);

  const isFetchingRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const tripsLoadedRef = useRef(tripsLoaded);
  tripsLoadedRef.current = tripsLoaded;

  const handleSessionExpired = useCallback(async (msg?: string) => {
    try {
      await locationTracker.stopTracking();
      await driverApiClient.auth.logout();
    } catch (_) {}
    Alert.alert(
      'Account Deactivated',
      msg || 'Your driver account has been deactivated or removed by Admin. Please contact support.',
      [
        {
          text: 'OK',
          onPress: () => router.replace('/login'),
        },
      ],
      { cancelable: false }
    );
  }, [router]);

  const fetchDriverData = useCallback(async (isManualRetry: boolean = false) => {
    // Prevent simultaneous in-flight fetches
    if (isFetchingRef.current) {
      pendingRefreshRef.current = true;
      return;
    }

    isFetchingRef.current = true;
    if (isManualRetry) {
      setIsRetrying(true);
      setConnectionError(null);
    }
    try {
      const [statusRes, dispatchRes, payoutRes] = await Promise.all([
        driverApiClient.fetch('/api/driver/status', { timeoutMs: 20000 } as any),
        driverApiClient.fetch('/api/driver/dispatches', { timeoutMs: 20000 } as any).catch(() => ({ success: false, dispatches: [] })),
        driverApiClient.fetch('/api/driver/payout', { timeoutMs: 15000 } as any).catch(() => null),
      ]);

      if (payoutRes && payoutRes.success && payoutRes.payout) {
        setPayoutInfo(payoutRes.payout);
      }

      if (statusRes && statusRes.success && statusRes.driver) {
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
        const hasSubmitted =
          d.verificationStatus === 'APPROVED' ||
          d.verificationStatus === 'REJECTED' ||
          (d.verificationStatus === 'PENDING' && docsSubmitted);

        const cleanPhone = (d.phone || '').replace(/\D/g, '').slice(-10);
        const adminData = cleanPhone ? getAdminRegisteredDriver(cleanPhone) : null;

        if (!hasSubmitted && !adminData) {
          // New driver must submit KYC documents & details first (only redirect when dashboard is active)
          if (isDashboardFocusedRef.current) {
            router.replace('/documents');
          }
          return;
        }

        const mergedDriver = adminData
          ? {
              ...adminData,
              ...d,
              fullName: d.fullName && d.fullName !== 'Driver Partner' ? d.fullName : adminData.fullName,
              profilePhotoUrl: d.profilePhotoUrl || adminData.profilePhotoUrl,
              verificationStatus: d.verificationStatus || adminData.verificationStatus,
              vehicle: d.vehicle || adminData.vehicle,
              vehicles: d.vehicles?.length ? d.vehicles : adminData.vehicles,
              docDates: d.docDates || adminData.docDates,
              expiringDocuments: d.expiringDocuments || adminData.expiringDocuments,
            }
          : d;

        setDriver(mergedDriver);
        setConnectionError(null);
        try {
          const raw = JSON.stringify(mergedDriver);
          if (raw.length < 2048) {
            await SecureStore.setItemAsync('kandy_cached_driver', raw);
          } else {
            const slim = {
              id: mergedDriver.id,
              fullName: mergedDriver.fullName,
              phone: mergedDriver.phone,
              profilePhotoUrl: mergedDriver.profilePhotoUrl,
              verificationStatus: mergedDriver.verificationStatus,
              vehicle: mergedDriver.vehicle ? {
                model: mergedDriver.vehicle.model,
                plateNumber: mergedDriver.vehicle.plateNumber,
                category: mergedDriver.vehicle.category,
              } : null,
            };
            await SecureStore.setItemAsync('kandy_cached_driver', JSON.stringify(slim));
          }
        } catch (_) {}
        const savedOnlinePref = await SecureStore.getItemAsync('kandy_driver_online_status').catch(() => null);
        const resolvedOnline = typeof statusRes.driver.onlineStatus === 'boolean' ? statusRes.driver.onlineStatus : (savedOnlinePref === 'true');
        setOnlineStatus(resolvedOnline);
        if (typeof statusRes.driver.onlineStatus === 'boolean') {
          SecureStore.setItemAsync('kandy_driver_online_status', statusRes.driver.onlineStatus ? 'true' : 'false').catch(() => {});
        }
        if (adminData && (d.fullName === 'Driver Partner' || !d.vehicle?.plateNumber)) {
          driverApiClient.fetch('/api/driver/documents', {
            method: 'POST',
            body: JSON.stringify({
              fullName: adminData.fullName,
              plateNumber: adminData.vehicle?.plateNumber || adminData.vehicleNumber,
              category: adminData.vehicle?.category || 'SEDAN',
              carModel: adminData.vehicle?.model || 'Sedan',
              profilePhotoUrl: adminData.profilePhotoUrl,
              licenseNumber: adminData.docDates?.license?.docNumber || 'KA-01-2023-0095874',
            }),
          }).catch(() => {});
        }
        setActiveBooking((prev: any) => {
          if (!statusRes.activeBooking) return null;
          const prevHasPending =
            prev?.isCancelRequested &&
            (prev?.id === statusRes.activeBooking.id ||
              prev?.humanReadableRef === statusRes.activeBooking.humanReadableRef);
          return {
            ...statusRes.activeBooking,
            ...(prevHasPending ? { isCancelRequested: true, cancelReason: prev.cancelReason } : {}),
          };
        });
        setUpcomingBookings((prev) => {
          const fresh = sortTripsByDateTimeAscending(statusRes.upcomingBookings || [], statusRes.activeBooking);
          return fresh.map((b: any) => {
            const match = prev.find(
              (p) => p.id === b.id || (p.humanReadableRef && p.humanReadableRef === b.humanReadableRef)
            );
            if (match?.isCancelRequested) {
              return { ...b, isCancelRequested: true, cancelReason: match.cancelReason };
            }
            return b;
          });
        });

        await Promise.all(
          (statusRes.upcomingBookings || []).map((b: any) => (b?.id ? getTripInProcess(b.id) : Promise.resolve(false)))
        );

        if (statusRes.activeBooking) {
          const isStarted =
            statusRes.activeBooking.status === BookingStatus.TRIP_STARTED ||
            statusRes.activeBooking.status === 'TRIP_STARTED' ||
            statusRes.activeBooking.status === 'IN_PROGRESS';
          if (isStarted) {
            await setTripInProcess(statusRes.activeBooking.id, true);
          } else {
            await getTripInProcess(statusRes.activeBooking.id);
          }
        }

        // Start/Stop GPS tracking based on online and trip status
        if (statusRes.driver.onlineStatus) {
          const isTripActiveOrEnRoute =
            statusRes.activeBooking &&
            (statusRes.activeBooking.status === BookingStatus.TRIP_STARTED ||
              statusRes.activeBooking.status === 'TRIP_STARTED' ||
              statusRes.activeBooking.status === 'IN_PROGRESS' ||
              statusRes.activeBooking.status === BookingStatus.DRIVER_EN_ROUTE ||
              statusRes.activeBooking.status === 'DRIVER_EN_ROUTE' ||
              getTripInProcessSync(statusRes.activeBooking.id));

          if (isTripActiveOrEnRoute) {
            locationTracker.startActiveTripTracking(statusRes.activeBooking.id);
          } else {
            locationTracker.startIdleTracking();
          }
        } else {
          locationTracker.stopTracking();
        }
      } else if (statusRes && statusRes.success === false) {
        if (
          statusRes.message?.includes('deactivated') ||
          statusRes.message?.includes('deleted')
        ) {
          handleSessionExpired(statusRes.message);
          return;
        } else {
          setConnectionError(statusRes.message || 'Unable to connect to server');
        }
      }

      if (dispatchRes && dispatchRes.success) {
        setDispatches(sortTripsByDateTimeAscending(dispatchRes.dispatches || []));
      }
    } catch (err: any) {
      console.warn('[DriverDashboard] Failed to fetch driver data:', err);
      if (
        err.message?.includes('deactivated') ||
        err.message?.includes('deleted')
      ) {
        handleSessionExpired(err.message);
        return;
      }

      // Offline Resilience: Auto-hydrate cached driver session so driver is never blocked by timeout
      try {
        const cached = await SecureStore.getItemAsync('kandy_cached_driver');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && typeof parsed === 'object') {
            setDriver((prev: any) => prev || parsed);
          }
        }
      } catch (_) {}

      setConnectionError(
        err.message?.includes('timed out')
          ? 'Network is slow. Showing offline cached dashboard.'
          : err.message || 'Unable to reach Kandy Cabs server. Please check your connection.'
      );
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
      setIsRetrying(false);

      // Perform at most one follow-up refresh if another request arrived while in flight
      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        fetchDriverData();
      }
    }
  }, [handleSessionExpired]);

  const [isDashboardFocused, setIsDashboardFocused] = useState(true);
  const isDashboardFocusedRef = useRef(true);

  useFocusEffect(
    useCallback(() => {
      isDashboardFocusedRef.current = true;
      setIsDashboardFocused(true);
      clearActiveDriverRoute();
      fetchDriverData();
      return () => {
        isDashboardFocusedRef.current = false;
        setIsDashboardFocused(false);
      };
    }, [fetchDriverData])
  );

  // Coalesced / Debounced fetch trigger for rapid bursts of SSE events or reconnects
  const triggerDebouncedFetch = useCallback((delayMs: number = 600) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (delayMs <= 0) {
      fetchDriverData();
      return;
    }

    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      fetchDriverData();
    }, delayMs);
  }, [fetchDriverData]);

  const fetchTripsData = useCallback(async (force: boolean = false) => {
    if (tripsLoading) return;
    if (tripsLoaded && !force) return;

    setTripsLoading(true);
    try {
      const tripsRes = await driverApiClient.fetch('/api/driver/trips').catch(() => ({ success: false, trips: [] }));
      if (tripsRes.success) {
        setDriverTrips(tripsRes.trips || []);
        if (tripsRes.summary) {
          setEarningsSummary(tripsRes.summary);
        }
        if (tripsRes.monthlyBreakdown) {
          setMonthlyBreakdown(tripsRes.monthlyBreakdown);
        }
        if (tripsRes.currentMonthSummary) {
          setCurrentMonthSummary(tripsRes.currentMonthSummary);
        }
        if (tripsRes.previousMonthSummary) {
          setPreviousMonthSummary(tripsRes.previousMonthSummary);
        }
        setTripsLoaded(true);
      }
    } catch (err) {
      console.error('Failed to fetch trips data:', err);
    } finally {
      setTripsLoading(false);
    }
  }, [tripsLoading, tripsLoaded]);

  // Lazy-load trip history only when MY_TRIPS tab is opened
  useEffect(() => {
    if (activeBottomTab === 'MY_TRIPS' && !tripsLoaded && !tripsLoading) {
      fetchTripsData();
    }
  }, [activeBottomTab, tripsLoaded, tripsLoading, fetchTripsData]);

  useEffect(() => {
    // Initial fetch on mount
    fetchDriverData();

    // Start Realtime SSE Stream (guaranteed singleton connection)
    driverRealtimeClient.start();

    const unsubNew = driverRealtimeClient.on('DISPATCH_NEW', (newDispatch: any) => {
      if (!isDashboardFocusedRef.current) return;
      // If dispatch lacks populated booking relation, fetch complete dispatch records
      if (!newDispatch?.booking) {
        triggerDebouncedFetch(200);
        return;
      }
      setDispatches((prev) => {
        if (prev.some((d) => d.id === newDispatch.id)) return prev;
        return sortTripsByDateTimeAscending([newDispatch, ...prev]);
      });
      // Admin dispatched trip: rendered directly on home screen below driver profile
      // Modal is reserved for Assigned Booking (trips ready to start)
    });

    const unsubRevoke = driverRealtimeClient.on('DISPATCH_REVOKED', (data: any) => {
      const revBId = data?.bookingId;
      const revDId = data?.dispatchId;
      setDispatches((prev) =>
        prev.filter((d) => {
          if (revDId && d.id === revDId) return false;
          if (revBId && (d.bookingId === revBId || d.booking?.id === revBId || d.id === revBId)) return false;
          return true;
        })
      );
    });

    const unsubTrip = driverRealtimeClient.on('TRIP_STATUS', (payload: any) => {
      if (!isDashboardFocusedRef.current) return;
      // Admin approved driver cancellation request -> unassign and remove from driver view
      if (payload && (payload.status === 'DRIVER_CANCEL_APPROVED' || payload.unassigned)) {
        const targetId = payload.bookingId;
        setDispatches((prev) =>
          prev.filter(
            (d) =>
              d.id !== targetId &&
              d.bookingId !== targetId &&
              d.booking?.id !== targetId &&
              d.booking?.humanReadableRef !== targetId
          )
        );
        setActiveBooking((prev: any) =>
          prev?.id === targetId || prev?.humanReadableRef === targetId ? null : prev
        );
        setUpcomingBookings((prev) =>
          prev.filter((b) => b.id !== targetId && b.humanReadableRef !== targetId)
        );
        setAcceptedDispatches((prev) => {
          const next = { ...prev };
          delete next[targetId];
          return next;
        });
        Alert.alert(
          'Cancellation Approved',
          'Admin has accepted your cancellation request. The ride has been removed from your assignments.'
        );
      }

      // Instant alert when customer updates an already-dispatched/assigned trip
      if (payload && payload.customerTripUpdated) {
        Alert.alert(
          `Trip Updated (${payload.humanReadableRef || 'Booking'})`,
          payload.summary || 'The customer has updated trip details. Your trip card has been refreshed.'
        );
        triggerDebouncedFetch(50);
        fetchTripsData(true);
        return;
      }

      // 0ms instant optimistic sync on phone release broadcast
      if (payload && payload.bookingId && typeof payload.customerPhoneReleased === 'boolean') {
        setActiveBooking((prev: any) => {
          if (prev && prev.id === payload.bookingId) {
            return {
              ...prev,
              customerPhoneReleased: payload.customerPhoneReleased,
            };
          }
          return prev;
        });
      }
      // Coalesce rapid trip status updates
      triggerDebouncedFetch(250);
      if (tripsLoadedRef.current) {
        fetchTripsData(true);
      }
    });

    const unsubProfile = driverRealtimeClient.on('PROFILE_UPDATED', (data: any) => {
      if (data?.accountDeleted) {
        handleSessionExpired('Your driver account has been deactivated or removed by Admin.');
      } else if (isDashboardFocusedRef.current) {
        triggerDebouncedFetch(200);
      }
    });

    // Low-frequency 60s safety resync ONLY when WebSocket is disconnected (0 polling when WS is healthy)
    const interval = setInterval(() => {
      if (!isDashboardFocusedRef.current) return;
      if (driverRealtimeClient.isConnected()) return;
      triggerDebouncedFetch(0);
    }, 60000);

    // AppState listener for background / foreground transitions
    const appStateSubscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        driverRealtimeClient.start();
        if (isDashboardFocusedRef.current) {
          triggerDebouncedFetch(500);
        }
      }
    });

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      unsubNew();
      unsubRevoke();
      unsubTrip();
      unsubProfile();
      clearInterval(interval);
      appStateSubscription.remove();
      driverRealtimeClient.stop();
    };
  }, [fetchDriverData, fetchTripsData, triggerDebouncedFetch, handleSessionExpired]);

  const isTogglingDutyRef = useRef(false);

  const handleToggleOnline = async (val: boolean) => {
    // Prevent double taps while a toggle request is already in progress
    if (isTogglingDutyRef.current) return;

    // Block going online if driver profile is not approved by Admin
    if (val && driver?.verificationStatus !== 'APPROVED') {
      const isRejected = driver?.verificationStatus === 'REJECTED';
      setOnlineStatus(false);
      Alert.alert(
        'Profile Not Approved',
        isRejected
          ? 'Admin has not approved your profile. Please update and re-upload your documents in the Documents & KYC section.'
          : 'Admin has not approved your profile yet. You will be able to go online once your profile and KYC documents are approved by admin.',
        [
          { text: 'OK', style: 'cancel' },
          {
            text: 'View Documents',
            onPress: () => router.push('/documents'),
          },
        ]
      );
      return;
    }

    isTogglingDutyRef.current = true;

    // 1. INSTANT 0ms OPTIMISTIC UI FLIP (Provides immediate tactile visual response)
    const prevStatus = onlineStatus;
    setOnlineStatus(val);
    try {
      await SecureStore.setItemAsync('kandy_driver_online_status', val ? 'true' : 'false');
    } catch (_) {}

    // 2. Hardware / Location Permission Checks (Graceful & Non-blocking)
    if (val) {
      if (gpsState.status === 'SERVICES_DISABLED') {
        Alert.alert(
          'Location Services Recommended',
          'GPS/Location Services are currently disabled on your device. Please enable GPS in your device settings to receive real-time ride dispatches along your route.',
          [
            { text: 'Later', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: () => locationTracker.openLocationSettings(),
            },
          ]
        );
      } else if (gpsState.status === 'PERMISSION_DENIED' || gpsState.status === 'NOT_STARTED') {
        try {
          await locationTracker.requestPermissions();
        } catch (_) {}
      }

      try {
        locationTracker.startIdleTracking();
      } catch (_) {}
    } else {
      try {
        locationTracker.stopTracking();
      } catch (_) {}
    }

    // 3. Background server synchronization with resilient offline tolerance
    try {
      const res = await driverApiClient.fetch('/api/driver/toggle-online', {
        method: 'PATCH',
        body: JSON.stringify({ onlineStatus: val }),
      });
      if (res && res.success && typeof res.onlineStatus === 'boolean') {
        setOnlineStatus(res.onlineStatus);
        await SecureStore.setItemAsync('kandy_driver_online_status', res.onlineStatus ? 'true' : 'false').catch(() => {});
      }
    } catch (err: any) {
      if (err?.status === 403) {
        setOnlineStatus(false);
        await SecureStore.setItemAsync('kandy_driver_online_status', 'false').catch(() => {});
        try {
          locationTracker.stopTracking();
        } catch (_) {}
        Alert.alert(
          'Profile Not Approved',
          err?.message || 'Admin has not approved your profile yet. You will be able to go online once approved by admin.',
          [
            { text: 'OK', style: 'cancel' },
            {
              text: 'View Documents',
              onPress: () => router.push('/documents'),
            },
          ]
        );
      } else {
        // Keep optimistic online state active locally even if server/network times out
        console.warn('Background toggle-online sync (running resiliently):', err?.message || err);
      }
    } finally {
      isTogglingDutyRef.current = false;
    }
  };

  const handleAcceptDispatch = async (dispatchId: string, bookingId: string) => {
    if (driver?.verificationStatus !== 'APPROVED') {
      Alert.alert(
        'Account Pending Approval',
        'Your profile and KYC documents are under review by Admin. You cannot accept or start rides until your account is approved.'
      );
      return;
    }
    setAcceptingId(dispatchId);
    try {
      const res = await driverApiClient.fetch('/api/driver/dispatches/accept', {
        method: 'POST',
        body: JSON.stringify({ dispatchId, bookingId }),
      });

      if (res.success && res.booking) {
        const acceptedBId = res.booking.id || bookingId;
        // Transform the button on this dispatch card immediately to VERIFICATION / ACCEPTED
        setAcceptedDispatches((prev) => ({
          ...prev,
          [dispatchId]: acceptedBId,
          [acceptedBId]: acceptedBId,
          [bookingId]: acceptedBId,
        }));

        // Keep the dispatch in New Trips modal marked as ACCEPTED BY DRIVER
        setDispatches((prev) =>
          prev.map((d) => {
            if (d.id === dispatchId || d.bookingId === bookingId || d.booking?.id === bookingId) {
              return {
                ...d,
                status: 'ACCEPTED',
                isAccepted: true,
                booking: { ...(d.booking || {}), ...res.booking, status: 'DRIVER_ACCEPTED' },
              };
            }
            return d;
          })
        );

        if (currentTrip) {
          // If already on an active trip, add to upcoming queue
          setUpcomingBookings((prev) => {
            const filtered = prev.filter((b) => b.id !== acceptedBId);
            return sortTripsByDateTimeAscending([...filtered, res.booking]);
          });
        } else {
          setActiveBooking(res.booking);
        }
        fetchDriverData();
      } else if (res.alreadyTaken) {
        const targetBId = bookingId || dispatchId;
        setDispatches((prev) =>
          prev.filter(
            (d) =>
              d.id !== dispatchId &&
              d.bookingId !== targetBId &&
              d.booking?.id !== targetBId &&
              d.id !== targetBId
          )
        );
        Alert.alert(
          'Ride Unavailable',
          'This ride was already accepted by another driver.'
        );
        fetchDriverData();
      }
    } catch (err: any) {
      if (err.status === 409) {
        const targetBId = bookingId || dispatchId;
        setDispatches((prev) =>
          prev.filter(
            (d) =>
              d.id !== dispatchId &&
              d.bookingId !== targetBId &&
              d.booking?.id !== targetBId &&
              d.id !== targetBId
          )
        );
        Alert.alert('Ride Taken', 'This ride was already accepted by another driver.');
      } else {
        Alert.alert('Error', err.message || 'Failed to accept dispatch');
      }
      fetchDriverData();
    } finally {
      setAcceptingId(null);
    }
  };

  const handleDeclineDispatch = async (dispatchId: string, bookingId: string, reason?: string) => {
    setDecliningId(dispatchId);

    const isAcceptedRide =
      Boolean(acceptedDispatches[bookingId]) ||
      Boolean(acceptedDispatches[dispatchId]) ||
      activeBooking?.id === bookingId ||
      activeBooking?.humanReadableRef === bookingId ||
      upcomingBookings?.some((b) => b.id === bookingId || b.humanReadableRef === bookingId);

    try {
      const res: any = await driverApiClient.fetch('/api/driver/dispatches/decline', {
        method: 'POST',
        body: JSON.stringify({ dispatchId, bookingId, reason: reason || 'Declined by driver' }),
      });

      if (res && res.pendingApproval) {
        // Driver requested cancellation of an accepted ride: keep in trips list marked as pending admin approval
        const newEvent = {
          type: 'DRIVER_CANCEL_REQUESTED',
          payloadJson: { reason, timestamp: new Date().toISOString() },
          createdAt: new Date().toISOString(),
        };

        setDispatches((prev) =>
          prev.map((d) => {
            const match =
              d.id === dispatchId ||
              d.bookingId === bookingId ||
              d.booking?.id === bookingId ||
              d.booking?.humanReadableRef === bookingId;
            if (match) {
              return {
                ...d,
                isCancelRequested: true,
                cancelReason: reason,
                booking: {
                  ...(d.booking || {}),
                  isCancelRequested: true,
                  cancelReason: reason,
                  tripEvents: [newEvent, ...(d.booking?.tripEvents || [])],
                },
              };
            }
            return d;
          })
        );

        setActiveBooking((prev: any) => {
          if (
            prev &&
            (prev.id === bookingId ||
              prev.humanReadableRef === bookingId ||
              `dispatch-${prev.id}` === dispatchId)
          ) {
            return {
              ...prev,
              isCancelRequested: true,
              cancelReason: reason,
              tripEvents: [newEvent, ...(prev.tripEvents || [])],
            };
          }
          return prev;
        });

        setUpcomingBookings((prev) =>
          prev.map((b) => {
            if (
              b.id === bookingId ||
              b.humanReadableRef === bookingId ||
              `dispatch-${b.id}` === dispatchId
            ) {
              return {
                ...b,
                isCancelRequested: true,
                cancelReason: reason,
                tripEvents: [newEvent, ...(b.tripEvents || [])],
              };
            }
            return b;
          })
        );

        fetchDriverData();
        return res;
      }

      // Normal decline (not yet accepted): remove immediately
      setDispatches((prev) =>
        prev.filter(
          (d) =>
            d.id !== dispatchId &&
            d.bookingId !== bookingId &&
            d.booking?.id !== bookingId &&
            d.booking?.humanReadableRef !== bookingId
        )
      );
      setAcceptedDispatches((prev) => {
        const next = { ...prev };
        delete next[dispatchId];
        delete next[bookingId];
        return next;
      });
      setActiveBooking((prev: any) =>
        prev?.id === bookingId || prev?.humanReadableRef === bookingId ? null : prev
      );
      setUpcomingBookings((prev) =>
        prev.filter((b) => b.id !== bookingId && b.humanReadableRef !== bookingId)
      );
      fetchDriverData();
      return res;
    } catch (err: any) {
      if (isAcceptedRide) {
        setActiveBooking((prev: any) =>
          prev ? { ...prev, isCancelRequested: true, cancelReason: reason } : prev
        );
      } else {
        setDispatches((prev) => prev.filter((d) => d.id !== dispatchId));
      }
      fetchDriverData();
    } finally {
      setDecliningId(null);
    }
  };

  const handleSaveProfile = async (updatedDriver: any) => {
    setDriver((prev: any) => ({ ...(prev || {}), ...updatedDriver }));
    try {
      const merged = { ...(driver || {}), ...updatedDriver };
      await SecureStore.setItemAsync('kandy_cached_driver', JSON.stringify(merged));

      // 1. Send full profile payload to dedicated profile endpoint
      const payload = {
        fullName: updatedDriver.fullName,
        profilePhotoUrl: updatedDriver.profilePhotoUrl,
        licenseNumber: updatedDriver.licenseNumber,
        altPhone: updatedDriver.altPhone,
        emergencyContact: updatedDriver.emergencyContact,
        email: updatedDriver.email,
        experienceYears: updatedDriver.experienceYears,
        city: updatedDriver.city,
        address: updatedDriver.address,
        languages: updatedDriver.languages,
      };

      const res: any = await driverApiClient
        .fetch('/api/driver/profile', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        .catch(async () => {
          // Fallback to documents endpoint if profile route isn't available
          return await driverApiClient.fetch('/api/driver/documents', {
            method: 'POST',
            body: JSON.stringify({
              fullName: updatedDriver.fullName,
              licenseNumber: updatedDriver.licenseNumber,
              profilePhotoUrl: updatedDriver.profilePhotoUrl,
              languages: updatedDriver.languages,
              extraDocs: payload,
            }),
          }).catch(() => null);
        });

      if (res && res.driver) {
        setDriver((prev: any) => ({ ...(prev || {}), ...res.driver }));
      }

      // Also sync cached documents name & photo so KYC screen stays consistent
      const cachedDocsStr = await SecureStore.getItemAsync('kandy_cached_documents').catch(() => null);
      if (cachedDocsStr) {
        try {
          const cachedDocs = JSON.parse(cachedDocsStr);
          cachedDocs.fullName = updatedDriver.fullName;
          if (updatedDriver.profilePhotoUrl) cachedDocs.profilePhotoUrl = updatedDriver.profilePhotoUrl;
          if (updatedDriver.licenseNumber) cachedDocs.licenseNumber = updatedDriver.licenseNumber;
          await SecureStore.setItemAsync('kandy_cached_documents', JSON.stringify(cachedDocs));
        } catch (_) {}
      }
    } catch (e) {
      console.warn('handleSaveProfile error:', e);
    }
  };

  const handleSaveVehicles = async (updatedVehicles: any[]) => {
    setDriver((prev: any) => ({
      ...(prev || {}),
      vehicles: updatedVehicles,
    }));
    try {
      const merged = {
        ...(driver || {}),
        vehicles: updatedVehicles,
      };
      await SecureStore.setItemAsync('kandy_cached_driver', JSON.stringify(merged));
      await driverApiClient.fetch('/api/driver/documents', {
        method: 'POST',
        body: JSON.stringify({
          vehicles: updatedVehicles,
        }),
      }).catch(() => {});
    } catch (e) {
      console.warn('handleSaveVehicles error:', e);
    }
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to log out of Kandy Cabs Driver?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          try {
            await locationTracker.stopTracking();
            await driverApiClient.auth.logout();
            await SecureStore.deleteItemAsync('kandy_cached_driver').catch(() => {});
            await SecureStore.deleteItemAsync('kandy_cached_documents').catch(() => {});
            await SecureStore.deleteItemAsync('kandy_read_notifications').catch(() => {});
          } catch (_) {
            // Ignore error
          }
          router.replace('/login');
        },
      },
    ]);
  };

  const openNavigationMap = (
    destinationLat?: number | null,
    destinationLng?: number | null,
    destinationAddress?: string
  ) => {
    const hasCoords =
      typeof destinationLat === 'number' &&
      typeof destinationLng === 'number' &&
      !isNaN(destinationLat) &&
      !isNaN(destinationLng);

    const targetQuery = hasCoords
      ? `${destinationLat},${destinationLng}`
      : encodeURIComponent(destinationAddress || '');

    if (!targetQuery || targetQuery === 'undefined' || targetQuery === 'null') {
      Alert.alert('Location Notice', 'Address or GPS coordinates are not available for navigation.');
      return;
    }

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

  if (loading && !driver) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#ffffff' }}>
        <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#ffffff', padding: 24 }}>
          <Image
            source={require('../assets/images/logo.png')}
            style={{ width: 150, height: 50, marginBottom: 24 }}
            resizeMode="contain"
          />
          <ActivityIndicator size="large" color="#ea580c" />
          <Text style={{ color: '#0f172a', marginTop: 18, fontWeight: '700', fontSize: 16 }}>
            Loading Driver Workspace...
          </Text>
          <Text style={{ color: '#94a3b8', marginTop: 6, fontSize: 12.5 }}>
            Connecting to workspace...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!driver && connectionError) {
    const configuredUrl = driverApiClient.getBaseUrl();
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#ffffff' }}>
        <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28, backgroundColor: '#ffffff' }}>
          {/* Professional Network Offline Icon Container */}
          <View
            style={{
              width: 84,
              height: 84,
              borderRadius: 42,
              backgroundColor: '#fff7ed',
              borderWidth: 1.5,
              borderColor: '#fed7aa',
              justifyContent: 'center',
              alignItems: 'center',
              marginBottom: 18,
              elevation: 2,
            }}
          >
            <Ionicons name="cloud-offline-outline" size={42} color="#ea580c" />
          </View>

          <Text style={{ fontSize: 20, fontWeight: '800', color: '#0f172a', textAlign: 'center', marginBottom: 8 }}>
            Unable to Connect to Server
          </Text>

          <Text style={{ fontSize: 13, color: '#475569', textAlign: 'center', lineHeight: 20, marginBottom: 20 }}>
            {connectionError}
          </Text>

          {/* Professional Troubleshooting Card */}
          <View
            style={{
              width: '100%',
              backgroundColor: '#f8fafc',
              borderRadius: 14,
              borderWidth: 1,
              borderColor: '#e2e8f0',
              padding: 16,
              marginBottom: 24,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
              <Ionicons name="wifi-outline" size={17} color="#ea580c" style={{ marginRight: 8 }} />
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a' }}>Connection Guide</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 6 }}>
              <Text style={{ color: '#ea580c', fontWeight: '800', marginRight: 8, fontSize: 12 }}>•</Text>
              <Text style={{ fontSize: 12, color: '#64748b', flex: 1, lineHeight: 18 }}>
                Check if Wi-Fi is active and you have network connectivity.
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 6 }}>
              <Text style={{ color: '#ea580c', fontWeight: '800', marginRight: 8, fontSize: 12 }}>•</Text>
              <Text style={{ fontSize: 12, color: '#64748b', flex: 1, lineHeight: 18 }}>
                Connect to the same Wi-Fi router as the PC server.
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              <Text style={{ color: '#ea580c', fontWeight: '800', marginRight: 8, fontSize: 12 }}>•</Text>
              <Text style={{ fontSize: 11, color: '#94a3b8', flex: 1, lineHeight: 16 }}>
                Configured Server: {configuredUrl}
              </Text>
            </View>
          </View>

          {/* Retry Connection Action Button */}
          <TouchableOpacity
            onPress={() => fetchDriverData(true)}
            disabled={isRetrying}
            style={{
              width: '100%',
              backgroundColor: '#ea580c',
              paddingVertical: 14,
              borderRadius: 12,
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              marginBottom: 12,
              elevation: 3,
            }}
            activeOpacity={0.85}
          >
            {isRetrying ? (
              <ActivityIndicator color="#ffffff" size="small" style={{ marginRight: 8 }} />
            ) : (
              <Ionicons name="refresh" size={18} color="#ffffff" style={{ marginRight: 8 }} />
            )}
            <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 15 }}>
              {isRetrying ? 'Retrying Connection...' : 'Retry Connection'}
            </Text>
          </TouchableOpacity>

          {/* Back to Login (preserves token without logging out) */}
          <TouchableOpacity
            onPress={() => router.replace('/login')}
            style={{ paddingVertical: 10, paddingHorizontal: 20 }}
            activeOpacity={0.7}
          >
            <Text style={{ color: '#64748b', fontSize: 13, fontWeight: '600' }}>
              Back to Login
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (!loading && !driver) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#ffffff' }}>
        <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#ffffff' }}>
          <Ionicons name="cloud-offline-outline" size={52} color="#ea580c" style={{ marginBottom: 16 }} />
          <Text style={{ fontSize: 18, fontWeight: '700', color: '#0f172a', marginBottom: 8, textAlign: 'center' }}>
            Connection Offline
          </Text>
          <Text style={{ fontSize: 13, color: '#64748b', textAlign: 'center', marginBottom: 24, lineHeight: 20 }}>
            Could not reach Kandy Cabs server.{'\n'}Please check your Wi-Fi or mobile network and retry.
          </Text>
          <TouchableOpacity
            onPress={() => fetchDriverData(true)}
            style={{ backgroundColor: '#ea580c', paddingHorizontal: 28, paddingVertical: 13, borderRadius: 10, marginBottom: 12, minWidth: 180, alignItems: 'center' }}
            activeOpacity={0.85}
          >
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>Retry Connection</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.replace('/login')}
            style={{ padding: 10 }}
            activeOpacity={0.7}
          >
            <Text style={{ color: '#64748b', fontSize: 13, fontWeight: '600' }}>Back to Login</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // Display live booking ONLY when trip is actually started / in progress / en route.
  // All upcoming trips belong strictly inside the "Upcoming Trips" modal and not on the home page.
  const isLiveActiveTrip = Boolean(
    activeBooking &&
      (activeBooking.status === BookingStatus.TRIP_STARTED ||
        activeBooking.status === 'TRIP_STARTED' ||
        activeBooking.status === 'IN_PROGRESS' ||
        activeBooking.status === BookingStatus.DRIVER_EN_ROUTE ||
        activeBooking.status === 'DRIVER_EN_ROUTE' ||
        getTripInProcessSync(activeBooking.id))
  );

  const currentTrip = isLiveActiveTrip ? activeBooking : null;

  return (
    <View style={[styles.container, activeBottomTab === 'PROFILE' && { backgroundColor: '#ffffff' }]}>
      {isDashboardFocused && (
        <StatusBar
          barStyle="light-content"
          backgroundColor="#162636"
          translucent={false}
        />
      )}

      {/* TOP APP BAR IN BRAND DARK BLUE (#162636) */}
      <View style={[styles.mainHeaderWhite, { paddingTop: Platform.OS === 'android' ? 8 : Math.max(insets.top, 8) }]}>
        <View style={styles.headerBarInner}>
          <View style={styles.headerLogoContainer}>
            <Image
              source={require('../assets/images/logo.png')}
              style={styles.driverHeaderLogo}
              resizeMode="contain"
            />
            <View style={styles.headerLogoDivider} />
            <View style={styles.headerPartnerBadge}>
              <Text style={styles.headerPartnerTitle}>{t('header.partner', 'Partner')}</Text>
              <Text style={styles.headerDriverAppTitle}>{t('header.driver_app', 'Driver App')}</Text>
            </View>
          </View>

          <View style={styles.headerRightGroup}>
            {activeBottomTab !== 'HOME' && (
              <TouchableOpacity
                style={[
                  styles.miniDutyBadge,
                  onlineStatus ? styles.miniDutyBadgeOnline : styles.miniDutyBadgeOffline,
                ]}
                onPress={() => handleToggleOnline(!onlineStatus)}
                activeOpacity={0.8}
              >
                <View style={[styles.dutyDot, { backgroundColor: onlineStatus ? '#10b981' : '#ef4444', marginRight: 0 }]} />
                <Text
                  style={[
                    styles.miniDutyText,
                    { color: onlineStatus ? '#059669' : '#dc2626' },
                  ]}
                >
                  {onlineStatus ? t('header.online') : t('header.offline')}
                </Text>
              </TouchableOpacity>
            )}

            {/* Notification Bell Icon with Number Badge for Updates */}
            <TouchableOpacity
              style={styles.notificationBellHeader}
              onPress={() => router.push('/notifications')}
              activeOpacity={0.8}
            >
              <Ionicons name="notifications-outline" size={21} color="#ffffff" />
              {unreadUpdatesCount > 0 && (
                <View style={styles.notificationBellBadge}>
                  <Text style={styles.notificationBellBadgeText}>
                    {unreadUpdatesCount > 9 ? '9+' : unreadUpdatesCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Offline banner when cached session is active but server is unreachable */}
      {connectionError ? (
        <View style={{ backgroundColor: '#fff7ed', borderBottomWidth: 1, borderBottomColor: '#fed7aa', paddingVertical: 7, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <Ionicons name="cloud-offline-outline" size={15} color="#ea580c" style={{ marginRight: 6 }} />
            <Text style={{ fontSize: 12, color: '#9a3412', fontWeight: '600', flex: 1 }} numberOfLines={1}>
              Offline mode • Check network connection
            </Text>
          </View>
          <TouchableOpacity onPress={() => fetchDriverData(true)} style={{ paddingLeft: 8 }} activeOpacity={0.7}>
            <Text style={{ fontSize: 12, color: '#ea580c', fontWeight: '800' }}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* MAIN SCROLLABLE BODY */}
      <ScrollView
        style={[
          styles.mainScrollView,
          activeBottomTab === 'HOME' && styles.mainScrollViewHome,
          activeBottomTab === 'PROFILE' && styles.mainScrollViewProfile,
        ]}
        contentContainerStyle={[
          styles.scrollContent,
          activeBottomTab === 'HOME' && styles.scrollContentHome,
          activeBottomTab === 'PROFILE' && styles.scrollContentProfile,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ============================================================ */}
        {/* TAB 1: HOME (Live Duty, Active Trip & Radar)                 */}
        {/* ============================================================ */}
        {activeBottomTab === 'HOME' && (
          <View style={styles.homeTabWrapper}>
            {/* 1. HERO DRIVER CARD (CLEAN WHITE CARD: AVATAR & NAME ON LEFT, ONLINE/OFFLINE TOGGLE ON RIGHT) */}
            <View style={[styles.heroCardOuter, isSmallDevice && styles.heroCardOuterSmall]}>
              <View style={[styles.heroCardContent, isSmallDevice && styles.heroCardContentSmall]}>
                {/* Left Section: Avatar + Driver Name & Plate (Tapping opens Profile tab) */}
                <TouchableOpacity
                  style={styles.heroDriverGroupLeft}
                  onPress={() => setActiveBottomTab('PROFILE')}
                  activeOpacity={0.85}
                >
                  <View
                    style={[styles.heroAvatarContainer, isSmallDevice && styles.heroAvatarContainerSmall]}
                  >
                    {hasValidProfilePhoto ? (
                      <Image
                        source={{ uri: driver.profilePhotoUrl }}
                        style={styles.heroAvatarImg}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.heroAvatarFallback}>
                        <Ionicons name="person" size={isSmallDevice ? 24 : 28} color="#94a3b8" />
                      </View>
                    )}
                    <View style={[styles.heroAvatarStatusDot, { backgroundColor: onlineStatus ? '#22c55e' : '#94a3b8' }]} />
                  </View>

                  <View style={[styles.heroInfoBlock, isSmallDevice && { marginLeft: 8 }]}>
                    <Text style={[styles.heroGreetingText, isSmallDevice && styles.heroGreetingTextSmall]} numberOfLines={1}>
                      {greetingText}
                    </Text>
                    <Text
                      style={[styles.heroCardName, isSmallDevice && styles.heroCardNameSmall]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.82}
                    >
                      {driver?.fullName || (driver?.phone ? `Partner (${driver.phone.replace(/\D/g, '').slice(-4)})` : 'Driver Partner')}
                    </Text>

                    <View style={styles.heroCardPlateRow}>
                      <Ionicons name="car" size={isSmallDevice ? 12 : 13.5} color="#475569" style={{ marginRight: 4, flexShrink: 0 }} />
                      <Text
                        style={[styles.heroCardPlate, isSmallDevice && styles.heroCardPlateSmall]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                      >
                        {(activeFleetVeh?.plateNumber || driver?.vehicle?.plateNumber || (driver?.verificationStatus === 'APPROVED' ? 'KA-01-SD-2045' : 'PENDING')).toUpperCase()}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>

                {/* Right Section: Duty Toggle Bar (Segmented Online / Offline Switch) */}
                <View style={[styles.heroDutyToggleTrack, isSmallDevice && styles.heroDutyToggleTrackSmall]}>
                  <TouchableOpacity
                    style={[
                      styles.heroDutyToggleSegment,
                      onlineStatus && styles.heroDutyToggleSegmentOnlineActive,
                    ]}
                    onPress={() => !onlineStatus && handleToggleOnline(true)}
                    activeOpacity={0.8}
                  >
                    <View
                      style={[
                        styles.heroDutyToggleDot,
                        { backgroundColor: onlineStatus ? '#22c55e' : '#94a3b8' },
                      ]}
                    />
                    <Text
                      style={[
                        styles.heroDutyToggleText,
                        onlineStatus && styles.heroDutyToggleTextActive,
                      ]}
                    >
                      {t('header.online')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.heroDutyToggleSegment,
                      !onlineStatus && styles.heroDutyToggleSegmentOfflineActive,
                    ]}
                    onPress={() => onlineStatus && handleToggleOnline(false)}
                    activeOpacity={0.8}
                  >
                    <View
                      style={[
                        styles.heroDutyToggleDot,
                        { backgroundColor: !onlineStatus ? '#ef4444' : '#94a3b8' },
                      ]}
                    />
                    <Text
                      style={[
                        styles.heroDutyToggleText,
                        !onlineStatus && styles.heroDutyToggleTextActive,
                      ]}
                    >
                      {t('header.offline')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {/* Direct Dispatches (if any pending) or Assigned Trips & Menu Cards */}
            {newTripsList.length > 0 ? (
              <View style={styles.homeDirectDispatchSection}>
                  {newTripsList.map((d: any, index: number) => {
                    const b = d?.booking || {};
                    const bookingId = d.bookingId || b.id || d.id;
                    const isAccepting = acceptingId === d.id || acceptingId === bookingId;
                    const isDeclining = decliningId === d.id || decliningId === bookingId;
                    const tripTiming = formatTripDateTime(b?.scheduledAt, t);
                    const payeeAmount = Math.round(
                      Number(d.payeeAmount || 0) > 0
                        ? Number(d.payeeAmount)
                        : Number(b?.driverPayeeAmount || 0) > 0
                        ? Number(b.driverPayeeAmount)
                        : (Number(b?.distanceKm || 0) > 0 ? Number(b.distanceKm) * 13 + (Number(b?.driverAllowance) || 300) : Number(b?.estimatedFare || b?.totalPrice || 0))
                    );
                    const chauffeurAllowance = Math.round(
                      Number(b?.driverAllowance) > 0
                        ? Number(b.driverAllowance)
                        : (Number(b?.driverAllowanceDaily) > 0 ? Number(b.driverAllowanceDaily) : 300)
                    );
                    const vehicleCharges = Math.max(0, payeeAmount - chauffeurAllowance);
                    const reqs = parseCustomerRequirements(b, t);
                    const note = extractCustomerNotes(b);

                    return (
                      <View key={d.id || `home-dispatch-${index}`} style={styles.homeDirectDispatchCard}>
                        {/* Header Banner: New Trip Request */}
                        <View style={styles.dispatchHeaderBanner}>
                          <View style={styles.dispatchHeaderRow}>
                            <View style={styles.newAlertBadgeFull}>
                              <Ionicons
                                name="car"
                                size={18}
                                color="#ffffff"
                                style={{ marginRight: 10 }}
                              />
                              <Text style={styles.newAlertTextWhite}>
                                {t('dashboard.new_trip_request', 'New Trip Request')}
                              </Text>
                            </View>
                          </View>
                        </View>

                        {/* Stepper Route */}
                        <View style={styles.stepperContainer}>
                          <View style={styles.stepperLeft}>
                            <View style={styles.stepPoint}>
                              <Ionicons name="location-sharp" size={18} color="#16a34a" style={styles.pickupPin} />
                              <View style={styles.stepTextGroup}>
                                <Text style={styles.locationTitle}>{b?.pickupAddress || 'Pickup Location'}</Text>
                              </View>
                            </View>
                            <View style={styles.dashedTrail} />
                            <View style={styles.stepPoint}>
                              <Ionicons name="location-sharp" size={18} color="#dc2626" style={styles.dropPin} />
                              <View style={styles.stepTextGroup}>
                                <Text style={styles.locationTitle}>{b?.dropAddress || 'Drop Location'}</Text>
                              </View>
                            </View>
                          </View>
                        </View>

                        {/* Customer Requirements & Preferences Pills if present */}
                        {(reqs.length > 0 || note) && (
                          <View style={styles.dispatchReqsSection}>
                            <View style={styles.dispatchReqsHeaderRow}>
                              <Ionicons name="options-outline" size={12} color="#64748b" />
                              <Text style={styles.dispatchReqsHeading}>
                                {t('dashboard.customer_requirements', { defaultValue: 'CUSTOMER REQUIREMENTS' })}
                              </Text>
                            </View>
                            <View style={styles.dispatchReqsRow}>
                              {reqs.map((r, rIdx) => (
                                <React.Fragment key={`home-req-${rIdx}`}>
                                  {rIdx > 0 && <View style={styles.reqLineSeparator} />}
                                  <View style={styles.reqPill}>
                                    <Ionicons
                                      name={r.icon as any}
                                      size={12}
                                      color={
                                        r.type === 'highlight'
                                          ? '#c2410c'
                                          : r.type === 'warning'
                                          ? '#b45309'
                                          : r.type === 'info'
                                          ? '#2563eb'
                                          : '#334155'
                                      }
                                    />
                                    <Text
                                      style={[
                                        styles.reqPillText,
                                        r.type === 'highlight' && styles.reqPillTextHighlight,
                                        r.type === 'warning' && styles.reqPillTextWarning,
                                        r.type === 'info' && styles.reqPillTextInfo,
                                      ]}
                                    >
                                      {r.label}
                                    </Text>
                                  </View>
                                </React.Fragment>
                              ))}
                            </View>
                            {note ? (
                              <View style={styles.dispatchNotesBox}>
                                <Ionicons name="chatbubble-ellipses-outline" size={12} color="#475569" style={{ marginTop: 1 }} />
                                <Text style={styles.dispatchNotesText} numberOfLines={2}>
                                  Note: "{note}"
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        )}

                        {/* Trip Details Table: Rows & Columns matching Reference */}
                        {(() => {
                          const fleet = getFleetDisplay(b);
                          const tripTypeText = b?.tripType ? (b.tripType === 'ONE_WAY' ? 'ONEWAY' : b.tripType.replace(/_/g, ' ')) : 'ONEWAY';
                          const passengerName = b?.customer?.user?.fullName || 'Customer';

                          return (
                            <>
                              <View style={styles.dispatchTableContainer}>
                              {/* Row 1: Booking Number */}
                              <View style={styles.dispatchTableRow}>
                                <View style={styles.dispatchTableColLabel}>
                                  <Text style={styles.dispatchTableLabelText}>
                                    {t('dashboard.booking_no_label', { defaultValue: 'Booking number' })}
                                  </Text>
                                </View>
                                <View style={styles.dispatchTableColValue}>
                                  <Text style={styles.dispatchTableValueMonospace} numberOfLines={1}>
                                    {b?.humanReadableRef || 'RIDE'}
                                  </Text>
                                </View>
                              </View>

                              {/* Row 2: Date */}
                              <View style={styles.dispatchTableRow}>
                                <View style={styles.dispatchTableColLabel}>
                                  <Text style={styles.dispatchTableLabelText}>
                                    {t('dashboard.date_label', { defaultValue: 'Date' })}
                                  </Text>
                                </View>
                                <View style={styles.dispatchTableColValue}>
                                  <Text style={styles.dispatchTableValueText} numberOfLines={1}>
                                    {tripTiming.dateText}
                                  </Text>
                                </View>
                              </View>

                              {/* Row 3: Time */}
                              <View style={styles.dispatchTableRow}>
                                <View style={styles.dispatchTableColLabel}>
                                  <Text style={styles.dispatchTableLabelText}>
                                    {t('dashboard.time_label', { defaultValue: 'Time' })}
                                  </Text>
                                </View>
                                <View style={styles.dispatchTableColValue}>
                                  <Text style={styles.dispatchTableValueText} numberOfLines={1}>
                                    {tripTiming.timeText || '--'}
                                  </Text>
                                </View>
                              </View>

                              {/* Row 4: Distance (KM) */}
                              <View style={styles.dispatchTableRow}>
                                <View style={styles.dispatchTableColLabel}>
                                  <Text style={styles.dispatchTableLabelText}>
                                    {t('dashboard.distance_km_label', { defaultValue: 'Distance' })}
                                  </Text>
                                </View>
                                <View style={styles.dispatchTableColValue}>
                                  <Text style={styles.dispatchTableValueText} numberOfLines={1}>
                                    {b?.distanceKm ? `${b.distanceKm} km` : '--'}
                                  </Text>
                                </View>
                              </View>

                              {/* Row 5: Selected Fleet */}
                              <View style={styles.dispatchTableRow}>
                                <View style={styles.dispatchTableColLabel}>
                                  <Text style={styles.dispatchTableLabelText}>
                                    {t('dashboard.fleet_label', { defaultValue: 'Fleet' })}
                                  </Text>
                                </View>
                                <View style={styles.dispatchTableColValue}>
                                  <Text style={styles.dispatchTableValueText} numberOfLines={1}>
                                    {fleet.display}
                                  </Text>
                                </View>
                              </View>

                              {/* Row 6: Trip Type (Last row of table) */}
                              <View style={[styles.dispatchTableRow, styles.dispatchTableRowLast]}>
                                <View style={styles.dispatchTableColLabel}>
                                  <Text style={styles.dispatchTableLabelText}>
                                    {t('dashboard.trip_type_label', { defaultValue: 'Trip type' })}
                                  </Text>
                                </View>
                                <View style={styles.dispatchTableColValue}>
                                  <Text style={styles.dispatchTableValueText} numberOfLines={1}>
                                    {tripTypeText}
                                  </Text>
                                </View>
                              </View>
                            </View>

                            {/* Driver Amount Details: Separate section outside table */}
                            <View style={styles.dispatchAmountCard}>
                              <View style={styles.dispatchAmountRow}>
                                <Text style={styles.dispatchAmountLabel}>
                                  {t('dashboard.vehicle_charges_label', { defaultValue: 'Vehicle charges' })}
                                </Text>
                                <Text style={styles.dispatchAmountValue}>
                                  ₹{vehicleCharges.toLocaleString('en-IN')}
                                </Text>
                              </View>

                              <View style={styles.dispatchAmountRow}>
                                <Text style={styles.dispatchAmountLabel}>
                                  {t('dashboard.chauffeur_allowance_label', { defaultValue: 'Chauffeur allowance' })}
                                </Text>
                                <Text style={styles.dispatchAmountValue}>
                                  ₹{chauffeurAllowance.toLocaleString('en-IN')}
                                </Text>
                              </View>

                              <View style={styles.dispatchAmountDivider} />

                              <View style={styles.dispatchAmountTotalRow}>
                                <Text style={styles.dispatchAmountTotalLabel}>
                                  {t('dashboard.total_amount_label', { defaultValue: 'Total amount' })}
                                </Text>
                                <Text style={styles.dispatchAmountTotalValue}>
                                  ₹{payeeAmount.toLocaleString('en-IN')}
                                </Text>
                              </View>
                            </View>

                            {/* Toll Note Banner: outside amount section box */}
                            <View style={styles.dispatchTollNoteBanner}>
                              <Ionicons name="information-circle" size={15} color="#fb923c" style={{ marginRight: 6 }} />
                              <Text style={styles.dispatchTollNoteText}>
                                {t('dashboard.toll_extra_note', 'Toll, State Permit Tax & Parking extra (If applicable)')}
                              </Text>
                            </View>
                          </>
                        );
                        })()}

                        {/* Action Buttons: DECLINE & ACCEPT RIDE */}
                        <View style={styles.dispatchActionRow}>
                          <TouchableOpacity
                            style={styles.declineDispatchBtn}
                            onPress={() => {
                              Alert.alert(
                                t('dashboard.decline_confirm_title', 'Decline Trip Request'),
                                t('dashboard.decline_confirm_desc', 'Are you sure you want to decline this trip?'),
                                [
                                  { text: t('common.cancel', 'Cancel'), style: 'cancel' },
                                  {
                                    text: t('dashboard.decline_btn', 'DECLINE'),
                                    style: 'destructive',
                                    onPress: () => handleDeclineDispatch(d.id, bookingId, 'Driver unavailable'),
                                  },
                                ]
                              );
                            }}
                            disabled={isAccepting || isDeclining}
                            activeOpacity={0.8}
                          >
                            {isDeclining ? (
                              <ActivityIndicator size="small" color="#ffffff" />
                            ) : (
                              <>
                                <Ionicons name="close-circle-outline" size={17} color="#ffffff" style={{ marginRight: 4 }} />
                                <Text style={styles.declineDispatchBtnText}>
                                  {t('dashboard.decline_btn', { defaultValue: 'DECLINE' })}
                                </Text>
                              </>
                            )}
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.acceptDispatchBtn}
                            onPress={async () => {
                              await handleAcceptDispatch(d.id, bookingId);
                            }}
                            disabled={isAccepting || isDeclining}
                            activeOpacity={0.85}
                          >
                            {isAccepting ? (
                              <ActivityIndicator size="small" color="#ffffff" />
                            ) : (
                              <>
                                <Ionicons name="checkmark-circle" size={17} color="#ffffff" style={{ marginRight: 4 }} />
                                <Text style={styles.acceptDispatchBtnText}>
                                  {t('dashboard.accept_ride_btn', { defaultValue: 'ACCEPT RIDE' })}
                                </Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.homeMenuSectionWrapper}>
                  {/* Auto Document Expiry Reminder Card (Auto-reminded before 5 days of expiry until updated) */}
                  {expiringDocuments.length > 0 && (
                    <View style={{ paddingHorizontal: 16 }}>
                      <View style={styles.expiryReminderCard}>
                        <View style={styles.expiryReminderHeader}>
                          <View style={styles.expiryReminderIconCircle}>
                            <Ionicons name="warning" size={20} color="#b45309" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <View style={styles.expiryHeaderTitleRow}>
                              <Text style={styles.expiryReminderTitle}>
                                Document Expiry Notice
                              </Text>
                              <View style={styles.expiryCountBadge}>
                                <Text style={styles.expiryCountBadgeText}>
                                  {expiringDocuments.length} Urgent
                                </Text>
                              </View>
                            </View>
                          </View>
                        </View>

                        {/* List of Expiring Documents */}
                        <View style={styles.expiryDocsList}>
                          {expiringDocuments.map((item: any, idx: number) => {
                            const isExp = item.status === 'EXPIRED';
                            return (
                              <View key={item.docKey || idx} style={[styles.expiryDocRow, isExp && styles.expiryDocRowExpired]}>
                                <View style={{ flex: 1, paddingRight: 8 }}>
                                  <Text style={styles.expiryDocName} numberOfLines={1}>
                                    {item.docName}
                                  </Text>
                                  <Text style={[styles.expiryDocDateText, isExp && { color: '#dc2626' }]}>
                                    {item.label} • {item.expiryDateFormatted}
                                  </Text>
                                </View>
                                <TouchableOpacity
                                  style={styles.expiryDocUpdateBtn}
                                  onPress={() => router.push('/documents')}
                                  activeOpacity={0.8}
                                >
                                  <Text style={styles.expiryDocUpdateBtnText}>Update</Text>
                                  <Ionicons name="chevron-forward" size={12} color="#ffffff" />
                                </TouchableOpacity>
                              </View>
                            );
                          })}
                        </View>

                        {/* Primary Update Button */}
                        <TouchableOpacity
                          style={styles.expiryMainCtaBtn}
                          onPress={() => router.push('/documents')}
                          activeOpacity={0.85}
                        >
                          <Ionicons name="cloud-upload-outline" size={17} color="#ffffff" style={{ marginRight: 6 }} />
                          <Text style={styles.expiryMainCtaBtnText}>Upload Renewed Documents</Text>
                          <Ionicons name="arrow-forward" size={15} color="#ffffff" style={{ marginLeft: 4 }} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                  {/* Trips: New Trips & Upcoming Trips (1 Section Per Row, White Card) */}
                  <View style={styles.heroTripsSummaryRow}>
                    {/* 1. Assigned Trips */}
                    <TouchableOpacity
                      style={styles.heroCardGridItem}
                      onPress={() => setIsNewTripsModalOpen(true)}
                      activeOpacity={0.75}
                    >
                      <View style={styles.cardDarkIconBox}>
                        <Ionicons name="navigate" size={20} color="#ffffff" />
                      </View>
                      <View style={styles.cardOrangeDivider} />
                      <View style={styles.dashboardCardTextBox}>
                        <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                          {t('dashboard.assigned_booking', 'Assigned Booking')}
                        </Text>
                        <Text style={styles.dashboardCardSub} numberOfLines={1}>
                          {t('dashboard.assigned_booking_sub', 'View and start your trip')}
                        </Text>
                      </View>
                      <View style={styles.cardRightGroup}>
                        {phoneReleasedTrips.length > 0 && (
                          <View style={styles.cardNotifCountBadge}>
                            <Text style={styles.cardNotifCountText}>
                              {phoneReleasedTrips.length > 9 ? '9+' : phoneReleasedTrips.length}
                            </Text>
                          </View>
                        )}
                        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                      </View>
                    </TouchableOpacity>

                    {/* 2. Upcoming Trips */}
                    <TouchableOpacity
                      style={styles.heroCardGridItem}
                      onPress={() => setIsUpcomingTripsModalOpen(true)}
                      activeOpacity={0.75}
                    >
                      <View style={styles.cardDarkIconBox}>
                        <Ionicons name="calendar" size={20} color="#ffffff" />
                      </View>
                      <View style={styles.cardOrangeDivider} />
                      <View style={styles.dashboardCardTextBox}>
                        <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                          {t('dashboard.accepted_booking', 'Accepted Booking')}
                        </Text>
                        <Text style={styles.dashboardCardSub} numberOfLines={1}>
                          {t('dashboard.accepted_booking_sub', 'Accepted and scheduled trips')}
                        </Text>
                      </View>
                      <View style={styles.cardRightGroup}>
                        {upcomingWithinOneDayTrips.length > 0 ? (
                          <View style={styles.cardNotifCountBadge}>
                            <Text style={styles.cardNotifCountText}>
                              {upcomingWithinOneDayTrips.length > 9 ? '9+' : upcomingWithinOneDayTrips.length}
                            </Text>
                          </View>
                        ) : acceptedOnlyTrips.length > 0 ? (
                          <View style={[styles.cardNotifCountBadge, { backgroundColor: '#3b82f6' }]}>
                            <Text style={styles.cardNotifCountText}>
                              {acceptedOnlyTrips.length > 9 ? '9+' : acceptedOnlyTrips.length}
                            </Text>
                          </View>
                        ) : null}
                        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                      </View>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.heroCardsGridInside}>
                    {/* 1. My Vehicle */}
                    <TouchableOpacity
                      style={styles.heroCardGridItem}
                      onPress={() => setIsVehicleModalOpen(true)}
                      activeOpacity={0.75}
                    >
                      <View style={styles.cardDarkIconBox}>
                        <Ionicons name="car" size={20} color="#ffffff" />
                      </View>
                      <View style={styles.cardOrangeDivider} />
                      <View style={styles.dashboardCardTextBox}>
                        <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                          {t('dashboard.card_vehicle', 'My Vehicle')}
                        </Text>
                        <Text style={styles.dashboardCardSub} numberOfLines={1}>
                          {t('dashboard.card_vehicle_sub', 'Manage your vehicle details')}
                        </Text>
                      </View>
                      <View style={styles.cardRightGroup}>
                        {hasVehiclePendingDocs && (
                          <View style={styles.cardOrangeAlertBadge}>
                            <Text style={styles.cardOrangeAlertText}>!</Text>
                          </View>
                        )}
                        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                      </View>
                    </TouchableOpacity>

                    {/* 2. KYC */}
                    <TouchableOpacity
                      style={styles.heroCardGridItem}
                      onPress={() => router.push('/documents')}
                      activeOpacity={0.75}
                    >
                      <View style={styles.cardDarkIconBox}>
                        <Ionicons name="document-text" size={20} color="#ffffff" />
                      </View>
                      <View style={styles.cardOrangeDivider} />
                      <View style={styles.dashboardCardTextBox}>
                        <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                          {t('dashboard.card_kyc', 'KYC')}
                        </Text>
                        <Text style={styles.dashboardCardSub} numberOfLines={1}>
                          {t('dashboard.card_kyc_sub', 'Verify your documents')}
                        </Text>
                      </View>
                      <View style={styles.cardRightGroup}>
                        {hasKycPendingDocs && (
                          <View style={styles.cardOrangeAlertBadge}>
                            <Text style={styles.cardOrangeAlertText}>!</Text>
                          </View>
                        )}
                        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                      </View>
                    </TouchableOpacity>

                    {/* 3. Driver Wallet */}
                    <TouchableOpacity
                      style={styles.heroCardGridItem}
                      onPress={() => router.push('/wallet')}
                      activeOpacity={0.75}
                    >
                      <View style={styles.cardDarkIconBox}>
                        <Ionicons name="wallet" size={20} color="#ffffff" />
                      </View>
                      <View style={styles.cardOrangeDivider} />
                      <View style={styles.dashboardCardTextBox}>
                        <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                          {t('profile.payment', 'Payment')}
                        </Text>
                        <Text style={styles.dashboardCardSub} numberOfLines={1}>
                          {t('profile.payment_sub', 'Bank & Payouts')}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                    </TouchableOpacity>

                    {/* 4. Notifications */}
                    <TouchableOpacity
                      style={styles.heroCardGridItem}
                      onPress={() => router.push('/notifications')}
                      activeOpacity={0.75}
                    >
                      <View style={styles.cardDarkIconBox}>
                        <Ionicons name="notifications" size={20} color="#ffffff" />
                      </View>
                      <View style={styles.cardOrangeDivider} />
                      <View style={styles.dashboardCardTextBox}>
                        <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                          {t('dashboard.card_notifications', 'Notifications')}
                        </Text>
                        <Text style={styles.dashboardCardSub} numberOfLines={1}>
                          {t('dashboard.card_notifications_sub', 'Alerts & Updates')}
                        </Text>
                      </View>
                      <View style={styles.cardRightGroup}>
                        {unreadUpdatesCount > 0 && (
                          <View style={styles.cardNotifCountBadge}>
                            <Text style={styles.cardNotifCountText}>
                              {unreadUpdatesCount > 9 ? '9+' : unreadUpdatesCount}
                            </Text>
                          </View>
                        )}
                        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                      </View>
                    </TouchableOpacity>

                    {/* 5. Terms & Conditions */}
                    <TouchableOpacity
                      style={styles.heroCardGridItem}
                      onPress={() => router.push('/terms')}
                      activeOpacity={0.75}
                    >
                      <View style={styles.cardDarkIconBox}>
                        <Ionicons name="shield-checkmark" size={20} color="#ffffff" />
                      </View>
                      <View style={styles.cardOrangeDivider} />
                      <View style={styles.dashboardCardTextBox}>
                        <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                          {t('dashboard.card_terms', 'Terms & Conditions')}
                        </Text>
                        <Text style={styles.dashboardCardSub} numberOfLines={1}>
                          {t('dashboard.card_terms_sub', 'Policies & Safety')}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                    </TouchableOpacity>
                  </View>
                </View>
              )}

            {/* FLOATING CARD CONTAINER */}
            <View style={styles.homeCardsContainer}>
            {/* Top Priority KYC Rejection Banner on Home Tab (Redesigned per Reference) */}
            {driver?.verificationStatus === 'REJECTED' && (
              <View style={styles.dashboardRejectionCard}>
                {/* Header Row */}
                <View style={styles.dashboardRejectionHeaderRow}>
                  <View style={styles.dashboardRejectionIconCircle}>
                    <Ionicons name="alert" size={20} color="#ffffff" />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.dashboardRejectionTitle}>KYC Verification Rejected</Text>
                    <Text style={styles.dashboardRejectionSubtitle}>
                      All documents you submitted did not meet our guidelines.
                    </Text>
                  </View>
                </View>

                {/* Admin Reason / Feedback Box */}
                <View style={styles.dashboardRejectionReasonBox}>
                  <View style={styles.dashboardRejectionReasonHeaderRow}>
                    <Ionicons name="document-text" size={16} color="#c90016" style={{ marginRight: 6 }} />
                    <Text style={styles.dashboardRejectionReasonLabel}>Admin Reason / Feedback:</Text>
                  </View>
                  <View style={styles.dashboardRejectionReasonPill}>
                    <Text style={styles.dashboardRejectionReasonText}>
                      {driver.rejectionReason || 'Violation'}
                    </Text>
                  </View>
                </View>

                {/* Guidance Tip Row with Lightbulb */}
                <View style={styles.dashboardRejectionFooterRow}>
                  <Ionicons name="bulb-outline" size={18} color="#dc2626" style={{ marginRight: 8, marginTop: 1 }} />
                  <Text style={styles.dashboardRejectionFooterText}>
                    Please update the required information or upload correct documents as per the guidelines.
                  </Text>
                </View>

                {/* Fix & Re-upload Button */}
                <TouchableOpacity
                  style={styles.dashboardRejectionActionBtn}
                  onPress={() => router.push('/documents')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="create-outline" size={17} color="#ffffff" style={{ marginRight: 6 }} />
                  <Text style={styles.dashboardRejectionActionBtnText}>Fix & Re-upload Details</Text>
                  <Ionicons name="arrow-forward" size={15} color="#ffffff" style={{ marginLeft: 4 }} />
                </TouchableOpacity>
              </View>
            )}

            {/* 2. Top Priority KYC Incomplete Banner on Home Tab */}
            {hasPendingDocuments && (
              <View style={styles.kycVerificationCard}>
                {/* Background Watermark Shield */}
                <View style={styles.kycWatermarkBg} pointerEvents="none">
                  <Ionicons name="shield-checkmark" size={130} color="#0284c7" style={{ opacity: 0.05 }} />
                </View>

                {/* Header Row: Shield Icon + Title + Counter Pill */}
                <View style={styles.kycHeaderRow}>
                  <View style={styles.kycHeaderLeft}>
                    <View style={styles.kycShieldBox}>
                      <Ionicons name="shield-outline" size={30} color="#0f2744" />
                      <View style={styles.kycShieldCheckmarkPos}>
                        <Ionicons name="checkmark" size={17} color="#ea580c" />
                      </View>
                    </View>
                    <View style={styles.kycHeaderTitleBox}>
                      <Text style={styles.kycHeaderTitle}>{t('dashboard.driver_verification')}</Text>
                      <Text style={styles.kycHeaderSub}>{t('dashboard.driver_verification_sub')}</Text>
                    </View>
                  </View>

                  <View style={styles.kycCountPill}>
                    <Text style={styles.kycCountPillText}>
                      {verificationDocs.completedCount} / {verificationDocs.totalCount}
                    </Text>
                  </View>
                </View>

                {/* Segmented Progress Bar: 4 Segments */}
                <View style={styles.kycSegmentContainer}>
                  {verificationDocs.docs.map((doc) => (
                    <View
                      key={doc.id}
                      style={[
                        styles.kycSegmentBar,
                        doc.isCompleted ? styles.kycSegmentBarActive : styles.kycSegmentBarInactive,
                      ]}
                    />
                  ))}
                </View>

                {/* Document Rows: 4 Distinct Rows */}
                <View style={styles.kycDocList}>
                  {verificationDocs.docs.map((doc, index) => {
                    const isLast = index === verificationDocs.docs.length - 1;
                    return (
                      <View
                        key={doc.id}
                        style={[styles.kycDocRow, !isLast && styles.kycDocRowDivider]}
                      >
                        <View style={styles.kycDocIconCircle}>
                          <Ionicons name={doc.icon} size={18} color="#0f2744" />
                        </View>

                        <View style={styles.kycDocInfo}>
                          <Text style={styles.kycDocTitle}>{doc.title}</Text>
                          {doc.isCompleted ? (
                            <View style={styles.kycStatusRow}>
                              <Ionicons name="checkmark-circle" size={14} color="#16a34a" />
                              <Text style={styles.kycStatusSuccessText}>{t('dashboard.approved')}</Text>
                            </View>
                          ) : (
                            <View style={styles.kycStatusRow}>
                              <Ionicons name="time" size={14} color="#ea580c" />
                              <Text style={styles.kycStatusWarningText}>{t('dashboard.upload_required')}</Text>
                            </View>
                          )}
                        </View>

                        {!doc.isCompleted && (
                          <TouchableOpacity
                            style={styles.kycUploadMiniBtn}
                            onPress={() => router.push('/documents')}
                            activeOpacity={0.75}
                          >
                            <Ionicons name="cloud-upload-outline" size={15} color="#0f2744" />
                            <Text style={styles.kycUploadMiniBtnText}>{t('dashboard.upload')}</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </View>

                {/* Full-Width Primary CTA Button */}
                <TouchableOpacity
                  style={styles.kycCompleteCtaBtn}
                  onPress={() => router.push('/documents')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="cloud-upload-outline" size={19} color="#ffffff" />
                  <Text style={styles.kycCompleteCtaBtnText}>{t('dashboard.complete_verification')}</Text>
                  <Ionicons name="arrow-forward" size={17} color="#ffffff" />
                </TouchableOpacity>

                {/* Bottom Disclaimer */}
                <View style={styles.kycNoticeRow}>
                  <Ionicons name="information-circle-outline" size={14} color="#64748b" />
                  <Text style={styles.kycNoticeText}>
                    {t('dashboard.documents_review_note')}
                  </Text>
                </View>
              </View>
            )}


            {/* Standalone queued trips are accessed via Upcoming Trips modal */}
            {false && upcomingBookings.length > 0 && (
              <View style={styles.separateQueuedCardWrapper}>
                <View style={styles.separateQueuedHeader}>
                  <View style={styles.separateQueuedHeaderLeft}>
                    <Ionicons name="layers" size={17} color="#0f2744" />
                    <Text style={styles.separateQueuedTitle}>
                      {t('dashboard.queued_accepted_trips', { count: upcomingBookings.length })}
                    </Text>
                  </View>
                  <View style={styles.queuedBadgeLight}>
                    <Ionicons name="lock-closed" size={11} color="#2563eb" />
                    <Text style={styles.queuedBadgeTextLight}>{t('dashboard.next_in_queue_light')}</Text>
                  </View>
                </View>

                <View style={styles.separateQueuedCardBody}>
                  {sortTripsByDateTimeAscending(upcomingBookings).map((upBooking) => {
                    const upDateObj = upBooking.scheduledAt ? parseSafeDate(upBooking.scheduledAt) : null;
                    const pickupDateStr = upDateObj
                      ? upDateObj.toLocaleDateString('en-GB', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '--';
                    const pickupTimeStr = upDateObj
                      ? upDateObj.toLocaleTimeString('en-US', {
                          hour: 'numeric',
                          minute: '2-digit',
                          hour12: true,
                        })
                      : '--';

                    const upVehicleDisplay = (() => {
                      if (upBooking?.vehicle?.model) return upBooking.vehicle.model;
                      if (upBooking?.vehicleModel) return upBooking.vehicleModel;
                      if (upBooking?.carModel) return upBooking.carModel;
                      if (upBooking?.vehicleName) return upBooking.vehicleName;

                      const rawCat = (
                        upBooking?.vehicle?.category ||
                        upBooking?.vehicleCategory ||
                        upBooking?.category ||
                        upBooking?.carType ||
                        upBooking?.fleetCategory?.name ||
                        upBooking?.fleetCategory ||
                        ''
                      ).toString().toUpperCase();

                      switch (rawCat) {
                        case 'SEDAN':
                          return 'Etios, Swift Dzire';
                        case 'SWIFT_DZIRE':
                          return 'Swift Dzire';
                        case 'TOYOTA_ETIOS':
                          return 'Toyota Etios';
                        case 'HATCHBACK':
                          return 'Compact (WagonR, Tiago)';
                        case 'SUV':
                          return 'Ertiga, Carens';
                        case 'SUV_ERTIGA':
                          return 'Maruti Ertiga';
                        case 'SUV_CARENS':
                          return 'Kia Carens';
                        case 'SUV_PREMIUM':
                        case 'SUV_INNOVA':
                        case 'INNOVA':
                        case 'INNOVA_CRYSTA':
                          return 'Innova Crysta';
                        case 'TEMPO_TRAVELER':
                        case 'TEMPO_TRAVELLER':
                          return 'Tempo Traveller';
                        default:
                          if (rawCat) {
                            return rawCat.replace(/_/g, ' ');
                          }
                          return 'Sedan (Dzire, Etios)';
                      }
                    })();

                    const upDate = upDateObj || new Date();
                    const isUpToday =
                      upDate.getDate() === now.getDate() &&
                      upDate.getMonth() === now.getMonth() &&
                      upDate.getFullYear() === now.getFullYear();
                    const isUpPendingOrToday =
                      isUpToday ||
                      (now.getTime() >= upDate.getTime() && now.getTime() - upDate.getTime() < 48 * 60 * 60 * 1000) ||
                      (upDate.getTime() - now.getTime() <= 4 * 60 * 60 * 1000);

                    return (
                      <View key={upBooking.id} style={styles.separateQueuedItemCard}>
                        {/* Top Row: Ref & Tag */}
                        <View style={styles.bookingTopRow}>
                          <View>
                            <Text style={styles.bookingIdLabel}>Accepted Trip</Text>
                            <Text style={styles.bookingIdNumber}>{upBooking.humanReadableRef}</Text>
                          </View>
                          <View style={styles.availableQueueBadge}>
                            <Ionicons name="checkmark-circle" size={12} color="#15803d" />
                            <Text style={styles.availableQueueBadgeText}>ACCEPTED • QUEUED</Text>
                          </View>
                        </View>

                        {/* Stepper Route */}
                        <View style={styles.stepperContainer}>
                          <View style={[styles.stepperLeft, { flex: 1 }]}>
                            <TouchableOpacity
                              style={styles.stepPoint}
                              onPress={() => openNavigationMap(upBooking.pickupLat, upBooking.pickupLng, upBooking.pickupAddress)}
                              activeOpacity={0.7}
                            >
                              <Ionicons name="location-sharp" size={16} color="#16a34a" style={styles.pickupPin} />
                              <View style={styles.stepTextGroup}>
                                <Text style={styles.locationTitle}>{upBooking.pickupAddress}</Text>
                              </View>
                            </TouchableOpacity>

                            {/* Intermediate Stops */}
                            {parseViaStops(upBooking).map((stopName, stopIdx) => (
                              <React.Fragment key={`up-stop-${stopIdx}`}>
                                <View style={styles.dashedTrail} />
                                <TouchableOpacity
                                  style={styles.stepPoint}
                                  onPress={() => openNavigationMap(undefined, undefined, stopName)}
                                  activeOpacity={0.7}
                                >
                                  <View style={styles.stopNumCircle}>
                                    <Text style={styles.stopNumText}>{stopIdx + 1}</Text>
                                  </View>
                                  <View style={styles.stepTextGroup}>
                                    <Text style={styles.locationTitle}>{stopName}</Text>
                                  </View>
                                </TouchableOpacity>
                              </React.Fragment>
                            ))}

                            <View style={styles.dashedTrail} />

                            <TouchableOpacity
                              style={styles.stepPoint}
                              onPress={() => openNavigationMap(upBooking.dropLat, upBooking.dropLng, upBooking.dropAddress)}
                              activeOpacity={0.7}
                            >
                              <Ionicons name="location-sharp" size={16} color="#dc2626" style={styles.dropPin} />
                              <View style={styles.stepTextGroup}>
                                <Text style={styles.locationTitle}>{upBooking.dropAddress}</Text>
                              </View>
                            </TouchableOpacity>
                          </View>
                        </View>

                        {/* 2x2 Info Grid (2 sections per row) */}
                        <View style={styles.infoGridContainer}>
                          {/* Row 1: Pickup Date & Pickup Time */}
                          <View style={styles.infoGridRow}>
                            {/* Col 1: Pickup Date */}
                            <View style={styles.infoCell}>
                              <Ionicons name="calendar" size={22} color="#0f2744" style={styles.infoCellIcon} />
                              <View style={styles.infoCellContent}>
                                <Text style={styles.infoCellLabel}>Pickup Date</Text>
                                <Text style={styles.infoCellValue} numberOfLines={1}>{pickupDateStr}</Text>
                              </View>
                            </View>

                            <View style={styles.infoColDivider} />

                            {/* Col 2: Pickup Time */}
                            <View style={styles.infoCell}>
                              <Ionicons name="time" size={22} color="#0f2744" style={styles.infoCellIcon} />
                              <View style={styles.infoCellContent}>
                                <Text style={styles.infoCellLabel}>Pickup Time</Text>
                                <Text style={styles.infoCellValue} numberOfLines={1}>{pickupTimeStr}</Text>
                              </View>
                            </View>
                          </View>

                          {/* Horizontal Divider */}
                          <View style={styles.infoRowHorizontalDivider} />

                          {/* Row 2: Vehicle & Trip Type */}
                          <View style={styles.infoGridRow}>
                            {/* Col 1: Vehicle */}
                            <View style={styles.infoCell}>
                              <Ionicons name="car-sport" size={22} color="#0f2744" style={styles.infoCellIcon} />
                              <View style={styles.infoCellContent}>
                                <Text style={styles.infoCellLabel}>Vehicle</Text>
                                <Text style={styles.infoCellValue} numberOfLines={2}>
                                  {upVehicleDisplay}
                                </Text>
                              </View>
                            </View>

                            <View style={styles.infoColDivider} />

                            {/* Col 2: Trip Type & Distance */}
                            <View style={styles.infoCell}>
                              <Ionicons name="swap-horizontal" size={22} color="#0f2744" style={styles.infoCellIcon} />
                              <View style={styles.infoCellContent}>
                                <Text style={styles.infoCellLabel}>Trip Type</Text>
                                <Text style={[styles.infoCellValue, { textTransform: 'uppercase' }]} numberOfLines={1} adjustsFontSizeToFit>
                                  {upBooking.tripType
                                    ? (upBooking.tripType === 'ONE_WAY' ? 'ONEWAY' : upBooking.tripType.replace(/_/g, ' '))
                                    : 'ONEWAY'}
                                </Text>
                                <Text style={styles.infoCellSubPhone}>
                                  {upBooking.distanceKm ? `${upBooking.distanceKm} km` : '-- km'}
                                </Text>
                              </View>
                            </View>
                          </View>

                          {/* Horizontal Divider */}
                          <View style={styles.infoRowHorizontalDivider} />

                          {/* Row 3: Customer Name & Phone Number */}
                          {(() => {
                            const upCustName =
                              upBooking?.customer?.user?.fullName ||
                              upBooking?.customer?.name ||
                              upBooking?.customerName ||
                              upBooking?.passengerName ||
                              'Customer';
                            const upCustPhone = upBooking?.customer?.user?.phone || upBooking?.customerPhone || null;
                            const isPhoneVisible = Boolean(upBooking?.customerPhoneReleased && upCustPhone);
                            return (
                              <View style={styles.infoGridRow}>
                                {/* Col 1: Customer Name */}
                                <View style={styles.infoCell}>
                                  <Ionicons name="person" size={20} color="#0f2744" style={styles.infoCellIcon} />
                                  <View style={styles.infoCellContent}>
                                    <Text style={styles.infoCellLabel}>Customer</Text>
                                    <Text style={styles.infoCellValue} numberOfLines={2}>
                                      {upCustName}
                                    </Text>
                                  </View>
                                </View>

                                <View style={styles.infoColDivider} />

                                {/* Col 2: Customer Phone */}
                                <View style={styles.infoCell}>
                                  <Ionicons name="call" size={20} color={isPhoneVisible ? '#16a34a' : '#64748b'} style={styles.infoCellIcon} />
                                  <View style={styles.infoCellContent}>
                                    <Text style={styles.infoCellLabel}>Customer Phone</Text>
                                    {isPhoneVisible ? (
                                      <TouchableOpacity
                                        onPress={() => Linking.openURL(`tel:${upCustPhone}`).catch(() => {})}
                                        activeOpacity={0.75}
                                      >
                                        <Text style={[styles.infoCellValue, { color: '#15803d' }]} numberOfLines={1}>
                                          {upCustPhone}
                                        </Text>
                                      </TouchableOpacity>
                                    ) : (
                                      <Text style={[styles.infoCellSubPhone, { color: '#64748b' }]} numberOfLines={1}>
                                        Hidden until pickup
                                      </Text>
                                    )}
                                  </View>
                                </View>
                              </View>
                            );
                          })()}
                        </View>

                        {/* Customer Requirements & Preferences Pills */}
                        {(() => {
                          const reqs = parseCustomerRequirements(upBooking, t);
                          const note = extractCustomerNotes(upBooking);
                          if (reqs.length === 0 && !note) return null;

                          return (
                            <View style={[styles.dispatchReqsSection, { marginTop: 10, marginHorizontal: 0 }]}>
                              <View style={styles.dispatchReqsHeaderRow}>
                                <Ionicons name="options-outline" size={12} color="#64748b" />
                                <Text style={styles.dispatchReqsHeading}>
                                  {t('dashboard.customer_requirements', { defaultValue: 'CUSTOMER REQUIREMENTS' })}
                                </Text>
                              </View>
                              <View style={styles.dispatchReqsRow}>
                                {reqs.map((r, rIdx) => (
                                  <React.Fragment key={`up-req-${rIdx}`}>
                                    {rIdx > 0 && <View style={styles.reqLineSeparator} />}
                                    <View style={styles.reqPill}>
                                      <Ionicons
                                        name={r.icon as any}
                                        size={12}
                                        color={
                                          r.type === 'highlight'
                                            ? '#c2410c'
                                            : r.type === 'warning'
                                            ? '#b45309'
                                            : r.type === 'info'
                                            ? '#2563eb'
                                            : '#334155'
                                        }
                                      />
                                      <Text
                                        style={[
                                          styles.reqPillText,
                                          r.type === 'highlight' && styles.reqPillTextHighlight,
                                          r.type === 'warning' && styles.reqPillTextWarning,
                                          r.type === 'info' && styles.reqPillTextInfo,
                                        ]}
                                      >
                                        {r.label}
                                      </Text>
                                    </View>
                                  </React.Fragment>
                                ))}
                              </View>
                              {note ? (
                                <View style={styles.dispatchNotesBox}>
                                  <Ionicons name="chatbubble-ellipses-outline" size={12} color="#475569" style={{ marginTop: 1 }} />
                                  <Text style={styles.dispatchNotesText} numberOfLines={2}>
                                    Note: "{note}"
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                          );
                        })()}

                        {/* Action Button: Pickup Route */}
                        <View style={{ marginTop: 12, flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity
                            style={[styles.creamViewRouteBtn, { flex: 1, paddingVertical: 11, backgroundColor: '#2563eb', borderColor: '#2563eb' }]}
                            onPress={() => {
                              router.replace({
                                pathname: '/trip/en-route',
                                params: { bookingId: upBooking.id },
                              });
                            }}
                            activeOpacity={0.85}
                          >
                            <Ionicons name="location-sharp" size={14} color="#ffffff" style={{ marginRight: 4 }} />
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#ffffff' }}>PICKUP ROUTE</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}


            </View>
          </View>
        )}

        {/* ============================================================ */}
        {/* TAB 2: MY TRIPS (Monthly Breakdown & Settlement Receipts)    */}
        {/* ============================================================ */}
        {activeBottomTab === 'MY_TRIPS' && (
          <View style={styles.tabSectionContainer}>
            {tripsLoading && !tripsLoaded ? (
              <View style={{ paddingVertical: 48, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator size="large" color="#ea580c" />
                <Text style={{ color: '#0f172a', marginTop: 14, fontWeight: '700', fontSize: 14 }}>
                  {t('trips.loading_title')}
                </Text>
                <Text style={{ color: '#64748b', marginTop: 4, fontSize: 12 }}>
                  {t('trips.loading_sub')}
                </Text>
              </View>
            ) : (
              <>
                {/* Month Selector Pills */}
                <View style={styles.monthSelectorBoxWhite}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.monthPillsScroll}>
                    {currentMonthSummary && (
                      <TouchableOpacity
                        style={[styles.monthPillWhite, selectedMonthKey === currentMonthSummary.monthKey && styles.monthPillActiveOrange]}
                        onPress={() => setSelectedMonthKey(currentMonthSummary.monthKey)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.monthPillTextDark, selectedMonthKey === currentMonthSummary.monthKey && styles.monthPillTextWhite]}>
                          {currentMonthSummary.shortMonth} ({t('trips.this_month')})
                        </Text>
                      </TouchableOpacity>
                    )}

                    {previousMonthSummary && (
                      <TouchableOpacity
                        style={[styles.monthPillWhite, selectedMonthKey === previousMonthSummary.monthKey && styles.monthPillActiveOrange]}
                        onPress={() => setSelectedMonthKey(previousMonthSummary.monthKey)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.monthPillTextDark, selectedMonthKey === previousMonthSummary.monthKey && styles.monthPillTextWhite]}>
                          {previousMonthSummary.shortMonth} ({t('trips.last_month')})
                        </Text>
                      </TouchableOpacity>
                    )}

                    {monthlyBreakdown
                      .filter((m) => m.monthKey !== currentMonthSummary?.monthKey && m.monthKey !== previousMonthSummary?.monthKey)
                      .map((m) => (
                        <TouchableOpacity
                          key={m.monthKey}
                          style={[styles.monthPillWhite, selectedMonthKey === m.monthKey && styles.monthPillActiveOrange]}
                          onPress={() => setSelectedMonthKey(m.monthKey)}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.monthPillTextDark, selectedMonthKey === m.monthKey && styles.monthPillTextWhite]}>
                            {m.shortMonth}
                          </Text>
                        </TouchableOpacity>
                      ))}

                    <TouchableOpacity
                      style={[styles.monthPillWhite, selectedMonthKey === 'ALL' && styles.monthPillActiveOrange]}
                      onPress={() => setSelectedMonthKey('ALL')}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.monthPillTextDark, selectedMonthKey === 'ALL' && styles.monthPillTextWhite]}>
                        {t('trips.all_time')}
                      </Text>
                    </TouchableOpacity>
                  </ScrollView>
                </View>

                {/* KPI Summary Card */}
                <View style={styles.earningsKpiCardWhite}>
                  <View style={styles.kpiHeaderRow}>
                    <Text style={styles.kpiHeaderLabelOrange}>
                      {selectedMonthKey === 'ALL'
                        ? t('trips.all_time_trips')
                        : selectedMonthKey === currentMonthSummary?.monthKey
                        ? `${t('trips.this_month_caps')} (${(currentMonthSummary.monthName || '').toUpperCase()})`
                        : `${(selectedMonthKey).toUpperCase()} ${t('trips.trips_caps')}`}
                    </Text>
                    <View style={styles.kpiTripsCountBadgeLight}>
                      <Text style={styles.kpiTripsCountTextGreen}>{activeKpiSummary.completedTripsCount || 0} {t('trips.completed_trips_count')}</Text>
                    </View>
                  </View>

                  <View style={styles.kpiSettlementRowLight}>
                    <View style={styles.kpiSettledPillLight}>
                      <Text style={styles.kpiSettledLabel}>{t('trips.paid_trips')}</Text>
                      <Text style={styles.kpiSettledCountText}>{activeKpiSummary.paidTripsCount || 0} {t('trips.settled')}</Text>
                    </View>
                    <View style={styles.kpiPendingPillLight}>
                      <Text style={styles.kpiPendingLabel}>{t('trips.not_paid_trips')}</Text>
                      <Text style={styles.kpiPendingCountText}>{activeKpiSummary.unpaidTripsCount || 0} {t('trips.pending')}</Text>
                    </View>
                  </View>
                </View>

                {/* Trips List */}
                <View style={styles.tripsHeaderRow}>
                  <Text style={styles.tripsHeaderTitleDark}>
                    {t('trips.trip_history')} ({filteredTrips.length}{selectedMonthKey !== 'ALL' ? ` ${t('trips.in_selected_month')}` : ''})
                  </Text>
                  <TouchableOpacity onPress={() => fetchTripsData(true)} style={styles.refreshBtnLight} disabled={tripsLoading}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Ionicons name="refresh" size={12} color="#162636" />
                      <Text style={styles.refreshBtnTextOrange}>
                        {tripsLoading ? t('trips.refreshing') : t('trips.refresh')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>

            {filteredTrips.length === 0 ? (
              <View style={styles.emptyCardWhite}>
                <View style={{ marginBottom: 10 }}>
                  <Ionicons name="receipt-outline" size={40} color="#94a3b8" />
                </View>
                <Text style={styles.emptyCardTitleDark}>{t('trips.no_trips_title')}</Text>
                <Text style={styles.emptyCardSubtitleDark}>
                  {selectedMonthKey === 'ALL'
                    ? t('trips.no_trips_all')
                    : t('trips.no_trips_month', { month: selectedMonthKey })}
                </Text>
              </View>
            ) : (
              filteredTrips.map((trip) => {
                const isSettled = trip.driverPaymentStatus === 'PAID';
                const isCompleted = trip.status === 'TRIP_COMPLETED';
                const isCancelled = trip.status === 'CANCELLED';
                const isMissed = trip.status === 'MISSED' || trip.isMissed;
                const hasExplicitEarnings =
                  trip.totalEarnings !== undefined && trip.totalEarnings !== null
                    ? true
                    : (trip.driverPayeeAmount !== undefined && trip.driverPayeeAmount !== null) ||
                      (trip.driverAllowance !== undefined && trip.driverAllowance !== null);
                const vendorCost = Math.round(
                  hasExplicitEarnings
                    ? Number(
                        trip.totalEarnings ??
                          Number(trip.driverPayeeAmount || 0) + Number(trip.driverAllowance || 0)
                      )
                    : Number(trip.distanceKm || 0) * 10 + 300
                );

                return (
                  <View key={trip.id} style={styles.tripCardWhiteBorder}>
                    <View style={styles.tripCardTopRow}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={styles.tripCardRef}>{trip.humanReadableRef}</Text>
                        <Text style={styles.tripCardDate}>
                          {new Date(trip.scheduledAt || trip.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })} • {trip.tripType}
                        </Text>
                        {/* Customer Name without phone number */}
                        {trip.customerName ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                            <Ionicons name="person-outline" size={13} color="#475569" style={{ marginRight: 4 }} />
                            <Text style={{ fontSize: 13, fontWeight: '700', color: '#1e293b' }}>
                              {trip.customerName}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={styles.tripStatusBadgeGroup}>
                        <View style={[
                          styles.tripBadgePill,
                          isCompleted ? styles.badgeGreen : isCancelled ? styles.badgeRose : isMissed ? styles.badgeAmber : styles.badgeAmber
                        ]}>
                          <Text style={
                            isCompleted ? styles.badgeTextGreen : isCancelled ? styles.badgeTextRose : isMissed ? styles.badgeTextAmber : styles.badgeTextAmber
                          }>
                            {isMissed ? 'MISSED TRIP' : trip.status.replace(/_/g, ' ')}
                          </Text>
                        </View>
                      </View>
                    </View>

                    {isCancelled && (
                      <View style={{ marginTop: 8, padding: 8, backgroundColor: '#fef2f2', borderRadius: 8, borderWidth: 1, borderColor: '#fecaca' }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#b91c1c' }}>
                          Trip Cancelled • Customer Cancellation Fee: ₹{trip.cancellationCharge ?? 0}
                        </Text>
                        {trip.cancellationReason ? (
                          <Text style={{ fontSize: 10, color: '#7f1d1d', marginTop: 2 }}>
                            Reason: {trip.cancellationReason}
                          </Text>
                        ) : null}
                      </View>
                    )}

                    {isMissed && (
                      <View style={{ marginTop: 8, padding: 8, backgroundColor: '#fffbeb', borderRadius: 8, borderWidth: 1, borderColor: '#fde68a' }}>
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#b45309' }}>
                          ⚠ Missed Trip • Scheduled pickup date has passed
                        </Text>
                      </View>
                    )}

                    <View style={styles.tripCardRoute}>
                      <Text style={styles.tripRouteLine} numberOfLines={1}>
                        <Text style={{ fontWeight: '700' }}>{t('trips.pickup')} </Text>{trip.pickupAddress}
                      </Text>
                      <Text style={styles.tripRouteLine} numberOfLines={1}>
                        <Text style={{ fontWeight: '700' }}>{t('trips.drop')} </Text>{trip.dropAddress}
                      </Text>
                      <View style={styles.tripRouteMetaRow}>
                        <Text style={styles.tripDistanceLine}>
                          <Text style={{ fontWeight: '700' }}>{t('trips.distance')} </Text>{trip.distanceKm} km
                        </Text>
                        {!isMissed && (
                          <Text style={styles.tripRouteVendorCostText}>
                            ₹{vendorCost.toLocaleString('en-IN')}
                          </Text>
                        )}
                      </View>
                    </View>

                    {!isMissed && (
                      <View style={styles.tripPaymentStatusRow}>
                        <View>
                          <Text style={styles.tripPaymentStatusLabel}>Chauffeur Trip Earning:</Text>
                          <Text style={styles.tripPaymentVendorCostSub}>
                            Amount: <Text style={{ fontWeight: '900', color: '#0f2744' }}>₹{vendorCost.toLocaleString('en-IN')}</Text>
                          </Text>
                        </View>
                        <View style={[styles.settledBadgePillInline, { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' }]}>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#059669' }}>
                            ✓ In Wallet
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
            )}
            </>
          )}
          </View>
        )}

        {/* ============================================================ */}
        {/* TAB 3: SUPPORT (24x7 Helpline, WhatsApp & SOS)               */}
        {/* ============================================================ */}
        {activeBottomTab === 'SUPPORT' && (
          <View style={styles.tabSectionContainer}>
            <View style={styles.supportHeaderCardWhite}>
              <View style={{ marginBottom: 6 }}>
                <Ionicons name="headset-outline" size={32} color="#0f2744" />
              </View>
              <Text style={styles.supportHeaderTitleDark}>{t('support.header_title')}</Text>
              <Text style={styles.supportHeaderSubtitleDark}>
                {t('support.header_subtitle')}
              </Text>
            </View>

            {/* Helpline Card */}
            <TouchableOpacity
              style={styles.supportActionCardWhite}
              onPress={() => Linking.openURL('tel:+919880933504')}
              activeOpacity={0.8}
            >
              <View style={styles.supportActionIconCircleGreen}>
                <Ionicons name="call" size={20} color="#0f172a" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.supportActionTitle}>{t('support.helpline_title')}</Text>
                <Text style={styles.supportActionSubtitle}>{t('support.helpline_subtitle')}</Text>
                <Text style={styles.supportActionPhone}>+91 98809 33504</Text>
              </View>
              <Text style={styles.supportActionArrow}>›</Text>
            </TouchableOpacity>

            {/* WhatsApp Card */}
            <TouchableOpacity
              style={styles.supportActionCardWhite}
              onPress={() => Linking.openURL('https://wa.me/919008090090?text=Hello%20Kandy%20Cabs%20Driver%20Support')}
              activeOpacity={0.8}
            >
              <View style={styles.supportActionIconCircleEmerald}>
                <Ionicons name="logo-whatsapp" size={22} color="#16a34a" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.supportActionTitle}>{t('support.whatsapp_title')}</Text>
                <Text style={styles.supportActionSubtitle}>{t('support.whatsapp_subtitle')}</Text>
                <Text style={styles.supportActionEmeraldText}>{t('support.whatsapp_response')}</Text>
              </View>
              <Text style={styles.supportActionArrow}>›</Text>
            </TouchableOpacity>

            {/* Emergency SOS */}
            <TouchableOpacity
              style={styles.supportSosCard}
              onPress={() => {
                Alert.alert(
                  t('support.sos_alert_title'),
                  t('support.sos_alert_msg'),
                  [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('support.call_112'), style: 'destructive', onPress: () => Linking.openURL('tel:112') },
                  ]
                );
              }}
              activeOpacity={0.8}
            >
              <View style={styles.sosIconBox}>
                <Ionicons name="warning" size={18} color="#ffffff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sosTitle}>{t('support.sos_title')}</Text>
                <Text style={styles.sosSubtitle}>{t('support.sos_subtitle')}</Text>
              </View>
            </TouchableOpacity>

            {/* Driver Policy & FAQs */}
            <View style={styles.faqBoxWhite}>
              <Text style={styles.faqTitleOrange}>{t('support.guidelines_title')}</Text>
              <Text style={styles.faqItemDark}>• <Text style={{ fontWeight: '700' }}>{t('support.night_charges_label')}</Text>{t('support.night_charges_desc')}</Text>
              <Text style={styles.faqItemDark}>• <Text style={{ fontWeight: '700' }}>{t('support.toll_parking_label')}</Text>{t('support.toll_parking_desc')}</Text>
              <Text style={styles.faqItemDark}>• <Text style={{ fontWeight: '700' }}>{t('support.customer_otp_label')}</Text>{t('support.customer_otp_desc')}</Text>
            </View>
          </View>
        )}

        {/* ============================================================ */}
        {/* TAB 4: PROFILE (Credentials, Vehicle & Sign Out)            */}
        {/* ============================================================ */}
        {activeBottomTab === 'PROFILE' && (
          <View style={styles.tabSectionContainer}>
            {/* 1. Driver Hero Card */}
            <TouchableOpacity
              style={styles.profileHeroCardWhite}
              onPress={() => setIsProfileModalOpen(true)}
              activeOpacity={0.85}
            >
              <View style={styles.profileHeroAvatarOuter}>
                <View style={styles.profileHeroAvatarInner}>
                  {hasValidProfilePhoto ? (
                    <Image
                      source={{ uri: driver.profilePhotoUrl }}
                      style={styles.profileHeroAvatarImg}
                      resizeMode="cover"
                    />
                  ) : (
                    <View style={styles.profileHeroAvatarFallback}>
                      <Ionicons name="person" size={32} color="#94a3b8" />
                    </View>
                  )}
                </View>
                {/* Camera icon badge */}
                <TouchableOpacity
                  style={styles.profileHeroCameraBadge}
                  onPress={() => setIsProfileModalOpen(true)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="camera" size={11} color="#0f2744" />
                </TouchableOpacity>
                {/* Status indicator dot - only shown when driver is verified */}
                {!hasPendingDocuments && driver?.verificationStatus === 'APPROVED' && (
                  <View style={[styles.profileHeroOnlineDot, { backgroundColor: onlineStatus ? '#22c55e' : '#94a3b8' }]} />
                )}
              </View>

              <View style={styles.profileHeroInfo}>
                <Text style={styles.profileHeroName} numberOfLines={1}>
                  {driver?.fullName || (driver?.phone ? `Partner (${driver.phone.replace(/\D/g, '').slice(-4)})` : 'Driver Partner')}
                </Text>
                <View style={styles.profileHeroPhoneRow}>
                  <Ionicons name="call" size={12} color="#64748b" style={{ marginRight: 5 }} />
                  <Text style={styles.profileHeroPhone}>
                    {driver?.phone ? (driver.phone.startsWith('+91') ? driver.phone : `+91 ${driver.phone}`) : ''}
                  </Text>
                </View>
                <View style={styles.profileHeroRatingPill}>
                  <Ionicons name="star" size={11} color="#f59e0b" style={{ marginRight: 3 }} />
                  <Text style={styles.profileHeroRatingText}>{t('profile.rating', '4.9 Rating')}</Text>
                </View>
              </View>

              <View style={styles.profileHeroChevronBtn}>
                <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
              </View>
            </TouchableOpacity>

            {/* ============================================================ */}
            {/* PROFILE MENU LIST (CLEAN LIST WITH LINE SEPARATORS, NO BOXES) */}
            {/* ============================================================ */}
            <View style={styles.profileListCard}>
              {/* 1. My Vehicle */}
              <TouchableOpacity
                style={styles.profileListItem}
                onPress={() => setIsVehicleModalOpen(true)}
                activeOpacity={0.7}
              >
                <View style={styles.cardDarkIconBox}>
                  <Ionicons name="car" size={19} color="#ffffff" />
                </View>
                <View style={styles.cardOrangeDivider} />
                <View style={styles.dashboardCardTextBox}>
                  <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                    {t('dashboard.card_vehicle', 'My Vehicle')}
                  </Text>
                  <Text style={styles.dashboardCardSub} numberOfLines={1}>
                    {t('dashboard.card_vehicle_sub', 'Manage your vehicle details')}
                  </Text>
                </View>
                <View style={styles.cardRightGroup}>
                  {hasVehiclePendingDocs && (
                    <View style={styles.cardOrangeAlertBadge}>
                      <Text style={styles.cardOrangeAlertText}>!</Text>
                    </View>
                  )}
                  <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                </View>
              </TouchableOpacity>
              <View style={styles.profileListDivider} />

              {/* 2. KYC */}
              <TouchableOpacity
                style={styles.profileListItem}
                onPress={() => router.push('/documents')}
                activeOpacity={0.7}
              >
                <View style={styles.cardDarkIconBox}>
                  <Ionicons name="document-text" size={19} color="#ffffff" />
                </View>
                <View style={styles.cardOrangeDivider} />
                <View style={styles.dashboardCardTextBox}>
                  <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                    {t('dashboard.card_kyc', 'KYC')}
                  </Text>
                  <Text style={styles.dashboardCardSub} numberOfLines={1}>
                    {t('dashboard.card_kyc_sub', 'Verify your documents')}
                  </Text>
                </View>
                <View style={styles.cardRightGroup}>
                  {hasKycPendingDocs && (
                    <View style={styles.cardOrangeAlertBadge}>
                      <Text style={styles.cardOrangeAlertText}>!</Text>
                    </View>
                  )}
                  <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                </View>
              </TouchableOpacity>
              <View style={styles.profileListDivider} />

              {/* 3. Driver Wallet */}
              <TouchableOpacity
                style={styles.profileListItem}
                onPress={() => router.push('/wallet')}
                activeOpacity={0.7}
              >
                <View style={styles.cardDarkIconBox}>
                  <Ionicons name="wallet" size={19} color="#ffffff" />
                </View>
                <View style={styles.cardOrangeDivider} />
                <View style={styles.dashboardCardTextBox}>
                  <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                    {t('profile.payment', 'Driver Wallet')}
                  </Text>
                  <Text style={styles.dashboardCardSub} numberOfLines={1}>
                    {t('profile.payment_sub', 'Balance, Payouts, Fines & Deposits')}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
              </TouchableOpacity>
              <View style={styles.profileListDivider} />

              {/* 4. Bank Payment Options */}
              <TouchableOpacity
                style={styles.profileListItem}
                onPress={() => router.push('/payout-details')}
                activeOpacity={0.7}
              >
                <View style={styles.cardDarkIconBox}>
                  <MaterialCommunityIcons name="bank" size={19} color="#ffffff" />
                </View>
                <View style={styles.cardOrangeDivider} />
                <View style={styles.dashboardCardTextBox}>
                  <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                    {t('profile.bank_payment_options', 'Bank Payment Options')}
                  </Text>
                  <Text style={styles.dashboardCardSub} numberOfLines={1}>
                    {t('profile.bank_payment_options_sub', 'Bank Transfer, UPI & Payout Details')}
                  </Text>
                </View>
                <View style={styles.cardRightGroup}>
                  {hasBankPendingDetails && (
                    <View style={styles.cardOrangeAlertBadge}>
                      <Text style={styles.cardOrangeAlertText}>!</Text>
                    </View>
                  )}
                  <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                </View>
              </TouchableOpacity>
              <View style={styles.profileListDivider} />

              {/* 4. Notifications */}
              <TouchableOpacity
                style={styles.profileListItem}
                onPress={() => router.push('/notifications')}
                activeOpacity={0.7}
              >
                <View style={styles.cardDarkIconBox}>
                  <Ionicons name="notifications" size={19} color="#ffffff" />
                </View>
                <View style={styles.cardOrangeDivider} />
                <View style={styles.dashboardCardTextBox}>
                  <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                    {t('dashboard.card_notifications', 'Notifications')}
                  </Text>
                  <Text style={styles.dashboardCardSub} numberOfLines={1}>
                    {t('dashboard.card_notifications_sub', 'Alerts & Updates')}
                  </Text>
                </View>
                <View style={styles.cardRightGroup}>
                  {unreadUpdatesCount > 0 && (
                    <View style={styles.cardNotifCountBadge}>
                      <Text style={styles.cardNotifCountText}>
                        {unreadUpdatesCount > 9 ? '9+' : unreadUpdatesCount}
                      </Text>
                    </View>
                  )}
                  <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                </View>
              </TouchableOpacity>
              <View style={styles.profileListDivider} />

              {/* 5. Terms and Conditions */}
              <TouchableOpacity
                style={styles.profileListItem}
                onPress={() => router.push('/terms')}
                activeOpacity={0.7}
              >
                <View style={styles.cardDarkIconBox}>
                  <Ionicons name="shield-checkmark" size={19} color="#ffffff" />
                </View>
                <View style={styles.cardOrangeDivider} />
                <View style={styles.dashboardCardTextBox}>
                  <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                    {t('dashboard.card_terms', 'Terms & Conditions')}
                  </Text>
                  <Text style={styles.dashboardCardSub} numberOfLines={1}>
                    {t('dashboard.card_terms_sub', 'Policies & Safety')}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
              </TouchableOpacity>
              <View style={styles.profileListDivider} />

              {/* 6. App Language */}
              <TouchableOpacity
                style={styles.profileListItem}
                onPress={() => setIsLangModalOpen(true)}
                activeOpacity={0.7}
              >
                <View style={styles.cardDarkIconBox}>
                  <Ionicons name="globe" size={19} color="#ffffff" />
                </View>
                <View style={styles.cardOrangeDivider} />
                <View style={styles.dashboardCardTextBox}>
                  <Text style={styles.dashboardCardTitle} numberOfLines={1}>
                    {t('profile.app_language', 'App Language')}
                  </Text>
                  <Text style={styles.dashboardCardSub} numberOfLines={1}>
                    {i18n.language === 'kn' ? 'ಕನ್ನಡ' : i18n.language === 'hi' ? 'हिन्दी' : 'English'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
              </TouchableOpacity>
              <View style={styles.profileListDivider} />

              {/* 7. Logout */}
              <TouchableOpacity
                style={[styles.profileListItem, styles.profileListItemLogout]}
                onPress={handleLogout}
                activeOpacity={0.7}
              >
                <View style={[styles.cardDarkIconBox, { backgroundColor: 'transparent' }]}>
                  <Ionicons name="log-out" size={20} color="#dc2626" />
                </View>
                <View style={[styles.cardOrangeDivider, { backgroundColor: '#ef4444' }]} />
                <View style={styles.dashboardCardTextBox}>
                  <Text style={[styles.dashboardCardTitle, { color: '#dc2626' }]} numberOfLines={1}>
                    {t('profile.logout', 'Logout')}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#dc2626" />
              </TouchableOpacity>
            </View>

            <Text style={styles.versionTextDark}>{t('profile.app_version', 'Kandy Cabs Driver App v1.0.0')}</Text>
          </View>
        )}
      </ScrollView>

      {/* ============================================================ */}
      {/* BOTTOM NAVIGATION BAR (HOME, MY TRIPS, SUPPORT, PROFILE)     */}
      {/* ============================================================ */}
      <View style={[styles.bottomNavContainer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        {/* Home Tab */}
        <TouchableOpacity
          style={styles.bottomNavTab}
          onPress={() => setActiveBottomTab('HOME')}
          activeOpacity={0.7}
        >
          <Ionicons
            name={activeBottomTab === 'HOME' ? 'home' : 'home-outline'}
            size={23}
            color={activeBottomTab === 'HOME' ? '#FF6500' : '#ffffff'}
          />
          <Text style={[styles.bottomNavText, activeBottomTab === 'HOME' && styles.bottomNavTextActive]}>
            {t('tabs.home')}
          </Text>
          {activeBottomTab === 'HOME' && <View style={styles.bottomActiveBar} />}
        </TouchableOpacity>

        <View style={styles.bottomNavTabDivider} />

        {/* My Trips Tab */}
        <TouchableOpacity
          style={styles.bottomNavTab}
          onPress={() => setActiveBottomTab('MY_TRIPS')}
          activeOpacity={0.7}
        >
          <Ionicons
            name={activeBottomTab === 'MY_TRIPS' ? 'receipt' : 'receipt-outline'}
            size={23}
            color={activeBottomTab === 'MY_TRIPS' ? '#FF6500' : '#ffffff'}
          />
          <Text style={[styles.bottomNavText, activeBottomTab === 'MY_TRIPS' && styles.bottomNavTextActive]}>
            {t('tabs.my_trips')}
          </Text>
          {activeBottomTab === 'MY_TRIPS' && <View style={styles.bottomActiveBar} />}
        </TouchableOpacity>

        <View style={styles.bottomNavTabDivider} />

        {/* Support Tab */}
        <TouchableOpacity
          style={styles.bottomNavTab}
          onPress={() => setActiveBottomTab('SUPPORT')}
          activeOpacity={0.7}
        >
          <Ionicons
            name={activeBottomTab === 'SUPPORT' ? 'headset' : 'headset-outline'}
            size={23}
            color={activeBottomTab === 'SUPPORT' ? '#FF6500' : '#ffffff'}
          />
          <Text style={[styles.bottomNavText, activeBottomTab === 'SUPPORT' && styles.bottomNavTextActive]}>
            {t('tabs.support')}
          </Text>
          {activeBottomTab === 'SUPPORT' && <View style={styles.bottomActiveBar} />}
        </TouchableOpacity>

        <View style={styles.bottomNavTabDivider} />

        {/* Profile Tab */}
        <TouchableOpacity
          style={styles.bottomNavTab}
          onPress={() => setActiveBottomTab('PROFILE')}
          activeOpacity={0.7}
        >
          <View style={styles.tabIconWrapper}>
            <Ionicons
              name={activeBottomTab === 'PROFILE' ? 'person' : 'person-outline'}
              size={23}
              color={activeBottomTab === 'PROFILE' ? '#FF6500' : '#ffffff'}
            />
            {hasAnyProfilePending && (
              <View style={styles.profilePendingNotificationBadge}>
                <Text style={styles.profilePendingNotificationBadgeText}>!</Text>
              </View>
            )}
          </View>
          <Text style={[styles.bottomNavText, activeBottomTab === 'PROFILE' && styles.bottomNavTextActive]}>
            {t('tabs.profile')}
          </Text>
          {activeBottomTab === 'PROFILE' && <View style={styles.bottomActiveBar} />}
        </TouchableOpacity>
      </View>
      {/* Universal Updates & Notifications Modal */}
      <NotificationsModal
        visible={isNotificationModalOpen}
        onClose={() => setIsNotificationModalOpen(false)}
        dispatches={dispatches}
        activeBooking={activeBooking}
        upcomingBookings={upcomingBookings}
        driver={driver}
        onlineStatus={onlineStatus}
        onSelectDispatch={() => {
          setActiveBottomTab('HOME');
        }}
        onSelectBooking={() => {
          setActiveBottomTab('HOME');
        }}
      />

      {/* Dedicated Assigned Booking Modal (With Phone Released Trips & Slide to Start Trip) */}
      <NewTripsModal
        visible={isNewTripsModalOpen}
        onClose={() => setIsNewTripsModalOpen(false)}
        dispatches={newTripsList}
        phoneReleasedTrips={phoneReleasedTrips}
        activeBooking={activeBooking}
        onSelectBooking={() => {
          setActiveBottomTab('HOME');
        }}
        acceptedDispatches={acceptedDispatches}
        onAcceptDispatch={handleAcceptDispatch}
        onDeclineDispatch={handleDeclineDispatch}
        acceptingId={acceptingId}
        decliningId={decliningId}
        driver={driver}
        onlineStatus={onlineStatus}
        onToggleOnline={handleToggleOnline}
      />

      {/* Dedicated Upcoming Scheduled Trips Modal (With Closer Before 1 Day Highlight) */}
      <UpcomingTripsModal
        visible={isUpcomingTripsModalOpen}
        onClose={() => setIsUpcomingTripsModalOpen(false)}
        upcomingBookings={acceptedOnlyTrips}
        activeBooking={activeBooking}
        driver={driver}
        onlineStatus={onlineStatus}
        onToggleOnline={handleToggleOnline}
        onSelectBooking={() => {
          setActiveBottomTab('HOME');
        }}
        onOpenAssignedBooking={(bookingId) => {
          setIsUpcomingTripsModalOpen(false);
          setIsNewTripsModalOpen(true);
        }}
        onCancelBooking={async (bookingId, reason) => {
          await handleDeclineDispatch(`dispatch-${bookingId}`, bookingId, reason || 'Driver requested cancellation');
        }}
      />

      {/* Driver Vehicles Modal (Accessible from both Home and Profile tabs) */}
      <DriverVehiclesModal
        visible={isVehicleModalOpen}
        onClose={() => setIsVehicleModalOpen(false)}
        vehicles={registeredFleets}
        onSaveVehicles={handleSaveVehicles}
        onOpenDocuments={(vehIdx) => router.push({ pathname: '/documents', params: { vehicleIndex: String(vehIdx), fromVehicle: 'true' } })}
      />

      {/* Driver Profile Edit Modal */}
      <DriverProfileModal
        visible={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        driver={driver}
        onSaveProfile={handleSaveProfile}
      />

      {/* Language Selection Modal */}
      <LanguageSelectionModal
        visible={isLangModalOpen}
        isFirstTime={true}
        onClose={async () => {
          const cleanPhone = (driver?.phone || '').replace(/\D/g, '').slice(-10);
          await markNewDriverLangPromptDone(cleanPhone);
          await clearNewDriverFlag(cleanPhone);
          setIsLangModalOpen(false);
        }}
        onLanguageSelected={async () => {
          const cleanPhone = (driver?.phone || '').replace(/\D/g, '').slice(-10);
          await markNewDriverLangPromptDone(cleanPhone);
          await clearNewDriverFlag(cleanPhone);
          setIsLangModalOpen(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  bgProtectionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  bgProtectionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  bgProtectionPulseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#16a34a',
  },
  bgProtectionTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#15803d',
    flex: 1,
  },
  bgProtectionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  bgProtectionAction: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#008860',
  },
  mainHeaderWhite: {
    backgroundColor: '#162636',
    borderBottomWidth: 0,
    paddingLeft: 16,
    paddingRight: 16,
    paddingBottom: 12,
    zIndex: 50,
  },
  headerBarInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLogoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  driverHeaderLogo: {
    width: 60,
    height: 31,
  },
  headerLogoDivider: {
    width: 1.5,
    height: 26,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
    marginHorizontal: 9,
    borderRadius: 1,
  },
  headerPartnerBadge: {
    flexDirection: 'column',
    justifyContent: 'center',
  },
  headerPartnerTitle: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 18,
    letterSpacing: 0.4,
  },
  headerDriverAppTitle: {
    color: '#FF6500',
    fontSize: 13,
    fontWeight: '900',
    lineHeight: 16,
    letterSpacing: 0.3,
  },
  headerRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  notificationBellHeader: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notificationBellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    backgroundColor: '#FF6500',
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: '#162636',
    zIndex: 10,
    elevation: 4,
  },
  notificationBellBadgeText: {
    color: '#ffffff',
    fontSize: 9.5,
    fontWeight: '900',
    textAlign: 'center',
    lineHeight: 12,
  },
  avatarRingHeader: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarFallbackIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImageHeader: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  avatarNotificationBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#f97316',
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarNotificationBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '900',
  },
  homeTabWrapper: {
    paddingBottom: 24,
    backgroundColor: '#F8FAFC',
  },
  heroCardOuter: {
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 18,
    backgroundColor: '#FEFEFE',
    borderWidth: 1.2,
    borderColor: '#BFCCDF',
    shadowColor: '#5A7CA6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.6,
    shadowRadius: 12,
    elevation: 6,
  },
  heroCardOuterSmall: {
    marginHorizontal: 10,
    marginTop: 8,
    borderRadius: 16,
  },
  heroCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  heroCardContentSmall: {
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  homeMenuSectionWrapper: {
    marginTop: 8,
  },
  heroDriverGroupLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 6,
    minWidth: 0,
  },
  heroAvatarContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#FF6500',
    padding: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#162636',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 1.5 },
    shadowRadius: 3,
    elevation: 2,
    position: 'relative',
    flexShrink: 0,
  },
  heroAvatarContainerSmall: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  heroAvatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: 24,
  },
  heroAvatarFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 24,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarStatusDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 13,
    height: 13,
    borderRadius: 6.5,
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  heroInfoBlock: {
    marginLeft: 10,
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  heroGreetingText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 0.2,
    marginBottom: 1,
    lineHeight: 15,
  },
  heroGreetingTextSmall: {
    fontSize: 11,
    lineHeight: 13,
  },
  heroCardRight: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center',
  },
  heroCardName: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0a192f',
    letterSpacing: -0.2,
    lineHeight: 22,
    textAlign: 'left',
  },
  heroCardNameSmall: {
    fontSize: 15.5,
    lineHeight: 19,
  },
  heroCardPlateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2.5,
    flexWrap: 'nowrap',
    minWidth: 0,
  },
  heroCardPlate: {
    fontSize: 13,
    fontWeight: '800',
    color: '#334155',
    letterSpacing: 0.3,
    flexShrink: 0,
  },
  heroCardPlateSmall: {
    fontSize: 11.5,
  },
  heroDutyToggleTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 2,
    alignSelf: 'center',
    flexShrink: 0,
  },
  heroDutyToggleTrackSmall: {
    padding: 1.5,
    borderRadius: 14,
  },
  heroDutyToggleSegment: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 14,
  },
  heroDutyToggleSegmentOnlineActive: {
    backgroundColor: '#046a38',
    shadowColor: '#046a38',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 2,
  },
  heroDutyToggleSegmentOfflineActive: {
    backgroundColor: '#991b1b',
    shadowColor: '#991b1b',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 2,
  },
  heroDutyToggleDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginRight: 3.5,
  },
  heroDutyToggleText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.1,
  },
  heroDutyToggleTextActive: {
    color: '#ffffff',
  },
  heroCardDivider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginHorizontal: 14,
    marginTop: 4,
    marginBottom: 10,
  },
  heroTripsSummaryRow: {
    flexDirection: 'column',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  heroTripWhiteCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    shadowColor: '#1e3a8a',
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.20,
    shadowRadius: 10,
    elevation: 7,
    minHeight: 64,
  },
  heroTripCardPeach: {
    backgroundColor: '#fff3e3',
    borderColor: '#fed7aa',
  },
  heroTripCardSky: {
    backgroundColor: '#e2f3fd',
    borderColor: '#bae6fd',
  },
  heroTripIconBox: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  heroTripInfoBox: {
    flex: 1,
    justifyContent: 'center',
  },
  heroTripTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f2744',
    letterSpacing: -0.2,
    lineHeight: 16,
  },
  heroTripSub: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748b',
    marginTop: 1,
    lineHeight: 13,
  },
  heroTripCountBadgeOrange: {
    backgroundColor: '#ea580c',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTripCountBadgeBlue: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTripCountBadgeText: {
    color: '#ffffff',
    fontSize: 10.5,
    fontWeight: '800',
  },
  heroTripPopupBadgeOrange: {
    backgroundColor: '#ea580c',
    borderRadius: 12,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#ffffff',
    ...Platform.select({
      ios: {
        shadowColor: '#ea580c',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.4,
        shadowRadius: 3,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  heroTripPopupBadgeBlue: {
    backgroundColor: '#2563eb',
    borderRadius: 12,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#ffffff',
    ...Platform.select({
      ios: {
        shadowColor: '#2563eb',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.4,
        shadowRadius: 3,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  heroTripPopupBadgeBlueSoft: {
    backgroundColor: '#3b82f6',
    borderRadius: 12,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#ffffff',
    elevation: 2,
  },
  heroTripPopupBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '900',
  },
  heroCardsGridInside: {
    flexDirection: 'column',
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 8,
  },
  heroCardGridItem: {
    width: '100%',
    backgroundColor: '#FEFEFE',
    borderRadius: 15,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderWidth: 1.2,
    borderColor: '#BFCCDF',
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    minHeight: 60,
    shadowColor: '#5A7CA6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.6,
    shadowRadius: 10,
    elevation: 5,
  },
  heroCardGridIconBox: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  heroCardGridTextBox: {
    flex: 1,
    justifyContent: 'center',
  },
  heroCardGridTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f2744',
    letterSpacing: -0.2,
    lineHeight: 16,
  },
  heroCardGridSub: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 1.5,
    fontWeight: '500',
    lineHeight: 13,
  },
  /* Pastel Card Backgrounds (from user palette) */
  heroCardBgPeach: {
    backgroundColor: '#fff3e3',
    borderColor: '#fed7aa',
  },
  heroCardBgSky: {
    backgroundColor: '#e2f3fd',
    borderColor: '#bae6fd',
  },
  heroCardBgMint: {
    backgroundColor: '#e8fce0',
    borderColor: '#bbf7d0',
  },
  heroCardBgLavender: {
    backgroundColor: '#efe2fa',
    borderColor: '#e9d5ff',
  },
  heroCardBgIce: {
    backgroundColor: '#e3f1fc',
    borderColor: '#bfdbfe',
  },
  dashboardCardBgPeach: {
    backgroundColor: '#fff3e3',
    borderColor: '#fed7aa',
  },
  dashboardCardBgSky: {
    backgroundColor: '#e2f3fd',
    borderColor: '#bae6fd',
  },
  dashboardCardBgMint: {
    backgroundColor: '#e8fce0',
    borderColor: '#bbf7d0',
  },
  dashboardCardBgLavender: {
    backgroundColor: '#efe2fa',
    borderColor: '#e9d5ff',
  },
  dashboardCardBgIce: {
    backgroundColor: '#e3f1fc',
    borderColor: '#bfdbfe',
  },
  homeCardsContainer: {
    marginTop: 12,
    paddingHorizontal: 14,
    zIndex: 20,
  },
  stickyTopBarContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  stickyHeaderBackdropWhite: {
    backgroundColor: '#ffffff',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  heroBannerContainer: {
    width: '100%',
    overflow: 'hidden',
  },
  heroBannerBackground: {
    width: '100%',
  },
  heroOverlay: {
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  compactHeader: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  miniDutyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
  },
  miniDutyBadgeOnline: {
    backgroundColor: '#ecfdf5',
    borderColor: '#10b981',
  },
  miniDutyBadgeOffline: {
    backgroundColor: '#fef2f2',
    borderColor: '#ef4444',
  },
  miniDutyText: {
    fontSize: 11,
    fontWeight: '800',
  },
  heroTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  heroBrandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: -32,
  },
  kandyCabsLogo: {
    height: 46,
    width: 155,
  },
  chauffeurBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderWidth: 1.5,
    borderColor: '#ea580c',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  chauffeurBadgeText: {
    color: '#ea580c',
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  heroTopRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatarRingTop: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 3,
  },
  avatarEmojiTop: {
    fontSize: 20,
  },
  bellBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(30, 41, 59, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    position: 'relative',
  },
  bellIcon: {
    fontSize: 16,
  },
  bellBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#ea580c',
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '900',
  },
  heroContentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  heroSloganBox: {
    flex: 1,
    paddingRight: 10,
  },
  heroSloganWhite: {
    fontSize: 27,
    fontWeight: '900',
    color: '#ffffff',
    lineHeight: 31,
    letterSpacing: -0.5,
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  heroSloganOrange: {
    fontSize: 27,
    fontWeight: '900',
    color: '#ea580c',
    lineHeight: 31,
    letterSpacing: -0.5,
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  heroSloganSub: {
    fontSize: 9,
    fontWeight: '800',
    color: '#cbd5e1',
    letterSpacing: 1.5,
    marginTop: 4,
  },
  heroBottomBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
  },
  heroGpsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(51, 65, 85, 0.9)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  heroGpsText: {
    fontSize: 11.5,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: '700',
    color: '#ffffff',
  },
  heroDriverBox: {
    alignItems: 'flex-start',
  },
  avatarRing: {
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 3,
    borderColor: '#ffffff',
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 5,
    position: 'relative',
  },
  avatarPhotoClipper: {
    width: 60,
    height: 60,
    borderRadius: 30,
    overflow: 'hidden',
    backgroundColor: '#1e293b',
  },
  avatarEmoji: {
    fontSize: 34,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  heroDriverName: {
    fontSize: 16,
    fontWeight: '900',
    color: '#ffffff',
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  heroVehiclePlate: {
    fontSize: 12,
    fontWeight: '800',
    color: '#e2e8f0',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 1,
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  heroVehicleModel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#cbd5e1',
    marginTop: 1,
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  heroTierBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: '#facc15',
    marginTop: 2,
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  dutyCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 22,
    borderWidth: 1.5,
  },
  dutyCapsuleOnline: {
    backgroundColor: 'rgba(6, 78, 59, 0.88)',
    borderColor: '#10b981',
  },
  dutyCapsuleOffline: {
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderColor: '#ef4444',
  },
  dutyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  dutyCapsuleText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  gpsBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#1e293b',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  gpsBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  gpsDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  gpsDotActive: {
    backgroundColor: '#10b981',
  },
  gpsDotInactive: {
    backgroundColor: '#64748b',
  },
  gpsCoordsText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#cbd5e1',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  gpsRefreshBtn: {
    backgroundColor: '#334155',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  gpsRefreshText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ea580c',
  },
  mainScrollView: {
    flex: 1,
    backgroundColor: '#FEFEFE',
    zIndex: 10,
  },
  mainScrollViewHome: {
    backgroundColor: 'transparent',
    zIndex: 10,
    marginTop: 0,
  },
  mainScrollViewProfile: {
    backgroundColor: '#ffffff',
  },
  scrollContent: {
    padding: 14,
    paddingBottom: Platform.OS === 'android' ? 78 : 88,
  },
  scrollContentHome: {
    padding: 0,
    paddingBottom: Platform.OS === 'android' ? 78 : 88,
  },
  scrollContentProfile: {
    padding: 16,
    paddingBottom: Platform.OS === 'android' ? 76 : 84,
    backgroundColor: '#ffffff',
  },
  cardWrapper: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
    overflow: 'hidden',
    marginBottom: 20,
    zIndex: 20,
  },
  subTabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    backgroundColor: '#ffffff',
  },
  subTabItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    position: 'relative',
  },
  subTabItemActive: {
    backgroundColor: '#ffffff',
  },
  subTabEmoji: {
    fontSize: 14,
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
  },
  subTabTextActive: {
    color: '#ea580c',
    fontWeight: '900',
  },
  subTabUnderline: {
    position: 'absolute',
    bottom: 0,
    left: 12,
    right: 12,
    height: 3,
    backgroundColor: '#ea580c',
    borderRadius: 2,
  },
  tripCardContent: {
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  bookingTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  bookingIdLabel: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '700',
  },
  bookingIdNumber: {
    fontSize: 18,
    fontWeight: '900',
    color: '#ea580c',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 1,
  },
  onRouteBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  onRouteDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#d97706',
  },
  onRouteBadgeText: {
    color: '#b45309',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  onRouteBadgeWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  onRouteDotWarning: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#dc2626',
  },
  onRouteBadgeTextWarning: {
    color: '#b91c1c',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  timingNearWarningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 2,
  },
  timingNearWarningText: {
    fontSize: 11.5,
    color: '#dc2626',
    fontWeight: '600',
    flex: 1,
    lineHeight: 16,
  },
  onTripBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  onTripDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#16a34a',
  },
  onTripBadgeText: {
    color: '#15803d',
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  stepperContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#edf5fe',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dbeafe',
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginTop: 6,
    marginBottom: 4,
  },
  stepperLeft: {
    flex: 1,
  },
  stepperViewRouteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 6,
    paddingHorizontal: 6,
  },
  stepperViewRouteText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#2563eb',
  },
  stepPoint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  pickupPin: {
    marginTop: 1,
  },
  dropPin: {
    marginTop: 1,
  },
  pickupCircle: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#16a34a',
    marginTop: 2,
  },
  dropCircle: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#dc2626',
    marginTop: 2,
  },
  dashedTrail: {
    width: 0,
    height: 15,
    borderStyle: 'dashed',
    borderWidth: 1,
    borderColor: '#475569',
    marginLeft: 7,
    marginVertical: 2,
  },
  stepTextGroup: {
    flex: 1,
  },
  locationTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    lineHeight: 20,
  },
  locationSubtitle: {
    fontSize: 10,
    color: '#94a3b8',
    marginTop: 1,
  },
  stopNumCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#fef3c7',
    borderWidth: 1.5,
    borderColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stopNumText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#92400e',
  },
  stopSubtitle: {
    fontSize: 10,
    fontWeight: '700',
    color: '#b45309',
    marginTop: 1,
  },
  tripDateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    paddingVertical: 5,
    marginTop: 6,
    marginBottom: 2,
  },
  tripDateBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 6,
    flexWrap: 'wrap',
  },
  tripDateBannerLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0369a1',
    letterSpacing: 0.5,
  },
  tripDateBannerValue: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  todayTagPill: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#86efac',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginLeft: 6,
  },
  todayTagText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#15803d',
    letterSpacing: 0.5,
  },
  tomorrowTagPill: {
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginLeft: 6,
  },
  tomorrowTagText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#b45309',
    letterSpacing: 0.5,
  },
  dispatchReqsSection: {
    paddingHorizontal: 2,
    paddingVertical: 7,
    marginTop: 6,
    marginBottom: 4,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  dispatchReqsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 6,
  },
  dispatchReqsHeading: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  dispatchReqsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 2,
  },
  reqPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 3,
  },
  reqPillHighlight: {},
  reqPillWarning: {},
  reqPillInfo: {},
  reqLineSeparator: {
    width: 1,
    height: 12,
    backgroundColor: '#cbd5e1',
    marginHorizontal: 8,
    alignSelf: 'center',
  },
  reqPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  reqPillTextHighlight: {
    color: '#c2410c',
  },
  reqPillTextWarning: {
    color: '#b45309',
  },
  reqPillTextInfo: {
    color: '#1d4ed8',
  },
  dispatchNotesBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginTop: 6,
  },
  dispatchNotesText: {
    flex: 1,
    fontSize: 11,
    fontStyle: 'italic',
    color: '#475569',
  },
  infoGridContainer: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 8,
  },
  infoGridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  infoCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 8,
  },
  infoCellIcon: {
    marginRight: 2,
  },
  infoCellContent: {
    flex: 1,
    justifyContent: 'center',
  },
  infoCellLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 2,
  },
  infoCellValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
    lineHeight: 17,
  },
  infoCellSubPhone: {
    fontSize: 10.5,
    color: '#ea580c',
    fontWeight: '700',
    marginTop: 1,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  infoRowHorizontalDivider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginHorizontal: 8,
  },
  infoThreeColsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  infoThreeCol: {
    flex: 1,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoColDivider: {
    width: 1,
    backgroundColor: '#e2e8f0',
    alignSelf: 'stretch',
    marginVertical: 2,
    marginHorizontal: 2,
  },
  infoColHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    marginBottom: 4,
    width: '100%',
  },
  infoColHeaderLabel: {
    fontSize: 8.5,
    color: '#64748b',
    fontWeight: '700',
    textAlign: 'center',
  },
  infoColValDark: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
    lineHeight: 16,
    textAlign: 'center',
  },
  infoColSubPhone: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 1,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textAlign: 'center',
  },
  rupeeCircleBadge: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#1d4ed8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rupeeCircleText: {
    color: '#ffffff',
    fontSize: 9.5,
    fontWeight: '900',
    lineHeight: 11,
  },
  infoFareValBold: {
    fontSize: 14.5,
    fontWeight: '900',
    color: '#0f172a',
    marginTop: 2,
    textAlign: 'center',
  },
  advancePaidBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 10,
    marginBottom: 4,
  },
  advancePaidLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  advancePaidLabel: {
    fontSize: 10.5,
    color: '#64748b',
    fontWeight: '700',
  },
  advancePaidValue: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#059669',
    marginTop: 1,
  },
  primaryButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  blueInspectionBtn: {
    flex: 1,
    backgroundColor: '#2563eb',
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  inspectionBtnText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontWeight: '900',
    letterSpacing: 0.2,
  },
  greenStartTripBtn: {
    flex: 1,
    backgroundColor: '#059669',
    borderRadius: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  onTripBtn: {
    flex: 1,
    backgroundColor: '#2563eb',
    borderRadius: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  greenBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  creamViewRouteBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 20,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  creamBtnText: {
    color: '#ea580c',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  quickActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 10,
  },
  quickActionPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingVertical: 10,
    borderRadius: 20,
  },
  quickActionText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0f172a',
  },
  quickActionPillLocked: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
    opacity: 0.85,
  },
  quickActionTextLocked: {
    color: '#94a3b8',
  },
  tripStartLockedCard: {
    backgroundColor: '#fffbeb',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#fde68a',
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  tripStartLockedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  tripStartLockedTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#b45309',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  tripStartLockedSubtitle: {
    fontSize: 11,
    color: '#92400e',
    textAlign: 'center',
    lineHeight: 15,
  },
  emptyCardInner: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  upcomingBookingItemCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  upcomingBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  upcomingBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#2563eb',
    letterSpacing: 0.2,
  },
  infoColTopLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginBottom: 2,
  },
  infoColLabel: {
    fontSize: 9,
    color: '#64748b',
    fontWeight: '700',
  },
  infoColMainText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0f172a',
    textAlign: 'center',
  },
  lockedUpcomingStartBtn: {
    backgroundColor: '#f1f5f9',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  lockedUpcomingStartText: {
    color: '#64748b',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  availableQueueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  availableQueueBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#15803d',
  },
  separateQueuedCardWrapper: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 5,
    overflow: 'hidden',
    zIndex: 15,
  },
  separateQueuedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  separateQueuedHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  separateQueuedTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  queuedBadgeLight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  queuedBadgeTextLight: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#2563eb',
  },
  separateQueuedCardBody: {
    padding: 16,
    gap: 14,
  },
  separateQueuedItemCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    padding: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  emptyCardInnerEmoji: {
    fontSize: 32,
    marginBottom: 8,
  },
  emptyCardInnerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  emptyCardInnerSubtitle: {
    fontSize: 11,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
  },
  dispatchesSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  dispatchesCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
  },
  dispatchesHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  cardHeaderDivider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    width: '100%',
  },
  dispatchesTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  dispatchesCount: {
    color: '#64748b',
    fontWeight: '500',
  },
  pausedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  pausedText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  listeningBadgeLight: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    gap: 5,
  },
  listeningTextLight: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  listeningDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  offlineBoxWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
    marginBottom: 16,
  },
  offlineCardBody: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 24,
  },
  offDutyIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 12,
  },
  offDutyPauseBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#ea580c',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  offDutyTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0f172a',
    textAlign: 'center',
  },
  offDutySubtitle: {
    fontSize: 12.5,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
    maxWidth: 290,
  },
  goDutyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0f2744',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
    marginTop: 18,
    shadowColor: '#0f2744',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  goDutyGreenDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#22c55e',
    marginRight: 8,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  goDutyBtnText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  /* Clean Profile Settings List (Seamless flat list with fine line separators, no outer box, no border, no shadow) */
  profileListCard: {
    backgroundColor: 'transparent',
    borderRadius: 0,
    borderWidth: 0,
    borderColor: 'transparent',
    overflow: 'visible',
    marginTop: 0,
    marginBottom: 20,
    shadowColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  profileListItem: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 6,
    backgroundColor: 'transparent',
  },
  profileListDivider: {
    height: 1,
    backgroundColor: '#e2e8f0',
    width: '100%',
  },
  profileListItemLogout: {
    backgroundColor: 'transparent',
  },
  /* Full-Width Quick Access Dashboard Cards (1 section in 1 row) */
  dashboardCardsGrid: {
    flexDirection: 'column',
    marginTop: 8,
    marginBottom: 20,
    gap: 10,
  },
  dashboardCardItem: {
    width: '100%',
    backgroundColor: '#FEFEFE',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    shadowColor: '#64748b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
    minHeight: 64,
  },
  dashboardCardLogoutItem: {
    borderColor: '#fee2e2',
    backgroundColor: '#fff7f7',
  },
  cardDarkIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#162636',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardPureIconBox: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  handRupeeIcon: {
    width: 26,
    height: 26,
  },
  cardOrangeDivider: {
    width: 2.5,
    height: 22,
    backgroundColor: '#FF6500',
    marginHorizontal: 12,
    borderRadius: 1.5,
  },
  cardRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardOrangeAlertBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FF6500',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  cardOrangeAlertText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '900',
    lineHeight: 15,
  },
  cardNotifCountBadge: {
    backgroundColor: '#FF6500',
    borderRadius: 11,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  cardNotifCountText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontWeight: '900',
  },
  dashboardCardIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#162636',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dashboardCardTextBox: {
    flex: 1,
    justifyContent: 'center',
  },
  dashboardCardTitle: {
    fontFamily: 'Roboto',
    fontSize: 15,
    fontWeight: '900',
    color: '#00142A',
    letterSpacing: -0.2,
    lineHeight: 18,
  },
  dashboardCardSub: {
    fontFamily: 'Roboto',
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
    marginTop: 2,
    lineHeight: 15,
  },
  dashboardCardChevron: {
    marginLeft: 2,
    flexShrink: 0,
  },
  dashboardCardItemFull: {
    width: '100%',
    backgroundColor: '#FEFEFE',
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 10,
    marginBottom: 11,
    borderWidth: 1.2,
    borderColor: '#BFCCDF',
    shadowColor: '#5A7CA6',
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.75,
    shadowRadius: 16,
    elevation: 8,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    minHeight: 72,
  },
  dashboardCardAlertBadge: {
    position: 'absolute',
    top: 7,
    right: 8,
  },
  dashboardCardNotifBadge: {
    position: 'absolute',
    top: 7,
    right: 8,
    backgroundColor: '#DC702F',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  dashboardCardNotifBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '900',
  },
  radarCardWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
    marginBottom: 16,
  },
  radarCardBody: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 24,
  },
  radarIconCircleDark: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  radarTitleDark: {
    fontSize: 15,
    fontWeight: '900',
    color: '#0f2744',
    textAlign: 'center',
  },
  radarSubtitleDark: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
    maxWidth: 300,
  },
  radarPillOrange: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 16,
    marginTop: 16,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
  },
  radarPulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#0f2744',
    marginRight: 8,
  },
  radarPillTextOrange: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0f2744',
  },
  homeDirectDispatchSection: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 14,
    marginTop: 12,
    gap: 12,
  },
  homeDirectDispatchCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#1e3a8a',
    shadowOpacity: 0.20,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 7 },
    elevation: 7,
  },
  floatingDispatchCardWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  dispatchHeaderBanner: {
    marginBottom: 0,
  },
  dispatchHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  newAlertBadgeFull: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#051329',
    width: '100%',
    height: 38,
    borderRadius: 10,
    paddingHorizontal: 14,
    marginBottom: 0,
  },
  newAlertTextWhite: {
    fontSize: 14,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  dispatchRefText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#0f2744',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  distanceBadgeLight: {
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  distanceBadgeTextLight: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0f2744',
  },
  /* Table Grid: Rows and Columns matching Reference */
  dispatchTableContainer: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    overflow: 'hidden',
    marginTop: 4,
    marginBottom: 0,
  },
  dispatchTableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    minHeight: 34,
    alignItems: 'stretch',
  },
  dispatchTableRowLast: {
    borderBottomWidth: 0,
  },
  dispatchTableColLabel: {
    width: 138,
    backgroundColor: '#f8fafc',
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  dispatchTableLabelText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#000000',
  },
  dispatchTableSubLabelText: {
    fontSize: 10.5,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 1,
  },
  dispatchTablePayoutLabelText: {
    fontWeight: '800',
    color: '#0f172a',
  },
  dispatchTableColValue: {
    flex: 1,
    backgroundColor: '#ffffff',
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  dispatchTableValueText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#000000',
  },
  dispatchTablePayoutValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000000',
  },
  dispatchAmountCard: {
    backgroundColor: '#edf5fe',
    borderWidth: 1,
    borderColor: '#c8dcf7',
    borderRadius: 8,
    marginTop: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dispatchAmountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  dispatchAmountLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#000000',
  },
  dispatchAmountValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#000000',
  },
  dispatchTollNoteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#071A33',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginTop: 6,
    marginBottom: 2,
  },
  dispatchTollNoteText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#ffffff',
    flex: 1,
  },
  dispatchAmountDivider: {
    height: 1,
    backgroundColor: '#c8dcf7',
    marginVertical: 6,
  },
  dispatchAmountTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 2,
  },
  dispatchAmountTotalLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000000',
  },
  dispatchAmountTotalValue: {
    fontSize: 16.5,
    fontWeight: '900',
    color: '#000000',
  },
  dispatchTableValueMonospace: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f2744',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  tableTagPill: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  tableTagText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#b45309',
  },
  otherTripsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingTop: 8,
    paddingBottom: 4,
  },
  otherTripsHeaderTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  lockedTripBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  lockedTripBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748b',
  },
  dispatchActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  declineDispatchBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#D00000',
    backgroundColor: '#D00000',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineDispatchBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
  acceptDispatchBtn: {
    flex: 1.5,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#008800',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#008800',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  acceptDispatchBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
  verificationDispatchBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#059669',
    borderWidth: 1.5,
    borderColor: '#34d399',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  verificationDispatchBtnText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.6,
  },
  verificationSlideGreenBtn: {
    width: '100%',
    height: 56,
    borderRadius: 28,
    backgroundColor: '#059669',
    borderWidth: 1.5,
    borderColor: '#34d399',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
  },
  verificationSlideGreenBtnText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.8,
    textShadowColor: 'rgba(0, 0, 0, 0.25)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  acceptDispatchBtnGreen: {
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  manageActiveTripBtn: {
    width: '100%',
    backgroundColor: '#16a34a',
    borderRadius: 26,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#16a34a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  manageActiveTripBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  acceptDispatchArrow: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '900',
  },
  tabSectionContainer: {
    gap: 12,
  },
  monthSelectorBoxWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  monthSelectorLabelDark: {
    fontSize: 9,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 8,
  },
  monthPillsScroll: {
    gap: 8,
  },
  monthPillWhite: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  monthPillActiveOrange: {
    backgroundColor: '#162636',
    borderColor: '#162636',
  },
  monthPillTextDark: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  monthPillTextWhite: {
    color: '#ffffff',
    fontWeight: '900',
  },
  earningsKpiCardWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  kpiHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  kpiHeaderLabelOrange: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#162636',
  },
  kpiTripsCountBadgeLight: {
    paddingHorizontal: 0,
    paddingVertical: 2,
  },
  kpiTripsCountTextGreen: {
    fontSize: 12,
    fontWeight: '800',
    color: '#059669',
  },
  kpiTotalEarningsAmountDark: {
    fontSize: 24,
    fontWeight: '900',
    color: '#0f172a',
    marginVertical: 4,
  },
  kpiSubBreakdownRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  kpiSubTextDark: {
    fontSize: 11,
    color: '#64748b',
  },
  kpiSettlementRowLight: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
  },
  kpiSettledPillLight: {
    flex: 1,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  kpiSettledLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#059669',
  },
  kpiSettledCountText: {
    fontSize: 16,
    fontWeight: '900',
    color: '#059669',
    marginTop: 2,
  },
  kpiPendingPillLight: {
    flex: 1,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  kpiPendingLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#b45309',
  },
  kpiPendingCountText: {
    fontSize: 16,
    fontWeight: '900',
    color: '#b45309',
    marginTop: 2,
  },
  tripsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  tripsHeaderTitleDark: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  refreshBtnLight: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  refreshBtnTextOrange: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#162636',
  },
  emptyCardWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyCardEmoji: {
    fontSize: 32,
    marginBottom: 6,
  },
  emptyCardTitleDark: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  emptyCardSubtitleDark: {
    fontSize: 11,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
  },
  tripCardWhiteBorder: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  tripCardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  tripCardRef: {
    fontSize: 15.5,
    fontWeight: '900',
    color: '#0f172a',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  tripCardDate: {
    fontSize: 12.5,
    color: '#64748b',
    marginTop: 2,
  },
  tripStatusBadgeGroup: {
    alignItems: 'flex-end',
    gap: 4,
  },
  tripBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6,
  },
  settledBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6,
  },
  badgeGreen: {
    backgroundColor: '#dcfce7',
  },
  badgeAmber: {
    backgroundColor: '#fef3c7',
  },
  badgeRose: {
    backgroundColor: '#fee2e2',
  },
  badgeTextGreen: {
    fontSize: 11,
    fontWeight: '800',
    color: '#15803d',
  },
  badgeTextAmber: {
    fontSize: 11,
    fontWeight: '800',
    color: '#b45309',
  },
  badgeTextRose: {
    fontSize: 11,
    fontWeight: '800',
    color: '#b91c1c',
  },
  tripCardRoute: {
    backgroundColor: '#f8fafc',
    padding: 10,
    borderRadius: 10,
    marginVertical: 8,
  },
  tripRouteLine: {
    fontSize: 13,
    color: '#0f172a',
    marginVertical: 2,
    lineHeight: 19,
  },
  tripDistanceLine: {
    fontSize: 12,
    color: '#64748b',
  },
  tripRouteMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  tripRouteVendorCostText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#0f2744',
  },
  tripPaymentStatusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
    marginTop: 8,
  },
  tripPaymentStatusLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  tripPaymentVendorCostSub: {
    fontSize: 12.5,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 2,
  },
  settledBadgePillInline: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 6,
  },
  supportHeaderCardWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  supportHeaderEmoji: {
    fontSize: 32,
    marginBottom: 6,
  },
  supportHeaderTitleDark: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0f172a',
  },
  supportHeaderSubtitleDark: {
    fontSize: 11,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 16,
  },
  supportActionCardWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  supportActionIconCircleGreen: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportActionIconCircleEmerald: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportActionIcon: {
    fontSize: 20,
  },
  supportActionTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#0f172a',
  },
  supportActionSubtitle: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 1,
  },
  supportActionPhone: {
    fontSize: 11,
    fontWeight: '800',
    color: '#059669',
    marginTop: 2,
  },
  supportActionEmeraldText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#059669',
    marginTop: 2,
  },
  supportActionArrow: {
    fontSize: 18,
    color: '#94a3b8',
    fontWeight: '800',
  },
  supportSosCard: {
    backgroundColor: '#450a0a',
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#b91c1c',
  },
  sosIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#7f1d1d',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosIcon: {
    fontSize: 20,
  },
  sosTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#fecaca',
  },
  sosSubtitle: {
    fontSize: 10,
    color: '#fca5a5',
    marginTop: 1,
  },
  faqBoxWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  faqTitleOrange: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ea580c',
    marginBottom: 6,
  },
  faqItemDark: {
    fontSize: 11,
    color: '#334155',
    lineHeight: 16,
    marginVertical: 2,
  },
  profileHeroCardWhite: {
    backgroundColor: '#ffffff',
    paddingVertical: 12,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 16,
  },
  profileHeroAvatarOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 2.5,
    borderColor: '#ea580c',
    padding: 2,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  profileHeroAvatarInner: {
    width: 63,
    height: 63,
    borderRadius: 31.5,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileHeroAvatarImg: {
    width: '100%',
    height: '100%',
  },
  profileHeroAvatarFallback: {
    width: '100%',
    height: '100%',
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileHeroCameraBadge: {
    position: 'absolute',
    bottom: -2,
    left: 24,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 2,
  },
  profileHeroOnlineDot: {
    position: 'absolute',
    bottom: 2,
    right: 0,
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  profileHeroInfo: {
    marginLeft: 14,
    flex: 1,
  },
  profileHeroName: {
    color: '#0f2744',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  profileHeroRole: {
    color: '#64748b',
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 1,
  },
  profileHeroPhoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  profileHeroPhone: {
    color: '#64748b',
    fontSize: 13,
    fontWeight: '600',
  },
  profileHeroRatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fef3c7',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 12,
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  profileHeroRatingText: {
    color: '#b45309',
    fontSize: 11.5,
    fontWeight: '700',
  },
  profileHeroChevronBtn: {
    padding: 6,
  },
  profileKycBannerComplete: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#0f2744',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  profileKycIconComplete: {
    width: 32,
    height: 32,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  profileKycTitleComplete: {
    color: '#065f46',
    fontWeight: '800',
    fontSize: 14.5,
  },
  profileKycSubComplete: {
    color: '#047857',
    fontSize: 11.5,
    marginTop: 2,
  },
  profileKycBadgeVerified: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#86efac',
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  profileKycBadgeVerifiedText: {
    color: '#16a34a',
    fontWeight: '800',
    fontSize: 12,
  },
  profileKycBannerPending: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#0f2744',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  profileKycIconPending: {
    width: 32,
    height: 32,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  profileKycTitlePending: {
    color: '#0f2744',
    fontWeight: '800',
    fontSize: 14.5,
  },
  profileKycSubPending: {
    color: '#334155',
    fontSize: 11.5,
    marginTop: 2,
  },
  profileKycBtnPending: {
    backgroundColor: '#0f2744',
    paddingHorizontal: 13,
    paddingVertical: 6.5,
    borderRadius: 14,
  },
  profileKycBtnPendingText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 12,
  },
  profileCardWhite: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f2744',
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  profileCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  profileCardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileCardHeaderTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f2744',
  },
  profilePlatePill: {
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  profilePlatePillText: {
    color: '#0f2744',
    fontWeight: '800',
    fontSize: 12,
  },
  profileAddCabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f2744',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 9,
    shadowColor: '#0f2744',
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 2,
  },
  profileAddCabBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.2,
  },

  /* Profile Fleet Selector Chips */
  profileFleetNumCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#0f2744',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  profileFleetNumText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
  profileFleetSubtag: {
    fontSize: 10.5,
    color: '#64748b',
    fontWeight: '700',
    marginTop: 1,
  },
  profileCabBoxSection: {
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    padding: 12,
    marginTop: 12,
  },
  profileCabBoxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    marginBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#edf2f7',
  },
  profileCabBoxTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f2744',
  },
  profileFleetEntryBlock: {
    marginTop: 14,
  },
  profileFleetEntryDividerBlock: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1.5,
    borderTopColor: '#f1f5f9',
  },
  profileFleetSubheaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  profileFleetEntryTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f2744',
  },
  profileMiniPlatePill: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  profileMiniPlatePillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0f2744',
    letterSpacing: 0.5,
  },
  profileFleetContainer: {
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    padding: 10,
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  profileFleetMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  profileFleetMetaTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0f2744',
  },
  profileFleetMetaSub: {
    fontSize: 10.5,
    color: '#64748b',
    fontWeight: '500',
  },
  profileFleetChipsScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  profileFleetChip: {
    minWidth: 145,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1.5,
  },
  profileFleetChipActive: {
    backgroundColor: '#0f2744',
    borderColor: '#0f2744',
    shadowColor: '#0f2744',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 3,
  },
  profileFleetChipInactive: {
    backgroundColor: '#ffffff',
    borderColor: '#e2e8f0',
  },
  profileFleetChipTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileFleetChipIconBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  profileFleetChipIconBoxActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  profileFleetChipPlate: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
    flex: 1,
  },
  profileFleetChipPlateActive: {
    color: '#ffffff',
  },
  profileFleetChipBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    gap: 6,
  },
  profileFleetChipModel: {
    fontSize: 11,
    color: '#64748b',
    flex: 1,
    fontWeight: '600',
  },
  profileFleetChipModelActive: {
    color: '#cbd5e1',
  },
  profileFleetChipBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileFleetChipBadgeActive: {
    opacity: 0.95,
  },
  profileCabColsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  profileCabCol: {
    flex: 1,
  },
  profileCabColLabel: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '500',
  },
  profileCabColValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f2744',
    marginTop: 3,
  },
  profileCabColDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#e2e8f0',
    marginHorizontal: 8,
  },
  profileSeatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
  },
  profileSeatingLabel: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  profileSeatingValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f2744',
  },
  profileViewDocsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 14,
  },
  profileViewDocsBtnExpired: {
    backgroundColor: '#fff5f5',
    borderColor: '#fecaca',
  },
  profileViewDocsBtnPending: {
    backgroundColor: '#fffdf5',
    borderColor: '#fde68a',
  },
  profileViewDocsPillExpired: {
    backgroundColor: '#fee2e2',
    borderColor: '#fca5a5',
  },
  profileViewDocsPillPending: {
    backgroundColor: '#fef3c7',
    borderColor: '#fde68a',
  },
  docMiniAlertBadgePending: {
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  docMiniAlertTextPending: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#b45309',
  },
  docMiniAlertBadgeExpired: {
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  docMiniAlertTextExpired: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#dc2626',
  },
  cabStatusBadgePending: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  cabStatusTextPending: {
    fontSize: 11,
    fontWeight: '800',
    color: '#b45309',
  },
  cabStatusBadgeExpired: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  cabStatusTextExpired: {
    fontSize: 11,
    fontWeight: '800',
    color: '#dc2626',
  },
  cabStatusBadgeVerified: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  cabStatusTextVerified: {
    fontSize: 11,
    fontWeight: '800',
    color: '#16a34a',
  },
  cabStatusBadgeRejected: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  cabStatusTextRejected: {
    fontSize: 11,
    fontWeight: '800',
    color: '#dc2626',
  },
  profileViewDocsIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#ffedd5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileViewDocsTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f2744',
  },
  profileViewDocsSub: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 1,
  },
  profileViewDocsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 2,
  },
  profileViewDocsPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: 'rgb(240, 117, 15)',
  },
  allDocsVerifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  allDocsVerifiedText: {
    color: '#16a34a',
    fontSize: 12,
    fontWeight: '700',
  },
  pendingDocsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  pendingDocsText: {
    color: '#0f2744',
    fontSize: 11.5,
    fontWeight: '700',
  },
  profileDocGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  profileDocMiniCard: {
    flex: 1,
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileDocMiniTitle: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0f2744',
    marginTop: 6,
    marginBottom: 4,
    textAlign: 'center',
  },
  profileDocMiniStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  profileDocMiniStatusGreen: {
    fontSize: 10,
    fontWeight: '700',
    color: '#16a34a',
  },
  profileDocMiniStatusOrange: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ea580c',
  },
  profilePayoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  profilePayoutIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#0f2744',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profilePayoutTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f2744',
  },
  profilePayoutSub: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 2,
  },
  profilePayoutGreenText: {
    color: '#16a34a',
    fontSize: 11.5,
    fontWeight: '700',
  },
  profilePayoutDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    marginVertical: 12,
  },
  profileLangCurrentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff7ed',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  profileLangCurrentBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: 'rgb(240, 117, 15)',
  },
  profileLangSubtext: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
    marginBottom: 12,
  },
  langSelectorRow: {
    flexDirection: 'row',
    gap: 8,
  },
  langSelectorPill: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langSelectorPillActive: {
    backgroundColor: '#f0fdf4',
    borderColor: '#009669',
  },
  langBadgeCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  langBadgeCircleActive: {
    backgroundColor: '#009669',
  },
  langBadgeText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#475569',
  },
  langBadgeTextActive: {
    color: '#ffffff',
  },
  langNameText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
    textAlign: 'center',
  },
  langNameTextActive: {
    color: '#009669',
    fontWeight: '800',
  },
  langCheckmarkBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#009669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  langUncheckedCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
  },
  profileSignOutBtn: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#ffe4e6',
    borderRadius: 14,
    paddingVertical: 7,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  profileSignOutText: {
    color: '#dc2626',
    fontSize: 13.5,
    fontWeight: '800',
  },
  profileSignOutChevronCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#fee2e2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  versionTextDark: {
    color: '#94a3b8',
    fontSize: 10,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 4,
  },
  bottomNavContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 999,
    height: Platform.OS === 'android' ? 66 : 72,
    paddingBottom: Platform.OS === 'android' ? 6 : 14,
    backgroundColor: '#162636',
    flexDirection: 'row',
    alignItems: 'center',
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    borderTopWidth: 1.5,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    overflow: 'hidden',
    elevation: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  bottomNavTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    paddingTop: 3,
    paddingBottom: 7,
  },
  bottomNavTabDivider: {
    width: 1,
    height: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignSelf: 'center',
  },
  bottomActiveBar: {
    position: 'absolute',
    bottom: 0,
    width: 46,
    height: 3.5,
    backgroundColor: '#FF6500',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  bottomNavEmoji: {
    fontSize: 18,
    opacity: 0.6,
  },
  bottomNavEmojiActive: {
    opacity: 1,
  },
  bottomNavText: {
    fontSize: 11.5,
    color: '#ffffff',
    fontWeight: '800',
    marginTop: 2,
    letterSpacing: 0.2,
  },
  bottomNavTextActive: {
    color: '#FF6500',
    fontWeight: '900',
  },
  tabIconWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profilePendingNotificationBadge: {
    position: 'absolute',
    top: -4,
    right: -8,
    backgroundColor: '#FF6500',
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#162636',
  },
  profilePendingNotificationBadgeText: {
    color: '#ffffff',
    fontSize: 9.5,
    fontWeight: '900',
    lineHeight: 12,
    textAlign: 'center',
  },
  avatarPendingDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#ea580c',
    width: 17,
    height: 17,
    borderRadius: 8.5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  avatarPendingDotText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '900',
    lineHeight: 11,
  },
  avatarRingCompact: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#ea580c',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarEmojiCompact: {
    fontSize: 18,
  },
  avatarCompactPhotoClipper: {
    width: 32,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#1e293b',
  },
  avatarImageCompact: {
    width: '100%',
    height: '100%',
  },
  avatarPendingDotCompact: {
    position: 'absolute',
    top: -3,
    right: -3,
    backgroundColor: '#ea580c',
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  /* Top Priority Rejection Alert Card on Dashboard (Redesigned per Reference) */
  dashboardRejectionCard: {
    backgroundColor: '#fff5f5',
    borderWidth: 1.5,
    borderColor: '#fecaca',
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#dc2626',
    shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    elevation: 2,
  },
  dashboardRejectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dashboardRejectionIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#c90016',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dashboardRejectionTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#c90016',
  },
  dashboardRejectionSubtitle: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
    lineHeight: 16,
    fontWeight: '500',
  },
  dashboardRejectionReasonBox: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 14,
    padding: 12,
    marginTop: 12,
  },
  dashboardRejectionReasonHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dashboardRejectionReasonLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#c90016',
  },
  dashboardRejectionReasonPill: {
    backgroundColor: '#fee2e2',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 8,
  },
  dashboardRejectionReasonText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
    lineHeight: 19,
  },
  dashboardRejectionFooterRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 12,
  },
  dashboardRejectionFooterText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '500',
    flex: 1,
    lineHeight: 17,
  },
  dashboardRejectionActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#c90016',
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 14,
    shadowColor: '#c90016',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 2,
  },
  dashboardRejectionActionBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#ffffff',
  },

  pendingKycAlertCard: {
    backgroundColor: '#fff7ed',
    borderWidth: 1.5,
    borderColor: '#fdba74',
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    shadowColor: '#ea580c',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 2,
  },
  pendingKycAlertIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#ffedd5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingKycAlertTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: '#c2410c',
  },
  pendingKycAlertSub: {
    fontSize: 10,
    color: '#7c2d12',
    marginTop: 1,
  },
  pendingKycActionBtn: {
    backgroundColor: '#ea580c',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  pendingKycActionText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '900',
  },
  /* Document Expiry Reminder Card */
  expiryReminderCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1.2,
    borderColor: '#BFCCDF',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
    marginBottom: 12,
    shadowColor: '#5A7CA6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  expiryReminderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  expiryReminderIconCircle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  expiryHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  expiryReminderTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#92400e',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  expiryCountBadge: {
    backgroundColor: '#f59e0b',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  expiryCountBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ffffff',
  },
  expiryReminderSub: {
    fontSize: 11.5,
    color: '#78350f',
    marginTop: 2,
    lineHeight: 16,
  },
  expiryDocsList: {
    marginTop: 12,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
  },
  expiryDocRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  expiryDocRowExpired: {
    backgroundColor: '#fef2f2',
  },
  expiryDocName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  expiryDocDateText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#b45309',
    marginTop: 2,
  },
  expiryDocUpdateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgb(240, 117, 15)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  expiryDocUpdateBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
    marginRight: 2,
  },
  expiryMainCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#d97706',
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 12,
    shadowColor: '#d97706',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 2,
  },
  expiryMainCtaBtnText: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#ffffff',
  },

  kycVerificationCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
    marginBottom: 16,
    shadowColor: '#0f2744',
    shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 10,
    elevation: 3,
    position: 'relative',
    overflow: 'hidden',
  },
  kycWatermarkBg: {
    position: 'absolute',
    right: -15,
    top: 15,
  },
  kycHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kycHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 10,
  },
  kycShieldBox: {
    width: 30,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  kycShieldCheckmarkPos: {
    position: 'absolute',
    top: 6,
    left: 6.5,
  },
  kycHeaderTitleBox: {
    marginLeft: 10,
    flex: 1,
  },
  kycHeaderTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0f2744',
    letterSpacing: -0.2,
  },
  kycHeaderSub: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 15,
  },
  kycCountPill: {
    backgroundColor: '#ffedd5',
    paddingHorizontal: 12,
    paddingVertical: 4.5,
    borderRadius: 14,
    alignSelf: 'flex-start',
  },
  kycCountPillText: {
    color: '#c2410c',
    fontSize: 13.5,
    fontWeight: '800',
  },
  kycSegmentContainer: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 14,
    marginBottom: 8,
  },
  kycSegmentBar: {
    flex: 1,
    height: 4.5,
    borderRadius: 3,
  },
  kycSegmentBarActive: {
    backgroundColor: '#10b981',
  },
  kycSegmentBarInactive: {
    backgroundColor: '#e2e8f0',
  },
  kycDocList: {
    marginTop: 4,
  },
  kycDocRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
  },
  kycDocRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  kycDocIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  kycDocInfo: {
    flex: 1,
  },
  kycDocTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f2744',
  },
  kycStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4.5,
    marginTop: 2.5,
  },
  kycStatusSuccessText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#16a34a',
  },
  kycStatusWarningText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ea580c',
  },
  kycUploadMiniBtn: {
    backgroundColor: '#ffedd5',
    paddingVertical: 5.5,
    paddingHorizontal: 12,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  kycUploadMiniBtnText: {
    color: '#0f2744',
    fontSize: 12,
    fontWeight: '700',
  },
  kycCompleteCtaBtn: {
    backgroundColor: '#0f2744',
    borderRadius: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
    shadowColor: '#0f2744',
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 6,
    elevation: 3,
  },
  kycCompleteCtaBtnText: {
    color: '#ffffff',
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  kycNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 10,
    marginBottom: 2,
  },
  kycNoticeText: {
    fontSize: 11.5,
    color: '#64748b',
    fontWeight: '500',
  },
  radarKycNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 12,
    marginTop: 14,
    gap: 10,
  },
  radarKycIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarKycNoticeTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: '#0f2744',
  },
  radarKycNoticeSub: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 1,
  },
  radarKycNoticeBtn: {
    backgroundColor: '#0f2744',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  radarKycNoticeBtnText: {
    color: '#ffffff',
    fontSize: 10.5,
    fontWeight: '900',
  },
  profileSectionsList: {
    marginBottom: 24,
  },
  profileBottomUtilityContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 0,
    marginBottom: 20,
  },
  profileUtilityCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#eef2f6',
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#64748b',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
    minHeight: 72,
  },
  profileUtilityLogoutCard: {
    borderColor: '#fee2e2',
    backgroundColor: '#fff7f7',
  },
  profileSectionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 17,
    paddingHorizontal: 26,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  profileSectionLogout: {
    borderBottomWidth: 0,
    marginTop: 6,
  },
  profileSectionIconBox: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  profileSectionTextBox: {
    flex: 1,
    paddingRight: 8,
  },
  profileSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f2744',
    letterSpacing: -0.2,
  },
  profileSectionSub: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 16,
  },
  profileSectionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  profileSectionBadgeBlue: {
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  profileSectionBadgeBlueText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  profileSectionStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  profileSectionStatusBadgeGreen: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  profileSectionStatusBadgeOrange: {
    backgroundColor: '#fff7ed',
    borderColor: '#fed7aa',
  },
  profileSectionStatusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  profileSectionLangBadge: {
    backgroundColor: '#fff7ed',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  profileSectionLangBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ff6b00',
  },
  profileNotifCountBadge: {
    backgroundColor: '#ff6b00',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  profileNotifCountBadgeText: {
    color: '#ffffff',
    fontSize: 10.5,
    fontWeight: '800',
  },
});
