import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Pressable,
  Keyboard,
  ScrollView,
  ActivityIndicator,
  Alert,
  Platform,
  StatusBar,
  Image,
  Modal,
  BackHandler,
  Linking,
  KeyboardAvoidingView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
import { locationTracker } from '../../lib/location-tracker';
import { reverseGeocodeAddress } from '../../lib/reverse-geocoding';
import { driverApiClient } from '../../lib/api';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from '../../components/SafeLinearGradient';
import { TripFlowHeader } from '../../components/TripFlowHeader';
import { InAppCameraModal } from '../../components/InAppCameraModal';
import { useTranslation } from 'react-i18next';
import {
  setTripInProcess,
  setTripCompletionDraft,
  getTripCompletionDraft,
  loadTripCompletionDraft,
  clearTripCompletionDraft,
  getTripWaitingState,
  getTripWaitingStateAsync,
  clearTripWaitingState,
  clearTripDestinationReached,
  clearTripPickupReached,
  clearTripOdometerCompleted,
  clearTripVerificationCompleted,
  getTripStartDraft,
  clearTripStartDraft,
} from '../../lib/tripState';

const ODOMETER_SAMPLE = require('../../assets/images/inspection/odometer_sample.jpg');
const CASH_RUPEE_ICON = require('../../assets/images/cash-rupee-icon.png');
import {
  ODOMETER_SAMPLE_57612_BASE64,
  ODOMETER_SAMPLE_91308_BASE64,
} from '../../assets/images/sampleOdometerBase64';

export interface AddedExpenseItem {
  id: string;
  type: string;
  title: string;
  amount: number;
}

const EXPENSE_CATEGORIES = [
  { id: 'nh_toll', title: 'NH Toll', icon: 'trail-sign-outline', iconFamily: 'ionicons' },
  { id: 'expressway_toll', title: 'Expressway Toll', icon: 'git-merge-outline', iconFamily: 'ionicons' },
  { id: 'parking', title: 'Parking', icon: 'parking', iconFamily: 'material' },
  { id: 'airport_fee', title: 'Airport Fee', icon: 'airplane-outline', iconFamily: 'ionicons' },
  { id: 'state_permit', title: 'State Permit', icon: 'shield-checkmark-outline', iconFamily: 'ionicons' },
  { id: 'special_permit', title: 'Special Permit', icon: 'ribbon-outline', iconFamily: 'ionicons' },
];

export default function DriverTripCompleteScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const topInset = Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0);
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();

  const [booking, setBooking] = useState<any>(() =>
    bookingId ? getTripStartDraft(bookingId)?.booking || null : null
  );
  const [finalOdometer, setFinalOdometer] = useState('');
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
  const [odometerImageUri, setOdometerImageUri] = useState<string | null>(null);
  const [odometerPhotoAttached, setOdometerPhotoAttached] = useState(false);
  const [nhTollAmount, setNhTollAmount] = useState('');
  const [expresswayTollAmount, setExpresswayTollAmount] = useState('');
  const [specialPermitAmount, setSpecialPermitAmount] = useState('');
  const [statePermitAmount, setStatePermitAmount] = useState('');
  const [airportFeeAmount, setAirportFeeAmount] = useState('');
  const [parkingAmount, setParkingAmount] = useState('');
  const [addedExpenses, setAddedExpenses] = useState<AddedExpenseItem[]>([]);
  const [showChooseExpensesModal, setShowChooseExpensesModal] = useState(false);
  const [activePromptCategory, setActivePromptCategory] = useState<typeof EXPENSE_CATEGORIES[0] | null>(null);
  const [promptAmount, setPromptAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [photoLocation, setPhotoLocation] = useState<{ lat: number; lng: number; time: string } | null>(null);
  const [resolvedLocationAddress, setResolvedLocationAddress] = useState<string>('');

  useEffect(() => {
    const targetLat = photoLocation?.lat ?? currentCoords?.lat;
    const targetLng = photoLocation?.lng ?? currentCoords?.lng;
    if (targetLat != null && targetLng != null && !resolvedLocationAddress) {
      reverseGeocodeAddress(targetLat, targetLng).then((addr) => {
        if (addr && !addr.startsWith('GPS [')) {
          setResolvedLocationAddress(addr);
        }
      }).catch(() => {});
    }
  }, [photoLocation, currentCoords, resolvedLocationAddress]);
  // Payment Collection Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<'UPI_QR' | 'CASH' | 'PAY_LATER'>('UPI_QR');
  const [tripSuccess, setTripSuccess] = useState(false);
  const [successData, setSuccessData] = useState<{ distance: number; totalAmount: number; paymentMethod: string } | null>(null);
  const [paymentError, setPaymentError] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);

  const currentCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  // Subscribe to live GPS coordinates — update ref immediately, but only update state on initial fix or significant movement (> 50m) to prevent 1-second screen thrashing
  useEffect(() => {
    const initial = locationTracker.getCurrentCoordinates();
    if (initial.lat != null && initial.lng != null) {
      currentCoordsRef.current = { lat: initial.lat, lng: initial.lng };
      setCurrentCoords({ lat: initial.lat, lng: initial.lng });
    }

    const unsub = locationTracker.addListener((lat, lng) => {
      if (lat != null && lng != null) {
        currentCoordsRef.current = { lat, lng };
        setCurrentCoords((prev) => {
          if (!prev) return { lat, lng };
          if (Math.abs(prev.lat - lat) < 0.0005 && Math.abs(prev.lng - lng) < 0.0005) {
            return prev;
          }
          return { lat, lng };
        });
      }
    });
    return () => unsub();
  }, []);

  // Block going back to previous screens; if back is pressed, direct to driver home dashboard
  useEffect(() => {
    const onBackPress = () => {
      router.replace('/dashboard');
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [router]);

  // Fetch active booking details strictly once on mount — guard against infinite redirects
  const hasFetchedBookingRef = useRef(false);
  const fetchBookingDetails = useCallback(async () => {
    if (hasFetchedBookingRef.current) return;
    try {
      const res = await driverApiClient.fetch('/api/driver/status');
      if (res.success && res.activeBooking) {
        const b = res.activeBooking;
        if (b.status === 'COMPLETED' || b.status === 'TRIP_COMPLETED' || b.status === 'TRIP_ENDED') {
          router.replace('/dashboard');
          return;
        }
        hasFetchedBookingRef.current = true;
        setBooking(b);
      }
    } catch (_) {
      // Ignore background fetch error
    }
  }, [router]);

  useEffect(() => {
    fetchBookingDetails();
  }, [fetchBookingDetails]);

  // Restore any previously entered odometer or photo draft when reopening screen
  useEffect(() => {
    const id = bookingId || booking?.id;
    if (!id) return;
    const draft = getTripCompletionDraft(id);
    if (draft) {
      if (draft.finalOdometer) {
        setFinalOdometer(draft.finalOdometer);
      }
      if (draft.odometerImageUri) {
        setOdometerImageUri(draft.odometerImageUri);
        setOdometerPhotoAttached(true);
      }
      if (draft.addedExpenses && Array.isArray(draft.addedExpenses)) {
        setAddedExpenses(draft.addedExpenses);
      } else {
        const legacy: AddedExpenseItem[] = [];
        if (draft.nhTollAmount || draft.tollAmount) {
          legacy.push({ id: 'nh_toll', type: 'nh_toll', title: 'NH Toll', amount: parseFloat(draft.nhTollAmount || draft.tollAmount || '0') });
        }
        if (draft.expresswayTollAmount || draft.niceRoadTollAmount) {
          legacy.push({ id: 'expressway_toll', type: 'expressway_toll', title: 'Expressway Toll', amount: parseFloat(draft.expresswayTollAmount || draft.niceRoadTollAmount || '0') });
        }
        if (draft.parkingAmount) {
          legacy.push({ id: 'parking', type: 'parking', title: 'Parking', amount: parseFloat(draft.parkingAmount) });
        }
        if (draft.airportFeeAmount) {
          legacy.push({ id: 'airport_fee', type: 'airport_fee', title: 'Airport Fee', amount: parseFloat(draft.airportFeeAmount) });
        }
        if (draft.statePermitAmount) {
          legacy.push({ id: 'state_permit', type: 'state_permit', title: 'State Permit', amount: parseFloat(draft.statePermitAmount) });
        }
        if (draft.specialPermitAmount) {
          legacy.push({ id: 'special_permit', type: 'special_permit', title: 'Special Permit', amount: parseFloat(draft.specialPermitAmount) });
        }
        if (legacy.length > 0) {
          setAddedExpenses(legacy);
        }
      }
      if (draft.nhTollAmount) {
        setNhTollAmount(draft.nhTollAmount);
      } else if (draft.tollAmount) {
        setNhTollAmount(draft.tollAmount);
      }
      if (draft.expresswayTollAmount || draft.niceRoadTollAmount) {
        setExpresswayTollAmount(draft.expresswayTollAmount || draft.niceRoadTollAmount || '');
      }
      if (draft.specialPermitAmount) {
        setSpecialPermitAmount(draft.specialPermitAmount);
      }
      if (draft.statePermitAmount) {
        setStatePermitAmount(draft.statePermitAmount);
      }
      if (draft.airportFeeAmount) {
        setAirportFeeAmount(draft.airportFeeAmount);
      }
      if (draft.parkingAmount) {
        setParkingAmount(draft.parkingAmount);
      }
      if (draft.photoLocation) {
        setPhotoLocation(draft.photoLocation);
      }
    } else {
      loadTripCompletionDraft(id).then((stored) => {
        if (!stored) return;
        if (stored.finalOdometer) setFinalOdometer((prev) => prev || stored.finalOdometer!);
        if (stored.odometerImageUri) {
          setOdometerImageUri((prev) => prev || stored.odometerImageUri!);
          setOdometerPhotoAttached(true);
        }
        if (Array.isArray(stored.addedExpenses) && stored.addedExpenses.length > 0) {
          setAddedExpenses((prev) => (prev.length > 0 ? prev : stored.addedExpenses!));
        }
        if (stored.photoLocation) setPhotoLocation((prev) => prev || stored.photoLocation || null);
      }).catch(() => {});
    }
  }, [bookingId, booking?.id]);

  // Recover captured camera photo if Android/OxygenOS recreated the activity while camera was open
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let active = true;
    (async () => {
      try {
        const pending = await ImagePicker.getPendingResultAsync();
        const item: any = Array.isArray(pending) ? pending[0] : pending;
        if (!active || !item || item.canceled || !item.assets?.length) return;
        const localUri = item.assets[0].uri || '';
        if (!localUri) return;
        setOdometerImageUri(localUri);
        setOdometerPhotoAttached(true);
        setError('');
        const id = bookingId || booking?.id;
        if (id) {
          setTripCompletionDraft(id, { odometerImageUri: localUri });
        }
      } catch (_) {}
    })();
    return () => {
      active = false;
    };
  }, [bookingId, booking?.id]);

  const updateAddedExpenses = (newList: AddedExpenseItem[]) => {
    setAddedExpenses(newList);
    const nhToll = newList.find((e) => e.type === 'nh_toll')?.amount || 0;
    const expToll = newList.find((e) => e.type === 'expressway_toll')?.amount || 0;
    const specPermit = newList.find((e) => e.type === 'special_permit')?.amount || 0;
    const statePermit = newList.find((e) => e.type === 'state_permit')?.amount || 0;
    const airportFee = newList.find((e) => e.type === 'airport_fee')?.amount || 0;
    const parking = newList.find((e) => e.type === 'parking')?.amount || 0;

    setNhTollAmount(nhToll ? String(nhToll) : '');
    setExpresswayTollAmount(expToll ? String(expToll) : '');
    setSpecialPermitAmount(specPermit ? String(specPermit) : '');
    setStatePermitAmount(statePermit ? String(statePermit) : '');
    setAirportFeeAmount(airportFee ? String(airportFee) : '');
    setParkingAmount(parking ? String(parking) : '');

    const id = bookingId || booking?.id;
    if (id) {
      setTripCompletionDraft(id, {
        addedExpenses: newList,
        nhTollAmount: nhToll ? String(nhToll) : '',
        expresswayTollAmount: expToll ? String(expToll) : '',
        specialPermitAmount: specPermit ? String(specPermit) : '',
        statePermitAmount: statePermit ? String(statePermit) : '',
        airportFeeAmount: airportFee ? String(airportFee) : '',
        parkingAmount: parking ? String(parking) : '',
      });
    }
  };

  const handleRemoveExpense = (id: string) => {
    const updated = addedExpenses.filter((e) => e.id !== id && e.type !== id);
    updateAddedExpenses(updated);
  };

  const handleSelectCategoryToAdd = (cat: typeof EXPENSE_CATEGORIES[0]) => {
    const existing = addedExpenses.find((e) => e.type === cat.id);
    setActivePromptCategory(cat);
    setPromptAmount(existing ? String(existing.amount) : '');
  };

  const handleSavePromptExpense = () => {
    if (!activePromptCategory) return;
    const num = parseFloat(promptAmount);
    if (!num || num <= 0) {
      handleRemoveExpense(activePromptCategory.id);
      setActivePromptCategory(null);
      setPromptAmount('');
      return;
    }
    const filtered = addedExpenses.filter((e) => e.type !== activePromptCategory.id);
    const updated = [
      ...filtered,
      {
        id: activePromptCategory.id,
        type: activePromptCategory.id,
        title: activePromptCategory.title,
        amount: Math.round(num * 100) / 100,
      },
    ];
    updateAddedExpenses(updated);
    setActivePromptCategory(null);
    setPromptAmount('');
  };

  const handleSelectSampleOdometer = (reading: string, base64Uri: string) => {
    setOdometerImageUri(base64Uri);
    setOdometerPhotoAttached(true);
    setFinalOdometer(reading);
    setError('');

    const latest = locationTracker.getCurrentCoordinates();
    let locStamp: { lat: number; lng: number; time: string } | null = null;
    if (latest.lat != null && latest.lng != null) {
      locStamp = {
        lat: latest.lat,
        lng: latest.lng,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      };
      setPhotoLocation(locStamp);
    }
    const id = bookingId || booking?.id;
    if (id) {
      setTripCompletionDraft(id, {
        odometerImageUri: base64Uri,
        finalOdometer: reading,
        photoLocation: locStamp,
      });
    }
  };

  const handlePhotoAction = () => {
    handleOpenCamera();
  };

  const handlePickGallery = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(t('complete_trip.permission_required'), 'Please allow gallery permission to select an odometer photo.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.3,
        base64: false,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const localUri = asset.uri;
        setOdometerImageUri(localUri);
        setOdometerPhotoAttached(true);
        setError('');
        const latest = locationTracker.getCurrentCoordinates();
        let locStamp: { lat: number; lng: number; time: string } | null = null;
        if (latest.lat != null && latest.lng != null) {
          locStamp = {
            lat: latest.lat,
            lng: latest.lng,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          };
          setPhotoLocation(locStamp);
        }
        const id = bookingId || booking?.id;
        if (id) {
          setTripCompletionDraft(id, {
            odometerImageUri: localUri,
            photoLocation: locStamp,
          });
        }
      }
    } catch (err: any) {
      Alert.alert(t('complete_trip.camera_error'), err.message || 'Failed to open gallery.');
    }
  };

  const [showCameraModal, setShowCameraModal] = useState(false);

  const applyCapturedOdometerPhoto = (localUri: string) => {
    setOdometerImageUri(localUri);
    setOdometerPhotoAttached(true);
    setError('');
    // Lock location at the exact moment of photo capture
    const latest = locationTracker.getCurrentCoordinates();
    let locStamp: { lat: number; lng: number; time: string } | null = null;
    if (latest.lat != null && latest.lng != null) {
      locStamp = {
        lat: latest.lat,
        lng: latest.lng,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      };
      setPhotoLocation(locStamp);
    }
    const id = bookingId || booking?.id;
    if (id) {
      setTripCompletionDraft(id, {
        odometerImageUri: localUri,
        photoLocation: locStamp,
      });
    }
  };

  const handleOpenCamera = async () => {
    setShowCameraModal(true);
  };

  const handleFillDemo = () => {
    const latest = locationTracker.getCurrentCoordinates();
    const demoLat = latest.lat || 12.9512;
    const demoLng = latest.lng || 74.8723;
    const locStamp = {
      lat: demoLat,
      lng: demoLng,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };
    setPhotoLocation(locStamp);
    setOdometerImageUri('demo_odometer');
    setOdometerPhotoAttached(true);
    setFinalOdometer('42990');
    setError('');
    const id = bookingId || booking?.id;
    if (id) {
      setTripCompletionDraft(id, {
        odometerImageUri: 'demo_odometer',
        finalOdometer: '42990',
        photoLocation: locStamp,
      });
    }
    Alert.alert(
      t('complete_trip.demo_loaded_title', '⚡ Demo Odometer Loaded'),
      t('complete_trip.demo_loaded_msg', 'Final odometer photo and 42,990 KM loaded!')
    );
  };

  const isOdometerComplete = Boolean(odometerImageUri && finalOdometer.trim());

  const isBookingPayLater = useMemo(() => {
    if (!booking) return false;
    if (booking.isPayLater || booking.customerPaysLater) return true;
    if (Array.isArray(booking.tripEvents)) {
      const payLaterEvent = booking.tripEvents.find(
        (e: any) => e.type === 'CUSTOMER_PAY_LATER' || e.type === 'CUSTOMER_PAY_LATER_REVERTED'
      );
      if (payLaterEvent) {
        return payLaterEvent.type === 'CUSTOMER_PAY_LATER';
      }
    }
    return false;
  }, [booking]);

  useEffect(() => {
    if (isBookingPayLater) {
      setSelectedPaymentMethod('PAY_LATER');
    } else if (selectedPaymentMethod === 'PAY_LATER') {
      setSelectedPaymentMethod('UPI_QR');
    }
  }, [isBookingPayLater]);

  const isCurrentPayLater = isBookingPayLater;

  const draftStartOdo = useMemo(() => {
    const id = bookingId || booking?.id;
    if (!id) return 0;
    const val = parseFloat(getTripStartDraft(id)?.startingOdometer || '0');
    return isNaN(val) ? 0 : val;
  }, [bookingId, booking?.id]);

  const odometerPricing = useMemo(() => {
    const startOdo = parseFloat(booking?.startingOdometer ?? 0) || draftStartOdo || 0;
    const endOdo = parseFloat(finalOdometer?.trim() || '0');
    const hasValidEndOdo = !isNaN(endOdo) && endOdo > 0 && endOdo >= startOdo;
    const isEndOdoLower = Boolean(!isNaN(endOdo) && endOdo > 0 && startOdo > 0 && endOdo < startOdo);

    const actualDistanceKm = hasValidEndOdo ? Math.max(0, Math.round((endOdo - startOdo) * 10) / 10) : 0;
    const bookedDistanceKm = parseFloat(booking?.distanceKm || booking?.estimatedDistance || 0) || 0;
    const baseBookedFare = parseFloat(booking?.estimatedFare || booking?.totalAmount || 0) || 0;
    const advanceAmount = parseFloat(booking?.advanceAmount || 0) || 0;
    const isAdvancePaid = booking?.advancePaymentStatus === 'PAID';
    const advancePaid = isAdvancePaid ? advanceAmount : 0;

    // Extra KM rate from booking payload, vehicle, or distance unit rate
    const payloadExtraRate = (() => {
      if (Array.isArray(booking?.tripEvents)) {
        for (const evt of booking.tripEvents) {
          try {
            const p = typeof evt.payloadJson === 'string' ? JSON.parse(evt.payloadJson) : evt.payloadJson;
            if (Number(p?.extraKmRate) > 0) return Number(p.extraKmRate);
            if (Number(p?.driverRates?.driverExtraKmRate) > 0) return Number(p.driverRates.driverExtraKmRate);
          } catch (_) {}
        }
      }
      return null;
    })();

    const unitRate = bookedDistanceKm > 0 ? (baseBookedFare / bookedDistanceKm) : 14;
    const extraKmRate =
      payloadExtraRate ||
      (Number(booking?.extraKmRate) > 0 ? Number(booking.extraKmRate) : null) ||
      (Number(booking?.vehicle?.extraKmRate) > 0 ? Number(booking.vehicle.extraKmRate) : null) ||
      Math.round(unitRate) ||
      14;

    let extraKm = 0;
    let extraKmCharge = 0;
    let calculatedTripFare = baseBookedFare;

    // Local Rental extra hour calculation (matches backend /api/driver/trip/complete)
    const isLocalTrip = String(booking?.tripType || '').toUpperCase() === 'LOCAL';
    let packageHours = 0;
    let extraHours = 0;
    let extraHourRate = 0;
    let extraHourCharge = 0;

    if (isLocalTrip) {
      const explicitPkg = Number(booking?.packageHours || 0);
      const addrNotes = `${booking?.dropAddress || ''} ${booking?.notes || ''}`;
      const hrMatch = addrNotes.match(/\b(4|8|12)\s*(?:hr|hrs|hour|hours)\b/i);
      packageHours =
        explicitPkg === 4 || explicitPkg === 8 || explicitPkg === 12
          ? explicitPkg
          : hrMatch
          ? parseInt(hrMatch[1], 10)
          : bookedDistanceKm > 0 && bookedDistanceKm <= 45
          ? 4
          : bookedDistanceKm > 0 && bookedDistanceKm <= 90
          ? 8
          : 12;

      extraHourRate = Number(booking?.extraHourRate) > 0 ? Number(booking.extraHourRate) : 150;

      const startedEvt = Array.isArray(booking?.tripEvents)
        ? booking.tripEvents.find((e: any) => e?.type === 'TRIP_STARTED')
        : null;
      const startedAtStr =
        startedEvt?.createdAt || booking?.tripStartedAt || booking?.scheduledAt || null;
      if (startedAtStr) {
        const startedMs = new Date(startedAtStr).getTime();
        if (Number.isFinite(startedMs)) {
          const elapsedMins = Math.max(0, Math.round((Date.now() - startedMs) / 60000));
          const extraMins = Math.max(0, elapsedMins - packageHours * 60);
          extraHours = extraMins > 15 ? Math.ceil((extraMins - 15) / 60) : 0;
          extraHourCharge = Math.round(extraHours * extraHourRate);
        }
      }
    }

    if (isLocalTrip && extraHours > 0) {
      // Local Rental rule: when time exceeds package duration (+15 min grace),
      // bill Extra Hour Rate ONLY (do not include Extra KM Rate).
      extraKm = 0;
      extraKmCharge = 0;
      calculatedTripFare = baseBookedFare + extraHourCharge;
    } else if (hasValidEndOdo && bookedDistanceKm > 0 && actualDistanceKm > bookedDistanceKm) {
      // Minimum guaranteed base fare rule (or Local Rental within package time):
      // If actualDistanceKm > bookedDistanceKm, bill extra km charge.
      extraKm = Math.round((actualDistanceKm - bookedDistanceKm) * 10) / 10;
      extraKmCharge = Math.round(extraKm * extraKmRate);
      calculatedTripFare = baseBookedFare + extraKmCharge;
    }

    const baseBalance = Math.max(0, Math.round(calculatedTripFare - advancePaid));

    return {
      startOdo,
      endOdo,
      hasValidEndOdo,
      isEndOdoLower,
      actualDistanceKm,
      bookedDistanceKm,
      baseBookedFare,
      extraKmRate,
      extraKm,
      extraKmCharge,
      isLocalTrip,
      packageHours,
      extraHours,
      extraHourRate,
      extraHourCharge,
      calculatedTripFare,
      advancePaid,
      isAdvancePaid,
      baseBalance,
    };
  }, [booking, finalOdometer, draftStartOdo]);

  const baseBalance = odometerPricing.baseBalance;
  const isEndOdoLower = odometerPricing.isEndOdoLower;
  const parsedNhToll = parseFloat(nhTollAmount) || 0;
  const parsedExpresswayToll = parseFloat(expresswayTollAmount) || 0;
  const parsedSpecialPermit = parseFloat(specialPermitAmount) || 0;
  const parsedStatePermit = parseFloat(statePermitAmount) || 0;
  const parsedAirportFee = parseFloat(airportFeeAmount) || 0;
  const parsedParking = parseFloat(parkingAmount) || 0;

  const totalExtraCharges = useMemo(() => {
    if (addedExpenses.length > 0) {
      return addedExpenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    }
    return (
      parsedNhToll +
      parsedExpresswayToll +
      parsedSpecialPermit +
      parsedStatePermit +
      parsedAirportFee +
      parsedParking
    );
  }, [
    addedExpenses,
    parsedNhToll,
    parsedExpresswayToll,
    parsedSpecialPermit,
    parsedStatePermit,
    parsedAirportFee,
    parsedParking,
  ]);

  const actualRemainingAmount = Math.max(0, Math.round(baseBalance + totalExtraCharges));
  
  // If customer pays later, amount reflects 0 for the driver
  const totalRemainingAmount = isCurrentPayLater ? 0 : actualRemainingAmount;

  const adminUpiId = process.env.EXPO_PUBLIC_ADMIN_UPI_ID || 'kandycabs@icici';
  const adminUpiName = process.env.EXPO_PUBLIC_ADMIN_UPI_NAME || 'Kandy Cabs';
  const upiPayUrl = `upi://pay?pa=${encodeURIComponent(adminUpiId)}&pn=${encodeURIComponent(adminUpiName)}&am=${totalRemainingAmount}&cu=INR&tn=${encodeURIComponent(`Booking ${booking?.humanReadableRef || 'Trip'}`)}`;
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(upiPayUrl)}`;

  const handleOpenPaymentModal = () => {
    Keyboard.dismiss();
    fetchBookingDetails();
    if (!odometerImageUri) {
      setError(t('complete_trip.photo_mandatory_error', 'Final odometer photo is mandatory'));
      Alert.alert(
        t('complete_trip.photo_required_title', 'Photo Required'),
        t('complete_trip.photo_required_msg', 'Please capture or attach a clear photo of the final odometer reading before completing the trip.'),
        [
          { text: t('complete_trip.capture_photo_btn', 'Capture Photo'), onPress: handleOpenCamera },
          { text: 'OK' },
        ]
      );
      return;
    }
    if (!finalOdometer || !finalOdometer.trim()) {
      setError(t('complete_trip.enter_final_error', 'Please enter final odometer reading in KM'));
      Alert.alert(
        t('complete_trip.reading_required_title', 'Odometer Reading Required'),
        t('complete_trip.reading_required_msg', 'Please enter the final odometer reading in KM. Without odometer reading you cannot proceed.')
      );
      return;
    }

    const startOdo = parseFloat(booking?.startingOdometer || 0) || draftStartOdo || 0;
    const endOdo = parseFloat(finalOdometer.trim());

    if (isNaN(endOdo) || endOdo <= 0) {
      setError(t('complete_trip.enter_valid_error', 'Please enter a valid numeric odometer reading'));
      Alert.alert(
        t('complete_trip.reading_required_title', 'Odometer Reading Required'),
        'Please enter a valid numeric odometer reading in KM. Without odometer reading you cannot proceed.'
      );
      return;
    }

    if (startOdo > 0 && endOdo < startOdo) {
      setError(t('complete_trip.lower_odometer_error', 'Final odometer is less than start odometer'));
      Alert.alert(
        t('complete_trip.invalid_reading_title', 'Invalid Odometer Reading'),
        `Final odometer is less than start odometer (${startOdo} KM).`
      );
      return;
    }

    setError('');
    setPaymentError('');
    if (isBookingPayLater) {
      setSelectedPaymentMethod('PAY_LATER');
    }
    setShowPaymentModal(true);
  };

  const handleConfirmPayment = async (method: 'UPI_QR' | 'CASH' | 'PAY_LATER') => {
    const endOdo = parseFloat(finalOdometer);
    const parsedNhTollVal = parseFloat(nhTollAmount) || 0;
    const parsedExpresswayTollVal = parseFloat(expresswayTollAmount) || 0;
    const parsedSpecialPermitVal = parseFloat(specialPermitAmount) || 0;
    const parsedStatePermitVal = parseFloat(statePermitAmount) || 0;
    const parsedAirportFeeVal = parseFloat(airportFeeAmount) || 0;
    const parsedParkingVal = parseFloat(parkingAmount) || 0;
    const parsedTollVal =
      parsedNhTollVal +
      parsedExpresswayTollVal +
      parsedSpecialPermitVal +
      parsedStatePermitVal +
      parsedAirportFeeVal;

    setLoading(true);
    setPaymentError('');

    try {
      // Capture exact driver GPS location at completion moment
      const latestCoords = locationTracker.getCurrentCoordinates();
      const actualLat = latestCoords.lat ?? currentCoordsRef.current?.lat ?? currentCoords?.lat ?? photoLocation?.lat ?? booking?.dropLat;
      const actualLng = latestCoords.lng ?? currentCoordsRef.current?.lng ?? currentCoords?.lng ?? photoLocation?.lng ?? booking?.dropLng;
      let actualAddress = booking?.dropAddress || '';
      try {
        actualAddress = await Promise.race([
          reverseGeocodeAddress(actualLat, actualLng, booking?.dropAddress),
          new Promise<string>((resolve) => setTimeout(() => resolve(booking?.dropAddress || ''), 3500)),
        ]);
      } catch (_) {}

      const bId = bookingId || booking?.id;
      const waitingState = bId ? (getTripWaitingState(bId) || (await getTripWaitingStateAsync(bId))) : null;
      const totalWaitSeconds = waitingState?.totalAccumulatedSeconds || 0;
      const waitMins = Math.round(totalWaitSeconds / 60);

      let finalOdometerPayload = odometerImageUri;
      if (finalOdometerPayload && (finalOdometerPayload.startsWith('file://') || finalOdometerPayload.startsWith('content://'))) {
        try {
          const b64 = await FileSystem.readAsStringAsync(finalOdometerPayload, {
            encoding: FileSystem.EncodingType.Base64,
          });
          if (b64) finalOdometerPayload = `data:image/jpeg;base64,${b64}`;
        } catch (_) {}
      }

      const res = await driverApiClient.fetch('/api/driver/trip/complete', {
        method: 'POST',
        timeoutMs: 35000,
        body: JSON.stringify({
          bookingId: bId,
          finalOdometer: endOdo,
          finalOdometerImagePath: finalOdometerPayload,
          nhTollAmount: parsedNhTollVal,
          expresswayTollAmount: parsedExpresswayTollVal,
          specialPermitAmount: parsedSpecialPermitVal,
          statePermitAmount: parsedStatePermitVal,
          airportFeeAmount: parsedAirportFeeVal,
          tollAmount: parsedTollVal,
          parkingAmount: parsedParkingVal,
          chargingAmount: addedExpenses.find((e) => e.type === 'charging')?.amount || 0,
          foodAmount: addedExpenses.find((e) => e.type === 'food')?.amount || 0,
          generalAmount: addedExpenses.find((e) => e.type === 'general')?.amount || 0,
          addedExpenses: addedExpenses,
          paymentMethod: method,
          actualDropLat: actualLat,
          actualDropLng: actualLng,
          actualDropAddress: actualAddress,
          waitingMinutes: waitMins,
          waitingDurationSeconds: totalWaitSeconds,
          waitingSessions: waitingState?.sessions || [],
        }),
      } as any);

      if (res.success) {
        if (bId) {
          try { await setTripInProcess(bId, false); } catch (_) {}
          try { clearTripCompletionDraft(bId); } catch (_) {}
          try { clearTripWaitingState(bId); } catch (_) {}
          try { if (typeof clearTripDestinationReached === 'function') await clearTripDestinationReached(bId); } catch (_) {}
          try { if (typeof clearTripPickupReached === 'function') await clearTripPickupReached(bId); } catch (_) {}
          try { if (typeof clearTripOdometerCompleted === 'function') await clearTripOdometerCompleted(bId); } catch (_) {}
          try { if (typeof clearTripVerificationCompleted === 'function') await clearTripVerificationCompleted(bId); } catch (_) {}
          try { clearTripStartDraft(bId); } catch (_) {}
        }
        try { await locationTracker.sendFinalTrackingPoint(bookingId || booking?.id); } catch (_) {}
        try { await locationTracker.stopTracking(); } catch (_) {}

        setTripSuccess(true);
        setSuccessData({
          distance: res.actualDistanceKm ?? distanceCovered,
          totalAmount: totalRemainingAmount,
          paymentMethod: method,
        });
      } else {
        setPaymentError(res.message || t('complete_trip.failed_complete', 'Failed to complete trip. Please try again.'));
      }
    } catch (err: any) {
      setPaymentError(err.message || t('complete_trip.network_retry_error', 'Failed to complete trip. Please check your network and retry.'));
    } finally {
      setLoading(false);
    }
  };

  const startOdoNum = parseFloat(booking?.startingOdometer) || draftStartOdo || 0;
  const endOdoNum = parseFloat(finalOdometer) || 0;
  const distanceCovered = endOdoNum > startOdoNum ? (endOdoNum - startOdoNum).toFixed(1) : '0.0';

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />

      {/* 6-Step Flow Header: 1. Verify (✓) -> 2. Start (✓) -> 3. Odometer (✓) -> 4. OTP (✓) -> 5. On Trip (✓) -> 6. Drop (Active) */}
      <TripFlowHeader currentStep={6} />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: keyboardOpen ? 16 : 88 },
        ]}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <View style={styles.errorContainer}>
            <Ionicons name="alert-circle" size={18} color="#f87171" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* 1. Upload Final Odometer Photo Card (Matching Image 1 Reference Design) */}
        <View style={styles.uploadCardContainer}>
          {/* Dashed Upload Box */}
          <TouchableOpacity
            style={[
              styles.dashedPhotoUploadBox,
              odometerImageUri ? styles.dashedPhotoUploadBoxAttached : null,
            ]}
            onPress={handlePhotoAction}
            activeOpacity={0.88}
          >
            {odometerImageUri ? (
              <View style={styles.photoAttachedPreviewWrap}>
                <Image
                  source={
                    odometerImageUri.startsWith('demo_')
                      ? ODOMETER_SAMPLE
                      : { uri: odometerImageUri }
                  }
                  style={styles.attachedOdoImage}
                  resizeMode="cover"
                />
                <View style={styles.attachedRibbon}>
                  <Ionicons name="checkmark-circle" size={13} color="#ffffff" />
                  <Text style={styles.attachedRibbonText}>✓ PHOTO ATTACHED</Text>
                </View>
                <View style={styles.retakeBtn}>
                  <Ionicons name="camera-reverse" size={12} color="#ffffff" />
                  <Text style={styles.retakeBtnText}>Tap to Retake</Text>
                </View>
                {(photoLocation || currentCoords) && (
                  <View style={styles.gpsStamp}>
                    <Text style={styles.gpsStampText}>
                      📍 {resolvedLocationAddress ? `${resolvedLocationAddress} • ` : ''}
                      {photoLocation
                        ? `${photoLocation.lat.toFixed(4)}° N, ${photoLocation.lng.toFixed(4)}° E • ${photoLocation.time}`
                        : `${currentCoords?.lat ? currentCoords.lat.toFixed(4) : '0.0000'}° N, ${currentCoords?.lng ? currentCoords.lng.toFixed(4) : '0.0000'}° E`}
                    </Text>
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.dashedPhotoInner}>
                <View style={styles.cameraIconCircle}>
                  <Ionicons name="camera" size={26} color="#0284c7" />
                </View>
                <Text style={styles.uploadPhotoHeading}>Upload Final Odometer Photo</Text>
                <Text style={styles.uploadPhotoSubtext}>Tap to capture photo</Text>
                <TouchableOpacity
                  onPress={handleFillDemo}
                  activeOpacity={0.82}
                  style={{
                    marginTop: 10,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    backgroundColor: '#eff6ff',
                    borderWidth: 1,
                    borderColor: '#bfdbfe',
                    borderRadius: 16,
                    paddingHorizontal: 14,
                    paddingVertical: 6,
                  }}
                >
                  <Ionicons name="flash" size={14} color="#2563eb" />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#2563eb' }}>
                    Demo
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </TouchableOpacity>

          {/* Dashboard Reference Sample Image */}
          <View style={styles.sampleDashboardImageContainer}>
            <Image
              source={ODOMETER_SAMPLE}
              style={styles.sampleDashboardImage}
              resizeMode="cover"
            />
          </View>
        </View>

        {/* 2. Final KM Reading Card */}
        <View style={[styles.finalKmCard, isEndOdoLower ? styles.finalKmCardError : null]}>
          <View style={styles.finalKmIconBox}>
            <Ionicons
              name="speedometer-outline"
              size={24}
              color={isEndOdoLower ? '#ef4444' : '#4f46e5'}
            />
          </View>
          <View style={styles.finalKmContentCol}>
            <Text style={[styles.finalKmLabel, isEndOdoLower ? { color: '#ef4444' } : null]}>
              {t('complete_trip.final_km_reading', 'Final KM Reading')}
            </Text>
            <TextInput
              style={[styles.finalKmInput, isEndOdoLower ? { color: '#dc2626' } : null]}
              value={finalOdometer}
              onChangeText={(val) => {
                setFinalOdometer(val);
                setError('');
                const id = bookingId || booking?.id;
                if (id) setTripCompletionDraft(id, { finalOdometer: val });
              }}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor="#cbd5e1"
              maxLength={10}
            />
          </View>
          <View style={[styles.finalKmUnitBadge, isEndOdoLower ? { backgroundColor: '#fee2e2' } : null]}>
            <Text style={[styles.finalKmUnitBadgeText, isEndOdoLower ? { color: '#dc2626' } : null]}>KM</Text>
          </View>
        </View>

        {/* Inline Warning: Final Odometer is less than Start Odometer */}
        {isEndOdoLower ? (
          <View style={styles.odoLowerWarningBox}>
            <Ionicons name="alert-circle" size={18} color="#dc2626" />
            <Text style={styles.odoLowerWarningText}>
              Final odometer is less than start odometer
            </Text>
          </View>
        ) : null}

        {/* Optional Live Odometer Distance Reconciliation (If Valid ODO) */}
        {odometerPricing.hasValidEndOdo ? (
          <View style={styles.odoReconcileCard}>
            <View style={styles.odoReconcileHeader}>
              <View style={styles.odoReconcileIconBadge}>
                <Ionicons name="speedometer" size={16} color="#0f172a" />
              </View>
              <Text style={styles.odoReconcileTitle}>Odometer Trip Distance & Fare</Text>
            </View>
            <View style={styles.odoStatsRow}>
              <View style={styles.odoStatCol}>
                <Text style={styles.odoStatLabel}>START ODO</Text>
                <Text style={styles.odoStatVal}>{odometerPricing.startOdo} KM</Text>
              </View>
              <Ionicons name="arrow-forward" size={14} color="#94a3b8" style={{ marginTop: 10 }} />
              <View style={styles.odoStatCol}>
                <Text style={styles.odoStatLabel}>FINAL ODO</Text>
                <Text style={styles.odoStatVal}>{odometerPricing.endOdo} KM</Text>
              </View>
              <View style={styles.odoStatColHighlight}>
                <Text style={styles.odoStatLabelHighlight}>ACTUAL DRIVEN</Text>
                <Text style={styles.odoStatValHighlight}>{odometerPricing.actualDistanceKm} KM</Text>
              </View>
            </View>

            {/* Extra KM Price Breakdown if Actual Driven exceeds Booked Distance */}
            {odometerPricing.extraKm > 0 ? (
              <View style={styles.extraKmPriceBox}>
                <View style={styles.extraKmPriceLeft}>
                  <View style={styles.extraKmTagRow}>
                    <Ionicons name="alert-circle" size={15} color="#ea580c" />
                    <Text style={styles.extraKmTagTitle}>
                      +{odometerPricing.extraKm} Extra KM
                    </Text>
                  </View>
                  <Text style={styles.extraKmSubdetail}>
                    Booked: {odometerPricing.bookedDistanceKm} KM • Rate: ₹{odometerPricing.extraKmRate}/KM
                  </Text>
                </View>
                <View style={styles.extraKmPriceRight}>
                  <Text style={styles.extraKmPriceHeading}>Extra KM Price</Text>
                  <Text style={styles.extraKmPriceAmount}>
                    +₹{odometerPricing.extraKmCharge.toLocaleString('en-IN')}
                  </Text>
                </View>
              </View>
            ) : odometerPricing.bookedDistanceKm > 0 && !(odometerPricing.isLocalTrip && odometerPricing.extraHours > 0) ? (
              <View style={styles.withinKmBox}>
                <Ionicons name="checkmark-circle" size={15} color="#16a34a" />
                <Text style={styles.withinKmText}>
                  Within booked distance ({odometerPricing.bookedDistanceKm} KM) • No extra charge
                </Text>
              </View>
            ) : null}

            {/* Local Rental Extra Hours Breakdown */}
            {odometerPricing.isLocalTrip && odometerPricing.extraHours > 0 ? (
              <View style={[styles.extraKmPriceBox, { marginTop: 8, backgroundColor: '#eef2ff', borderColor: '#c7d2fe' }]}>
                <View style={styles.extraKmPriceLeft}>
                  <View style={styles.extraKmTagRow}>
                    <Ionicons name="time" size={15} color="#4338ca" />
                    <Text style={[styles.extraKmTagTitle, { color: '#3730a3' }]}>
                      +{odometerPricing.extraHours} Extra Hr{odometerPricing.extraHours > 1 ? 's' : ''}
                    </Text>
                  </View>
                  <Text style={styles.extraKmSubdetail}>
                    Package: {odometerPricing.packageHours} Hrs • Rate: ₹{odometerPricing.extraHourRate}/Hr (Extra KM not added)
                  </Text>
                </View>
                <View style={styles.extraKmPriceRight}>
                  <Text style={[styles.extraKmPriceHeading, { color: '#4338ca' }]}>Extra Hour Price</Text>
                  <Text style={[styles.extraKmPriceAmount, { color: '#312e81' }]}>
                    +₹{odometerPricing.extraHourCharge.toLocaleString('en-IN')}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* 3. Additional Charges Card */}
        <View style={styles.additionalChargesCard}>
          {/* Header Row */}
          <View style={styles.additionalChargesHeaderRow}>
            <View style={styles.receiptIconCircle}>
              <Ionicons name="receipt-outline" size={20} color="#0f172a" />
            </View>
            <View style={styles.additionalChargesHeaderTextCol}>
              <Text style={styles.additionalChargesTitle}>
                {t('complete_trip.additional_charges', 'Additional Charges')}
              </Text>
              <Text style={styles.additionalChargesSubtitle}>
                {t('complete_trip.add_applicable_expenses', 'Add applicable trip expenses')}
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.optionalBadge,
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 16,
                  paddingVertical: 8,
                  borderRadius: 6,
                  borderWidth: 1.5,
                  borderColor: '#93c5fd',
                },
              ]}
              onPress={() => setShowChooseExpensesModal(true)}
              activeOpacity={0.82}
            >
              <Ionicons name="add" size={17} color="#2563eb" />
              <Text style={[styles.optionalBadgeText, { fontSize: 14, fontWeight: '800' }]}>
                {t('complete_trip.add_btn', 'Add')}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Added Expenses List (Only shown when expenses are added) */}
          {addedExpenses.length > 0 && (
              <View style={styles.addedExpensesList}>
                {addedExpenses.map((item, idx) => (
                  <View key={item.id || String(idx)} style={styles.addedExpenseItemRow}>
                    <Text style={styles.addedExpenseItemName}>{item.title}</Text>
                    <View style={styles.addedExpenseItemRight}>
                      <Text style={styles.addedExpenseItemAmount}>₹{Number(item.amount).toFixed(2)}</Text>
                      <TouchableOpacity
                        onPress={() => handleRemoveExpense(item.id)}
                        style={styles.deleteExpenseBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="trash-outline" size={17} color="#94a3b8" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
          )}

          {/* Total Additional Charges Dark Capsule Banner */}
          <View style={styles.darkTotalChargesBanner}>
            <Text style={styles.darkTotalChargesLabel}>
              {t('complete_trip.total_additional_charges', 'Total Additional Charges')}
            </Text>
            <Text style={styles.darkTotalChargesValue}>₹{totalExtraCharges.toFixed(2)}</Text>
          </View>
        </View>
      </ScrollView>

      {/* Pinned Bottom Complete CTA Bar (fixed at bottom; hidden cleanly while keypad is open) */}
      <View
        pointerEvents={keyboardOpen ? 'none' : 'auto'}
        style={[
          styles.bottomBar,
          {
            opacity: keyboardOpen ? 0 : 1,
            transform: [{ translateY: keyboardOpen ? 120 : 0 }],
          },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.yellowPrimaryButton,
            odometerImageUri && finalOdometer ? styles.yellowPrimaryButtonReady : null,
            loading && styles.completeButtonDisabled,
          ]}
          onPress={odometerImageUri && finalOdometer ? handleOpenPaymentModal : (!odometerImageUri ? handleOpenCamera : handleOpenPaymentModal)}
          disabled={loading}
          activeOpacity={0.88}
        >
          {odometerImageUri && finalOdometer ? (
            <LinearGradient
              colors={['#009669', '#008760', '#007c5a']}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={styles.readyGradient}
            >
              {loading ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <View style={styles.centerBtnRow}>
                  <Text style={[styles.yellowPrimaryButtonText, styles.yellowPrimaryButtonTextReady]} numberOfLines={1}>
                    {t('complete_trip.end_trip', 'End Trip')}
                  </Text>
                  <Ionicons name="arrow-forward" size={19} color="#ffffff" style={{ marginLeft: 8 }} />
                </View>
              )}
            </LinearGradient>
          ) : loading ? (
            <ActivityIndicator color="#0f172a" size="small" />
          ) : !odometerImageUri ? (
            <View style={styles.centerBtnRow}>
              <Text style={styles.yellowPrimaryButtonText} numberOfLines={1}>
                {t('complete_trip.open_camera_odometer', 'Capture Odometer Photo')}
              </Text>
              <Ionicons name="camera" size={19} color="#0f172a" style={{ marginLeft: 8 }} />
            </View>
          ) : (
            <View style={styles.centerBtnRow}>
              <Text style={styles.yellowPrimaryButtonText} numberOfLines={1}>
                {t('complete_trip.enter_final_reading', 'Enter Final Reading')}
              </Text>
              <Ionicons name="arrow-forward" size={19} color="#0f172a" style={{ marginLeft: 8 }} />
            </View>
          )}
        </TouchableOpacity>
      </View>


      {/* Choose Expenses Bottom Sheet Modal (Image 1 Right Panel) */}
      <Modal
        visible={showChooseExpensesModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setShowChooseExpensesModal(false);
          setActivePromptCategory(null);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetModalBackdrop}
        >
          <TouchableOpacity
            style={styles.sheetBackdropDismiss}
            activeOpacity={1}
            onPress={() => {
              setShowChooseExpensesModal(false);
              setActivePromptCategory(null);
            }}
          />
          <View style={styles.chooseExpensesSheet}>
            {/* Grab Handle */}
            <View style={styles.sheetGrabHandle} />

            {/* Sheet Header */}
            <View style={styles.sheetHeaderRow}>
              <View style={styles.sheetHeaderLeft}>
                <Ionicons name="receipt-outline" size={20} color="#0f172a" style={{ marginRight: 8 }} />
                <Text style={styles.sheetHeaderTitle}>
                  {t('complete_trip.choose_expenses', 'Choose Expenses')}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setShowChooseExpensesModal(false);
                  setActivePromptCategory(null);
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color="#0f172a" />
              </TouchableOpacity>
            </View>

            {/* Categories Scrollable List */}
            <ScrollView style={styles.categoriesList} showsVerticalScrollIndicator={false}>
              {EXPENSE_CATEGORIES.map((cat) => {
                const addedItem = addedExpenses.find((e) => e.type === cat.id);
                const isSelected = Boolean(addedItem);
                const isPromptingThis = activePromptCategory?.id === cat.id;

                return (
                  <View key={cat.id} style={styles.categoryCard}>
                    <View style={styles.categoryRow}>
                      <View style={styles.categoryIconSquare}>
                        {cat.iconFamily === 'material' ? (
                          <MaterialCommunityIcons name={cat.icon as any} size={20} color="#0284c7" />
                        ) : (
                          <Ionicons name={cat.icon as any} size={20} color="#0284c7" />
                        )}
                      </View>
                      <View style={styles.categoryTextCol}>
                        <Text style={styles.categoryTitle}>
                          {t(`complete_trip.expense_${cat.id}`, cat.title)}
                        </Text>
                        {isSelected && (
                          <Text style={styles.categoryAddedSub}>
                            {t('complete_trip.added_prefix', 'Added')}: ₹{Number(addedItem?.amount).toFixed(2)}
                          </Text>
                        )}
                      </View>

                      {isSelected ? (
                        <TouchableOpacity
                          style={styles.categoryEditPill}
                          onPress={() => handleSelectCategoryToAdd(cat)}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="pencil" size={12} color="#16a34a" style={{ marginRight: 3 }} />
                          <Text style={styles.categoryEditPillText}>
                            {t('complete_trip.edit_btn', 'Edit')}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={styles.categoryAddBtn}
                          onPress={() => handleSelectCategoryToAdd(cat)}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="add" size={15} color="#ffffff" style={{ marginRight: 2 }} />
                          <Text style={styles.categoryAddBtnText}>
                            {t('complete_trip.add_btn', 'Add')}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {/* Inline Amount Entry Box when tapped */}
                    {isPromptingThis && (
                      <View style={styles.inlinePromptBox}>
                        <View style={styles.promptInputRow}>
                          <Text style={styles.promptRupeePrefix}>₹</Text>
                          <TextInput
                            style={styles.promptAmountInput}
                            value={promptAmount}
                            onChangeText={setPromptAmount}
                            placeholder="0.00"
                            placeholderTextColor="#94a3b8"
                            keyboardType="decimal-pad"
                            autoFocus
                          />
                        </View>
                        <View style={styles.promptActionButtonsRow}>
                          <TouchableOpacity
                            style={styles.promptCancelBtn}
                            onPress={() => {
                              setActivePromptCategory(null);
                              setPromptAmount('');
                            }}
                          >
                            <Text style={styles.promptCancelBtnText}>
                              {t('complete_trip.cancel_btn', 'Cancel')}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.promptSaveBtn}
                            onPress={handleSavePromptExpense}
                          >
                            <Text style={styles.promptSaveBtnText}>
                              {t('complete_trip.save_btn', 'Save')}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Remaining Payment Options Modal */}
      <Modal
        visible={showPaymentModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setShowPaymentModal(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          {/* Backdrop tap dismiss */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setShowPaymentModal(false)}
          />
          <View style={styles.modalContainer}>
            {tripSuccess ? (
              /* Success Receipt State */
              <View style={styles.successContentBox}>
                <View style={styles.successIconCircle}>
                  <Ionicons name="checkmark-circle" size={72} color="#16a34a" />
                </View>

                <Text style={styles.successMainTitle}>{t('complete_trip.trip_completed', 'Trip Completed!')}</Text>
                <Text style={styles.successSubtitle}>
                  {t('complete_trip.booking_prefix', 'Booking #')}{booking?.humanReadableRef || 'TRIP'}
                </Text>

                <View style={styles.receiptCard}>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>{t('complete_trip.total_distance', 'Total Distance')}</Text>
                    <Text style={styles.receiptValue}>{successData?.distance} KM</Text>
                  </View>
                  <View style={styles.receiptDivider} />
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>{t('complete_trip.remaining_payment', 'Remaining Payment')}</Text>
                    <Text style={[styles.receiptValue, { color: '#16a34a', fontWeight: '800' }]}>
                      ₹{successData?.totalAmount}
                    </Text>
                  </View>
                  <View style={styles.receiptDivider} />
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>{t('complete_trip.payment_method', 'Payment Method')}</Text>
                    <View style={styles.methodBadge}>
                      {successData?.paymentMethod === 'UPI_QR' ? (
                        <Ionicons
                          name="qr-code-outline"
                          size={14}
                          color="#0f172a"
                        />
                      ) : successData?.paymentMethod === 'PAY_LATER' ? (
                        <Ionicons
                          name="time-outline"
                          size={14}
                          color="#008860"
                        />
                      ) : (
                        <Image
                          source={CASH_RUPEE_ICON}
                          style={styles.receiptCashIcon}
                          resizeMode="contain"
                        />
                      )}
                      <Text style={styles.methodBadgeText}>
                        {successData?.paymentMethod === 'UPI_QR'
                          ? t('complete_trip.admin_upi_qr', 'Admin UPI QR')
                          : successData?.paymentMethod === 'PAY_LATER'
                          ? 'Customer Pays Later (Admin)'
                          : t('complete_trip.cash_collected', 'Cash Collected')}
                      </Text>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.dashboardReturnBtn}
                  onPress={() => router.replace('/dashboard')}
                  activeOpacity={0.88}
                >
                  <Text style={styles.dashboardReturnBtnText}>{t('complete_trip.back_to_dashboard', 'Back to Dashboard')}</Text>
                  <Ionicons name="arrow-forward" size={18} color="#ffffff" />
                </TouchableOpacity>
              </View>
            ) : (
              /* Payment Options Selection & Confirmation State */
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="always"
                contentContainerStyle={styles.modalScrollContent}
              >
                {/* Modal Header */}
                <View style={styles.modalHeaderRow}>
                  <View style={styles.modalHeaderTitleRow}>
                    <Text style={styles.modalTitle}>{t('complete_trip.remaining_payment', 'Remaining Payment')}</Text>
                    <View style={styles.bookingRefPill}>
                      <Text style={styles.bookingRefPillText}>#{booking?.humanReadableRef || 'TRIP'}</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.modalCloseBtn}
                    onPress={() => setShowPaymentModal(false)}
                    hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="close" size={22} color="#475569" />
                  </TouchableOpacity>
                </View>

                {paymentError ? (
                  <View style={styles.modalErrorBox}>
                    <Ionicons name="alert-circle" size={16} color="#ef4444" />
                    <Text style={styles.modalErrorText}>{paymentError}</Text>
                  </View>
                ) : null}

                {isBookingPayLater ? (
                  /* ADMIN APPROVED PAY LATER: DRIVER COLLECTS ₹0 */
                  <View style={styles.cashContentCard}>
                    <View style={[styles.cashIconCircle, { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' }]}>
                      <Ionicons name="time" size={32} color="#008860" />
                    </View>

                    <Text style={styles.cashHeaderTitle}>Customer Pays Later</Text>
                    <Text style={[styles.cashAmountDisplay, { color: '#008860' }]}>₹0</Text>
                    <Text style={{ fontSize: 13, color: '#16a34a', fontWeight: '700', textAlign: 'center', marginTop: -4, marginBottom: 14 }}>
                      Driver Collection: ₹0 (Approved by Admin)
                    </Text>

                    <View style={styles.cashInstructionsBox}>
                      <View style={styles.bulletRow}>
                        <Ionicons name="information-circle-outline" size={18} color="#008860" style={{ marginTop: 2 }} />
                        <Text style={styles.bulletText}>
                          Admin has authorized the customer to pay the balance fare (₹{actualRemainingAmount}) directly to Kandy Cabs Admin / Office later.
                        </Text>
                      </View>
                      <View style={styles.bulletRow}>
                        <Ionicons name="shield-checkmark-outline" size={18} color="#16a34a" style={{ marginTop: 2 }} />
                        <Text style={styles.bulletText}>
                          You do not need to collect any payment from the customer. Your driver payout and allowance are fully safe and guaranteed.
                        </Text>
                      </View>
                    </View>

                    {/* Pay Later Confirmation Button */}
                    <TouchableOpacity
                      style={[styles.confirmCashBtn, { backgroundColor: '#008860' }, loading && styles.completeButtonDisabled]}
                      onPress={() => handleConfirmPayment('PAY_LATER')}
                      disabled={loading}
                      activeOpacity={0.88}
                    >
                      {loading ? (
                        <ActivityIndicator color="#ffffff" size="small" />
                      ) : (
                        <>
                          <Ionicons name="checkmark-done-circle-outline" size={20} color="#ffffff" />
                          <Text
                            style={styles.confirmPaymentBtnText}
                            numberOfLines={1}
                          >
                            Complete Ride (₹0 to Collect)
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    {/* Payment Option Selector Tabs */}
                    <Text style={styles.sectionHeaderTitle}>{t('complete_trip.select_payment_method', 'SELECT PAYMENT METHOD')}</Text>
                    <View style={styles.paymentTabsRow}>
                      <TouchableOpacity
                        style={[
                          styles.paymentTabBtn,
                          selectedPaymentMethod === 'UPI_QR' ? styles.paymentTabBtnActive : null,
                        ]}
                        onPress={() => setSelectedPaymentMethod('UPI_QR')}
                        activeOpacity={0.85}
                      >
                        <Ionicons
                          name="qr-code-outline"
                          size={20}
                          color={selectedPaymentMethod === 'UPI_QR' ? '#008860' : '#64748b'}
                        />
                        <Text
                          style={[
                            styles.paymentTabText,
                            selectedPaymentMethod === 'UPI_QR' ? styles.paymentTabTextActive : null,
                          ]}
                        >
                          {t('complete_trip.admin_upi_qr', 'Admin UPI QR')}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.paymentTabBtn,
                          selectedPaymentMethod === 'CASH' ? styles.paymentTabBtnActive : null,
                        ]}
                        onPress={() => setSelectedPaymentMethod('CASH')}
                        activeOpacity={0.85}
                      >
                        <Image
                          source={CASH_RUPEE_ICON}
                          style={[
                            styles.cashTabIcon,
                            { tintColor: selectedPaymentMethod === 'CASH' ? '#008860' : '#64748b' },
                          ]}
                          resizeMode="contain"
                        />
                        <Text
                          style={[
                            styles.paymentTabText,
                            selectedPaymentMethod === 'CASH' ? styles.paymentTabTextActive : null,
                          ]}
                        >
                          {t('complete_trip.cash_collected', 'Cash')}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* TAB 1: ADMIN UPI QR CODE */}
                    {selectedPaymentMethod === 'UPI_QR' ? (
                      <View style={styles.qrContentCard}>
                        <Text style={styles.qrHeaderTitle}>{t('complete_trip.scan_and_pay_admin', 'Scan & Pay to Admin')}</Text>

                        {/* QR Code Container */}
                        <View style={styles.qrCodeWrapper}>
                          <Image
                            source={{ uri: qrCodeUrl }}
                            style={styles.qrCodeImage}
                            resizeMode="contain"
                          />
                          <View style={styles.qrAmountTag}>
                            <Text style={styles.qrAmountTagText}>
                              {t('complete_trip.amount_val', { amount: totalRemainingAmount, defaultValue: `Amount: ₹${totalRemainingAmount}` })}
                            </Text>
                          </View>
                        </View>

                        {/* Accepted UPI Apps Row */}
                        <View style={styles.upiBadgesRow}>
                          <View style={styles.upiBadgePill}><Text style={styles.upiBadgeText}>GPay</Text></View>
                          <View style={styles.upiBadgePill}><Text style={styles.upiBadgeText}>PhonePe</Text></View>
                          <View style={styles.upiBadgePill}><Text style={styles.upiBadgeText}>Paytm</Text></View>
                          <View style={styles.upiBadgePill}><Text style={styles.upiBadgeText}>BHIM</Text></View>
                          <View style={styles.upiBadgePill}><Text style={styles.upiBadgeText}>{t('complete_trip.any_upi', 'Any UPI')}</Text></View>
                        </View>

                        {/* Admin UPI ID Box */}
                        <View style={styles.upiIdCard}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.upiIdLabel}>{t('complete_trip.admin_upi_id_label', 'ADMIN UPI ID')}</Text>
                            <Text style={styles.upiIdText} selectable>{adminUpiId}</Text>
                          </View>
                          <TouchableOpacity
                            style={styles.copyBtn}
                            onPress={() => {
                              setCopiedUpi(true);
                              setTimeout(() => setCopiedUpi(false), 2500);
                            }}
                          >
                            <Ionicons
                              name={copiedUpi ? 'checkmark-circle' : 'copy-outline'}
                              size={16}
                              color={copiedUpi ? '#16a34a' : '#2563eb'}
                            />
                            <Text style={[styles.copyBtnText, copiedUpi && { color: '#16a34a' }]}>
                              {copiedUpi ? t('complete_trip.verified', 'Verified') : t('complete_trip.verify_id', 'Verify ID')}
                            </Text>
                          </TouchableOpacity>
                        </View>

                        {/* QR Payment Confirmation Button */}
                        <TouchableOpacity
                          style={[styles.confirmPaymentBtn, loading && styles.completeButtonDisabled]}
                          onPress={() => handleConfirmPayment('UPI_QR')}
                          disabled={loading}
                          activeOpacity={0.88}
                        >
                          {loading ? (
                            <ActivityIndicator color="#ffffff" size="small" />
                          ) : (
                            <>
                              <Ionicons name="checkmark-circle-outline" size={20} color="#ffffff" />
                              <Text
                                style={styles.confirmPaymentBtnText}
                                numberOfLines={1}
                              >
                                {t('complete_trip.confirm_qr_payment', 'Confirm Payment')}
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    ) : (
                      /* TAB 2: CASH COLLECTED BY DRIVER */
                      <View style={styles.cashContentCard}>
                        <View style={styles.cashIconCircle}>
                          <Image
                            source={CASH_RUPEE_ICON}
                            style={styles.cashCardLargeIcon}
                            resizeMode="contain"
                          />
                        </View>

                        <Text style={styles.cashHeaderTitle}>{t('complete_trip.cash_collection_by_driver', 'Cash Collection by Driver')}</Text>
                        <Text style={styles.cashAmountDisplay}>₹{totalRemainingAmount}</Text>

                        <View style={styles.cashInstructionsBox}>
                          <View style={styles.bulletRow}>
                            <Ionicons name="checkbox-outline" size={18} color="#16a34a" style={{ marginTop: 2 }} />
                            <Text style={styles.bulletText}>
                              {t('complete_trip.collect_cash_prefix', 'Collect ')}
                              <Text style={{ fontWeight: '800', color: '#0f172a' }}>₹{totalRemainingAmount}</Text>
                              {t('complete_trip.collect_cash_suffix', ' in physical cash directly from the passenger.')}
                            </Text>
                          </View>
                          <View style={styles.bulletRow}>
                            <Ionicons name="shield-checkmark-outline" size={18} color="#2563eb" style={{ marginTop: 2 }} />
                            <Text style={styles.bulletText}>
                              {t('complete_trip.cash_settlement_note', 'This cash will be recorded against your driver account and settled in your weekly payout statement.')}
                            </Text>
                          </View>
                        </View>

                        {/* Cash Collection Confirmation Button */}
                        <TouchableOpacity
                          style={[styles.confirmCashBtn, loading && styles.completeButtonDisabled]}
                          onPress={() => handleConfirmPayment('CASH')}
                          disabled={loading}
                          activeOpacity={0.88}
                        >
                          {loading ? (
                            <ActivityIndicator color="#ffffff" size="small" />
                          ) : (
                            <>
                              <Ionicons name="hand-right-outline" size={20} color="#ffffff" />
                              <Text
                                style={styles.confirmPaymentBtnText}
                                numberOfLines={1}
                              >
                                {t('complete_trip.confirm_cash_collected', 'Confirm Cash')}
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    )}
                  </>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <InAppCameraModal
        visible={showCameraModal}
        title={t('complete_trip.final_odometer_title', 'Final Odometer Photo')}
        subtitle="Align ending odometer digits clearly inside the frame"
        initialFacing="back"
        onCapture={(uri) => {
          applyCapturedOdometerPhoto(uri);
          setShowCameraModal(false);
        }}
        onClose={() => setShowCameraModal(false)}
      />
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
    height: 32,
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
  headerSubtitleText: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 1,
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
    paddingBottom: 96,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 8,
    gap: 6,
  },
  errorText: {
    color: '#b91c1c',
    fontSize: 11.5,
    fontWeight: '600',
    flex: 1,
  },
  odoCard: {
    marginBottom: 10,
    paddingTop: 0,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  odoCardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  odoHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  odoHeaderIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#0284c7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  odoHeaderTextCol: {
    flex: 1,
  },
  odoHeaderTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  odoHeaderSubtitle: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 1,
  },
  odoDemoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 4,
  },
  odoDemoBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#ea580c',
  },
  viewfinderWrapper: {
    marginTop: 4,
  },
  photoBox: {
    height: 190,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoBoxBlank: {
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    borderStyle: 'dashed',
    padding: 16,
  },
  blankUploadContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  blankCameraCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: '#bfdbfe',
  },
  blankUploadTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 3,
  },
  blankUploadSubtitle: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 4,
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  attachedRibbon: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(22, 163, 74, 0.9)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  attachedRibbonText: {
    color: '#ffffff',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  gpsStamp: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  gpsStampText: {
    color: '#cbd5e1',
    fontSize: 9.5,
    fontWeight: '600',
  },
  referenceSection: {
    marginTop: 8,
    marginBottom: 0,
  },
  referenceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  referenceHeaderTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#334155',
  },
  referenceImageBox: {
    height: 130,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    position: 'relative',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  referenceImage: {
    width: '100%',
    height: '100%',
  },
  referenceOverlayBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  referenceOverlayBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  odoInputWrapper: {
    marginTop: 8,
  },
  odoInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 42,
  },
  odoInputIcon: {
    marginRight: 8,
  },
  odoTextInput: {
    flex: 1,
    fontSize: 14,
    color: '#0f172a',
    fontWeight: '700',
  },
  odoClearBtn: {
    padding: 4,
  },
  manualEntryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    paddingHorizontal: 4,
  },
  manualEntryText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  speedometerIconCircle: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletIconCircle: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeaderTextCol: {
    flex: 1,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepCircleBlue: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#1d63ed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCirclePurple: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#6366f1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '900',
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  redAsterisk: {
    color: '#ef4444',
    fontWeight: '900',
  },
  sectionSubtitle: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 15,
  },
  ocrScanningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginBottom: 10,
  },
  ocrScanningText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0369a1',
  },
  ocrSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginBottom: 10,
  },
  ocrSuccessText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#15803d',
  },
  ocrFailedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginBottom: 10,
  },
  ocrFailedText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#b45309',
  },
  odometerInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f0f7ff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#bae6fd',
    paddingHorizontal: 14,
    height: 50,
    marginTop: 10,
  },
  odometerTextInput: {
    flex: 1,
    color: '#0f172a',
    fontSize: 16,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  odometerDividerV: {
    width: 1,
    height: 24,
    backgroundColor: '#bfdbfe',
    marginHorizontal: 10,
  },
  odometerKmBadge: {
    backgroundColor: '#dbeafe',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  odometerKmText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1d63ed',
  },
  odometerSampleContainer: {
    width: '100%',
    gap: 8,
    marginTop: 4,
  },
  sampleGuideHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#f0f9ff',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  sampleGuideHeaderText: {
    fontSize: 10.5,
    color: '#0369a1',
    fontWeight: '700',
    flex: 1,
  },
  odometerSampleImageBox: {
    width: '100%',
    height: 135,
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#0f172a',
    borderWidth: 1.5,
    borderColor: '#3b82f6',
  },
  odometerSampleImage: {
    width: '100%',
    height: '100%',
    opacity: 0.85,
  },
  sampleBadgeOverlay: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  sampleBadgeText: {
    color: '#ffffff',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  centerCameraCircleOverlay: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: [{ translateX: -24 }, { translateY: -24 }],
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(37, 99, 235, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
    elevation: 4,
  },
  cameraPrimaryBtn: {
    backgroundColor: '#2563eb',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    gap: 6,
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  cameraPrimaryBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '900',
    letterSpacing: 0.2,
  },
  preCaptureGpsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: '#f0fdf9',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  gpsLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  gpsLiveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10b981',
  },
  preCaptureGpsText: {
    fontSize: 12.5,
    color: '#475569',
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  extraChargesRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  chargeBox: {
    flex: 1,
  },
  tollChargeBox: {
    flex: 1,
  },
  parkingChargeBox: {
    flex: 1,
  },
  totalExtraDisplayBox: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    height: 40,
    justifyContent: 'center',
  },
  totalExtraAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  totalExtraSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0f172a',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 12,
  },
  totalExtraSummaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  totalExtraIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalExtraSummaryLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  totalExtraSummaryAmount: {
    fontSize: 18,
    fontWeight: '900',
    color: '#ffffff',
  },
  // Redesigned Upload Card Styles
  uploadCardContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 14,
    marginTop: 10,
  },
  dashedPhotoUploadBox: {
    borderWidth: 1.5,
    borderColor: '#bfdbfe',
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
  },
  dashedPhotoUploadBoxAttached: {
    borderStyle: 'solid',
    borderColor: '#86efac',
    paddingVertical: 0,
    overflow: 'hidden',
  },
  dashedPhotoInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#e0f2fe',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  uploadPhotoHeading: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 3,
  },
  uploadPhotoSubtext: {
    fontSize: 12.5,
    color: '#64748b',
  },
  photoAttachedPreviewWrap: {
    width: '100%',
    height: 180,
    position: 'relative',
  },
  attachedOdoImage: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
  },
  sampleRefHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 8,
  },
  sampleRefLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sampleRefTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  viewExampleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewExampleLink: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2563eb',
  },
  sampleDashboardImageContainer: {
    borderRadius: 12,
    overflow: 'hidden',
    height: 120,
    width: '100%',
    backgroundColor: '#000000',
    marginTop: 12,
  },
  sampleDashboardImage: {
    width: '100%',
    height: '100%',
  },

  // Final KM Reading Card
  finalKmCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  finalKmCardError: {
    borderColor: '#ef4444',
    backgroundColor: '#fffdfd',
  },
  odoLowerWarningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginTop: 8,
    gap: 8,
  },
  odoLowerWarningText: {
    color: '#dc2626',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  finalKmIconBox: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  finalKmContentCol: {
    flex: 1,
  },
  finalKmLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
    marginBottom: 2,
  },
  finalKmInput: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f172a',
    padding: 0,
    margin: 0,
    letterSpacing: 0.5,
  },
  finalKmUnitBadge: {
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  finalKmUnitBadgeText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#475569',
  },

  // Additional Charges Card
  additionalChargesCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 16,
    marginTop: 14,
  },
  additionalChargesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  receiptIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  additionalChargesHeaderTextCol: {
    flex: 1,
  },
  additionalChargesTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  additionalChargesSubtitle: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 1,
  },
  optionalBadge: {
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3.5,
  },
  optionalBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2563eb',
  },
  addedExpensesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    marginBottom: 4,
  },
  addedExpensesHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addedExpensesTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  addedCountBadge: {
    backgroundColor: '#dcfce7',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  addedCountBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#16a34a',
  },
  addedExpensesList: {
    marginTop: 4,
  },
  addedExpenseItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f8fafc',
  },
  addedExpenseItemName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
  },
  addedExpenseItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  addedExpenseItemAmount: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0f172a',
    fontVariant: ['tabular-nums'],
  },
  deleteExpenseBtn: {
    padding: 4,
  },
  totalExpensesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    paddingBottom: 4,
  },
  totalExpensesLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  totalExpensesVal: {
    fontSize: 17,
    fontWeight: '800',
    color: '#16a34a',
    fontVariant: ['tabular-nums'],
  },
  emptyExpensesText: {
    fontSize: 12.5,
    color: '#94a3b8',
    textAlign: 'center',
    paddingVertical: 12,
  },
  addExpenseButton: {
    borderWidth: 1.5,
    borderColor: '#86efac',
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addExpenseButtonText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#16a34a',
  },
  darkTotalChargesBanner: {
    backgroundColor: '#0d1b2a',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  darkTotalChargesLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#ffffff',
  },
  darkTotalChargesValue: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#ffffff',
    fontVariant: ['tabular-nums'],
  },


  // Choose Expenses Bottom Sheet Modal
  sheetModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  sheetBackdropDismiss: {
    flex: 1,
  },
  chooseExpensesSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingBottom: 24,
    paddingTop: 10,
    maxHeight: '82%',
  },
  sheetGrabHandle: {
    width: 38,
    height: 4.5,
    borderRadius: 2.5,
    backgroundColor: '#cbd5e1',
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  sheetHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sheetHeaderTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
  },
  categoriesList: {
    marginTop: 10,
  },
  categoryCard: {
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    paddingVertical: 11,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  categoryIconSquare: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#e0f2fe',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  categoryTextCol: {
    flex: 1,
  },
  categoryTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  categoryAddedSub: {
    fontSize: 11.5,
    color: '#16a34a',
    fontWeight: '600',
    marginTop: 2,
  },
  categoryAddBtn: {
    backgroundColor: '#16a34a',
    borderRadius: 9,
    paddingHorizontal: 14,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryAddBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  categoryEditPill: {
    borderWidth: 1,
    borderColor: '#86efac',
    backgroundColor: '#f0fdf4',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryEditPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#16a34a',
  },
  inlinePromptBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 10,
    marginTop: 10,
  },
  promptInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 10,
  },
  promptRupeePrefix: {
    fontSize: 16,
    fontWeight: '700',
    color: '#64748b',
    marginRight: 6,
  },
  promptAmountInput: {
    flex: 1,
    height: 40,
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  promptActionButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  promptCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  promptCancelBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748b',
  },
  promptSaveBtn: {
    backgroundColor: '#16a34a',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 6,
  },
  promptSaveBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#ffffff',
  },
  chargeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 5,
  },
  parkingBadge: {
    backgroundColor: '#0284c7',
    width: 18,
    height: 18,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  parkingBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '900',
  },
  chargeLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  chargeInput: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    height: 40,
    color: '#0f172a',
    fontSize: 16,
    fontWeight: '700',
  },
  previewContainer: {
    alignItems: 'center',
    marginVertical: 6,
    width: '100%',
  },
  imageWrapper: {
    width: '100%',
    position: 'relative',
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1.2,
    borderColor: '#059669',
  },
  odometerPreviewImage: {
    width: '100%',
    height: 150,
    backgroundColor: '#f1f5f9',
  },
  gpsWatermarkOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(16, 185, 129, 0.4)',
  },
  gpsWatermarkHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 1,
  },
  gpsWatermarkDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#10b981',
  },
  gpsWatermarkTitle: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#10b981',
    letterSpacing: 0.5,
  },
  gpsWatermarkCoords: {
    fontSize: 10.5,
    fontWeight: '900',
    color: '#ffffff',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  gpsWatermarkTime: {
    fontSize: 8.5,
    color: '#cbd5e1',
    marginTop: 1,
  },
  photoLocationCard: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 8,
    marginTop: 6,
    gap: 3,
  },
  photoLocationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  photoLocationLabel: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
  },
  photoLocationVal: {
    fontSize: 10,
    color: '#059669',
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  retakeBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 5,
  },
  retakeBtnText: {
    color: '#0f172a',
    fontSize: 11,
    fontWeight: '700',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 30,
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    elevation: 6,
  },
  yellowPrimaryButton: {
    backgroundColor: '#fbbf24',
    borderRadius: 30,
    height: 54,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#d97706',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  yellowPrimaryButtonReady: {
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
    shadowColor: '#007c5a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
    overflow: 'hidden',
  },
  readyGradient: {
    width: '100%',
    height: '100%',
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 30,
  },
  centerBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  btnDividerDark: {
    width: 1.5,
    height: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.25)',
    marginHorizontal: 12,
  },
  btnDividerLight: {
    width: 1.5,
    height: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
    marginHorizontal: 12,
  },
  yellowPrimaryButtonText: {
    color: '#0f172a',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  yellowPrimaryButtonTextReady: {
    color: '#ffffff',
    fontSize: 15.5,
    fontWeight: '900',
    textAlign: 'center',
  },
  completeButtonDisabled: {
    opacity: 0.6,
  },
  // --- Payment Modal Styles ---
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '92%',
    paddingBottom: Platform.OS === 'ios' ? 24 : 16,
    zIndex: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 10,
  },
  modalScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  modalHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    flexWrap: 'wrap',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
  },
  bookingRefPill: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  bookingRefPillText: {
    fontSize: 11.5,
    color: '#64748b',
    fontWeight: '700',
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    padding: 10,
    borderRadius: 10,
    marginBottom: 10,
    gap: 6,
  },
  modalErrorText: {
    fontSize: 12.5,
    color: '#ef4444',
    flex: 1,
    fontWeight: '600',
  },
  amountDueCard: {
    backgroundColor: '#ecfdf5',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#a7f3d0',
    padding: 18,
    alignItems: 'center',
    marginBottom: 20,
  },
  amountDueLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#047857',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  amountDueValue: {
    fontSize: 34,
    fontWeight: '900',
    color: '#065f46',
  },
  amountBreakdownRow: {
    marginTop: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.7)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  amountBreakdownText: {
    fontSize: 11.5,
    color: '#047857',
    fontWeight: '600',
  },
  sectionHeaderTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  paymentTabsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  paymentTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    gap: 4,
  },
  paymentTabBtnActive: {
    backgroundColor: '#f0fdf4',
    borderColor: '#008860',
  },
  paymentTabText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748b',
  },
  paymentTabTextActive: {
    color: '#008860',
    fontWeight: '800',
  },
  cashTabIcon: {
    width: 20,
    height: 14,
  },
  qrContentCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    alignItems: 'center',
  },
  qrHeaderTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 10,
  },
  qrHeaderDesc: {
    fontSize: 11.5,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 16,
    marginBottom: 8,
    paddingHorizontal: 6,
  },
  qrCodeWrapper: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 8,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
    marginBottom: 8,
  },
  qrCodeImage: {
    width: 185,
    height: 185,
    borderRadius: 6,
  },
  qrAmountTag: {
    marginTop: 6,
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  qrAmountTagText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#065f46',
  },
  upiBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 5,
    marginBottom: 10,
  },
  upiBadgePill: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  upiBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#334155',
  },
  upiIdCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 10,
    marginBottom: 12,
  },
  upiIdLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#94a3b8',
    letterSpacing: 0.5,
  },
  upiIdText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 1,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    gap: 4,
  },
  copyBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2563eb',
  },
  confirmPaymentBtn: {
    width: '100%',
    backgroundColor: '#008860',
    borderRadius: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#008860',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  confirmPaymentBtnText: {
    color: '#ffffff',
    fontSize: 14.5,
    fontWeight: '800',
  },
  cashContentCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 16,
    alignItems: 'center',
  },
  cashIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#ecfdf5',
    borderWidth: 2,
    borderColor: '#a7f3d0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  cashCardLargeIcon: {
    width: 38,
    height: 25,
    tintColor: '#008860',
  },
  cashHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 4,
  },
  cashAmountDisplay: {
    fontSize: 28,
    fontWeight: '900',
    color: '#008860',
    marginBottom: 12,
  },
  cashInstructionsBox: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  bulletText: {
    fontSize: 12,
    color: '#475569',
    flex: 1,
    lineHeight: 17,
  },
  confirmCashBtn: {
    width: '100%',
    backgroundColor: '#008860',
    borderRadius: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#008860',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  // Success Receipt State
  successContentBox: {
    padding: 28,
    alignItems: 'center',
  },
  successIconCircle: {
    marginBottom: 16,
  },
  successMainTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0f172a',
    marginBottom: 4,
  },
  successSubtitle: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '700',
    marginBottom: 20,
  },
  receiptCard: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 18,
    marginBottom: 24,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  receiptLabel: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '600',
  },
  receiptValue: {
    fontSize: 14,
    color: '#0f172a',
    fontWeight: '700',
  },
  receiptDivider: {
    height: 1,
    backgroundColor: '#e2e8f0',
  },
  methodBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  methodBadgeText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  receiptCashIcon: {
    width: 16,
    height: 11,
    tintColor: '#0f172a',
  },
  dashboardReturnBtn: {
    width: '100%',
    backgroundColor: '#0f172a',
    borderRadius: 16,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dashboardReturnBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
  photoActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    marginBottom: 6,
  },
  photoActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  photoActionBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  sampleTestBar: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 6,
    marginBottom: 8,
  },
  sampleTestTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#065f46',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  samplePillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  samplePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#10b981',
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 8,
  },
  samplePillText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#047857',
  },
  // Odometer live calculation & reconciliation card
  odoReconcileCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 10,
    marginTop: 8,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  odoReconcileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  odoReconcileIconBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  odoReconcileTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  odoStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 6,
  },
  odoStatCol: {
    alignItems: 'center',
  },
  odoStatLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  odoStatVal: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1e293b',
  },
  odoStatColHighlight: {
    alignItems: 'center',
    backgroundColor: '#0f172a',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  odoStatLabelHighlight: {
    fontSize: 9,
    fontWeight: '800',
    color: '#94a3b8',
    letterSpacing: 0.3,
    marginBottom: 1,
  },
  odoStatValHighlight: {
    fontSize: 13,
    fontWeight: '900',
    color: '#38bdf8',
  },
  extraKmPriceBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 10,
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginTop: 4,
  },
  extraKmPriceLeft: {
    flex: 1,
    marginRight: 8,
  },
  extraKmTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 1,
  },
  extraKmTagTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#c2410c',
  },
  extraKmSubdetail: {
    fontSize: 10.5,
    color: '#9a3412',
    fontWeight: '600',
  },
  extraKmPriceRight: {
    alignItems: 'flex-end',
    backgroundColor: '#ffedd5',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#fdba74',
  },
  extraKmPriceHeading: {
    fontSize: 9,
    fontWeight: '800',
    color: '#c2410c',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 1,
  },
  extraKmPriceAmount: {
    fontSize: 14,
    fontWeight: '900',
    color: '#ea580c',
  },
  withinKmBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 10,
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginTop: 4,
  },
  withinKmText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#15803d',
    flex: 1,
  },
  extraKmBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  extraKmBannerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#b45309',
    flex: 1,
  },
  withinKmBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  withinKmBannerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
    flex: 1,
  },
  odoFareBreakdown: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 8,
    gap: 4,
  },
  odoFareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  odoFareLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  odoFareVal: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
  },
  odoFareRowTotal: {
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 6,
    marginTop: 4,
  },
  odoFareLabelTotal: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  odoFareValTotal: {
    fontSize: 15,
    fontWeight: '900',
    color: '#008860',
  },
});

