'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { TripType, VehicleCategory } from '@kandy-cabs/shared';
import { useAuth } from '@/lib/AuthContext';
import { ALL_LOCATIONS, PlaceLocation, isLocalDistanceRoute, isSameLocation } from '@/lib/locations';
import { searchOlaPlaces } from '@/lib/olaMaps';
import { CustomerHeader } from '@/components/CustomerHeader';
import { WebAuthModal } from '@/components/WebAuthModal';
import { LocationPickerModal } from '@/components/LocationPickerModal';
import { DriverAppModal } from '@/components/DriverAppModal';
import { PromoBannerSlider } from '@/components/PromoBannerSlider';
import { CustomerRatingsCard } from '@/components/CustomerRatingsCard';
import { TimePickerModal } from '@/components/TimePickerModal';
import { LocalSwitchModal } from '@/components/LocalSwitchModal';
import { AppRatingsBanner } from '@/components/AppRatingsBanner';

function format12HourTime(timeStr: string): string {
  if (!timeStr) return '';
  try {
    const parts = timeStr.trim().split(':');
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m)) return timeStr;
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
  } catch {
    return timeStr;
  }
}

const POPULAR_LOCATIONS = ALL_LOCATIONS.map((l) => ({ name: l.label, lat: l.lat, lng: l.lng }));

const SERVICE_CATEGORIES = [
  {
    id: 'AIRPORT',
    title: 'Airport Transfer',
    icon: (
      <svg className="w-5 h-5 sm:w-6 sm:h-6 text-[#f0750f]" viewBox="0 0 24 24" fill="currentColor">
        <path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" transform="rotate(45 12 12)" />
      </svg>
    ),
  },
  {
    id: 'LOCAL',
    title: 'Local Rental',
    icon: (
      <svg className="w-5 h-5 sm:w-6 sm:h-6 text-[#f0750f]" viewBox="0 0 512 512" fill="currentColor">
        <path d="M256 48C141.13 48 48 141.13 48 256s93.13 208 208 208s208-93.13 208-208S370.87 48 256 48m96 240h-96a16 16 0 0 1-16-16V128a16 16 0 0 1 32 0v128h80a16 16 0 0 1 0 32" />
      </svg>
    ),
  },
  {
    id: 'CORPORATE',
    title: 'Corporate Travel',
    icon: (
      <svg className="w-5 h-5 sm:w-6 sm:h-6 text-[#f0750f]" viewBox="0 0 512 512" fill="currentColor">
        <path d="M432 112h-48V96a48.05 48.05 0 0 0-48-48H176a48.05 48.05 0 0 0-48 48v16H80a48.05 48.05 0 0 0-48 48v64h448v-64a48.05 48.05 0 0 0-48-48zM160 96a16 16 0 0 1 16-16h160a16 16 0 0 1 16 16v16H160zM32 256v144a48.05 48.05 0 0 0 48 48h352a48.05 48.05 0 0 0 48-48V256H336a16 16 0 0 1-16 16H192a16 16 0 0 1-16-16z" />
      </svg>
    ),
  },
  {
    id: 'TOUR',
    title: 'Tour & Pilgrimage',
    icon: (
      <svg className="w-5 h-5 sm:w-6 sm:h-6 text-[#f0750f]" viewBox="0 0 512 512" fill="currentColor">
        <path d="M432 176H320V64a48 48 0 0 0-48-48H80a48 48 0 0 0-48 48v416a16 16 0 0 0 16 16h104a8 8 0 0 0 8-8v-71.55c0-8.61 6.62-16 15.23-16.43A16 16 0 0 1 192 416v72a8 8 0 0 0 8 8h264a16 16 0 0 0 16-16V224a48 48 0 0 0-48-48M98.08 431.87a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m80 240a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m80 320a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79m0-80a16 16 0 1 1 13.79-13.79a16 16 0 0 1-13.79 13.79M444 464H320V208h112a16 16 0 0 1 16 16v236a4 4 0 0 1-4 4" />
        <path d="M400 400a16 16 0 1 0 16 16a16 16 0 0 0-16-16m0-80a16 16 0 1 0 16 16a16 16 0 0 0-16-16m0-80a16 16 0 1 0 16 16a16 16 0 0 0-16-16m-64 160a16 16 0 1 0 16 16a16 16 0 0 0-16-16m0-80a16 16 0 1 0 16 16a16 16 0 0 0-16-16m0-80a16 16 0 1 0 16 16a16 16 0 0 0-16-16" />
      </svg>
    ),
  },
];



type TabCategory = 'ONEWAY' | 'ROUND' | 'LOCAL' | 'AIRPORT' | 'CORPORATE' | 'TOUR';

const DESKTOP_TABS = [
  { id: 'ONEWAY' as const, title: 'ONE WAY' },
  { id: 'ROUND' as const, title: 'ROUND TRIP' },
  { id: 'LOCAL' as const, title: 'LOCAL RENTAL' },
  { id: 'AIRPORT' as const, title: 'AIRPORT' },
  { id: 'CORPORATE' as const, title: 'CORPORATE' },
  { id: 'TOUR' as const, title: 'TOUR' },
];

const POPULAR_AIRPORTS = [
  'Mangaluru Airport (IXE)',
  'Kempegowda Intl Airport Bengaluru (BLR)',
  'Kannur International Airport (CNN)',
  'Calicut International Airport (CCJ)',
  'Cochin International Airport (COK)',
  'Manohar Intl Airport, Goa (GOX)',
  'Dabolim Airport, Goa (GOI)',
];

const LOCAL_RENTAL_PACKAGES = [
  { id: '4_40', hours: 4, km: 40, label: '4 Hours', sublabel: '40 km included' },
  { id: '8_80', hours: 8, km: 80, label: '8 Hours', sublabel: '80 km included' },
  { id: '12_120', hours: 12, km: 120, label: '12 Hours', sublabel: '120 km included' },
];

export default function CustomerHomePage() {
  const router = useRouter();
  const { user } = useAuth();

  // Search Widget State
  const [activeTab, setActiveTab] = useState<TabCategory>('ONEWAY');
  const [tripType, setTripType] = useState<TripType>(TripType.ONEWAY);
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupLat, setPickupLat] = useState<number | null>(null);
  const [pickupLng, setPickupLng] = useState<number | null>(null);

  const [dropAddress, setDropAddress] = useState('');
  const [dropLat, setDropLat] = useState<number | null>(null);
  const [dropLng, setDropLng] = useState<number | null>(null);

  // Scheduled date & time (default empty)
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [returnTime, setReturnTime] = useState('');

  // Local date helper in YYYY-MM-DD
  const getTodayDateStr = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const isValidFullDate = (d: string) => {
    if (!d || typeof d !== 'string' || d.length !== 10) return false;
    const parts = d.split('-');
    if (parts.length !== 3) return false;
    const yearStr = parts[0];
    const monthStr = parts[1];
    const dayStr = parts[2];
    if (yearStr.length !== 4) return false;
    const year = Number(yearStr);
    const month = Number(monthStr);
    const day = Number(dayStr);
    if (isNaN(year) || year < 1900 || isNaN(month) || month < 1 || month > 12 || isNaN(day) || day < 1 || day > 31) {
      return false;
    }
    return true;
  };

  const todayStr = getTodayDateStr();
  const isTripDatePassed = Boolean(isValidFullDate(scheduledDate) && scheduledDate < todayStr);
  const isReturnDatePassed = Boolean(
    (tripType === TripType.ROUND || tripType === TripType.PACKAGE || activeTab === 'ROUND' || activeTab === 'TOUR') &&
    isValidFullDate(returnDate) &&
    (returnDate < (scheduledDate || todayStr))
  );

  // Specialized Service States
  const [flightNumber, setFlightNumber] = useState('');
  const [selectedAirport, setSelectedAirport] = useState('Mangaluru Airport (IXE)');
  const [airportDropdownOpen, setAirportDropdownOpen] = useState(false);
  const [localPackage, setLocalPackage] = useState<'4_40' | '8_80' | '12_120'>('8_80');

  // Corporate Travel State (Matching Customer App Image 2)
  const [corporateMode, setCorporateMode] = useState<'ONCE' | 'DAILY'>('ONCE');
  const [corporateStartDate, setCorporateStartDate] = useState(() => {
    const now = new Date();
    const day = now.getDay();
    const diff = day === 1 ? 0 : (day === 0 ? 1 : 8 - day);
    const d = new Date(now);
    d.setDate(now.getDate() + diff);
    return d.toISOString().split('T')[0];
  });
  const [corporateEndDate, setCorporateEndDate] = useState(() => {
    const now = new Date();
    const day = now.getDay();
    const diff = day === 1 ? 0 : (day === 0 ? 1 : 8 - day);
    const d = new Date(now);
    d.setDate(now.getDate() + diff + 6);
    return d.toISOString().split('T')[0];
  });
  const [corporateExcludedDates, setCorporateExcludedDates] = useState<string[]>([]);
  const [corporatePickupTimes, setCorporatePickupTimes] = useState<string[]>(['09:00']);
  const [activeEditingTimeIndex, setActiveEditingTimeIndex] = useState<number | null>(null);

  interface CorporateDateItem {
    formatted: string;
    dayName: string;
    dayNum: string;
    monthName: string;
    isWeekend: boolean;
    monColIndex: number;
  }

  const getColStartClass = (colIndex: number) => {
    switch (colIndex) {
      case 1: return 'col-start-1';
      case 2: return 'col-start-2';
      case 3: return 'col-start-3';
      case 4: return 'col-start-4';
      case 5: return 'col-start-5';
      case 6: return 'col-start-6';
      case 7: return 'col-start-7';
      default: return '';
    }
  };

  // Corporate Travel Calculations & Helpers
  const corporateDatesList: CorporateDateItem[] = useMemo(() => {
    const start = new Date(corporateStartDate);
    const end = new Date(corporateEndDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
      const day = isNaN(start.getTime()) ? 1 : start.getDay();
      return [{
        formatted: corporateStartDate,
        dayName: 'Day',
        dayNum: corporateStartDate.slice(8, 10),
        monthName: 'Date',
        isWeekend: false,
        monColIndex: day === 0 ? 7 : day,
      }];
    }
    const list: CorporateDateItem[] = [];
    const cur = new Date(start);
    let count = 0;
    while (cur <= end && count < 60) {
      const formatted = cur.toISOString().split('T')[0];
      const isWeekend = cur.getDay() === 0 || cur.getDay() === 6;
      const day = cur.getDay();
      const monColIndex = day === 0 ? 7 : day;
      list.push({
        formatted,
        dayName: cur.toLocaleDateString('en-US', { weekday: 'short' }),
        dayNum: String(cur.getDate()).padStart(2, '0'),
        monthName: cur.toLocaleDateString('en-US', { month: 'short' }),
        isWeekend,
        monColIndex,
      });
      cur.setDate(cur.getDate() + 1);
      count++;
    }
    return list;
  }, [corporateStartDate, corporateEndDate]);

  const corporateActiveDatesCount = useMemo(() => {
    return corporateDatesList.filter((d: CorporateDateItem) => !corporateExcludedDates.includes(d.formatted)).length;
  }, [corporateDatesList, corporateExcludedDates]);

  const corporateHasWeekendExcluded = useMemo(() => {
    const weekends = corporateDatesList.filter((d: CorporateDateItem) => d.isWeekend).map((d: CorporateDateItem) => d.formatted);
    return weekends.length > 0 && weekends.every((w: string) => corporateExcludedDates.includes(w));
  }, [corporateDatesList, corporateExcludedDates]);

  const handleToggleExcludeCorporateDate = (dateStr: string) => {
    setCorporateExcludedDates((prev) =>
      prev.includes(dateStr) ? prev.filter((d) => d !== dateStr) : [...prev, dateStr]
    );
  };

  const handleToggleExcludeWeekends = () => {
    const weekends = corporateDatesList.filter((d: CorporateDateItem) => d.isWeekend).map((d: CorporateDateItem) => d.formatted);
    if (weekends.length === 0) return;
    setCorporateExcludedDates((prev) => {
      const allWeekendsExcluded = weekends.every((w: string) => prev.includes(w));
      return allWeekendsExcluded ? prev.filter((d) => !weekends.includes(d)) : Array.from(new Set([...prev, ...weekends]));
    });
  };

  const handleExcludeCorporateWeekends = handleToggleExcludeWeekends;

  const handleAddCorporatePickupTime = () => {
    if (corporatePickupTimes.length >= 6) return;
    setCorporatePickupTimes((prev) => [...prev, '18:00']);
  };

  const handleRemoveCorporatePickupTime = (index: number) => {
    if (corporatePickupTimes.length <= 1) return;
    setCorporatePickupTimes((prev) => prev.filter((_, i) => i !== index));
  };

  // Waypoints
  const [stops, setStops] = useState<{ id: string; address: string; lat: number; lng: number }[]>([]);

  // Modals
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [driverModalOpen, setDriverModalOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [locationModalTarget, setLocationModalTarget] = useState<'PICKUP' | 'DROP' | string>('PICKUP');
  const [timeModalOpen, setTimeModalOpen] = useState(false);
  const [returnTimeModalOpen, setReturnTimeModalOpen] = useState(false);
  const [localSwitchModalOpen, setLocalSwitchModalOpen] = useState(false);
  const [pendingLocalNavigation, setPendingLocalNavigation] = useState(false);

  // Autocomplete suggestions
  const [pickupQuery, setPickupQuery] = useState('');
  const [dropQuery, setDropQuery] = useState('');
  const [showPickupSuggestions, setShowPickupSuggestions] = useState(false);
  const [showDropSuggestions, setShowDropSuggestions] = useState(false);

  const pickupWrapperRef = useRef<HTMLDivElement>(null);
  const dropWrapperRef = useRef<HTMLDivElement>(null);
  const mobilePickupWrapperRef = useRef<HTMLDivElement>(null);
  const mobileDropWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      const insidePickup =
        (pickupWrapperRef.current && pickupWrapperRef.current.contains(target)) ||
        (mobilePickupWrapperRef.current && mobilePickupWrapperRef.current.contains(target));
      if (!insidePickup) {
        setShowPickupSuggestions(false);
      }

      const insideDrop =
        (dropWrapperRef.current && dropWrapperRef.current.contains(target)) ||
        (mobileDropWrapperRef.current && mobileDropWrapperRef.current.contains(target));
      if (!insideDrop) {
        setShowDropSuggestions(false);
      }

      if (!(target instanceof Element && target.closest('[data-stop-wrapper]'))) {
        setActiveStopId(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [olaPickupResults, setOlaPickupResults] = useState<PlaceLocation[]>([]);
  const [olaDropResults, setOlaDropResults] = useState<PlaceLocation[]>([]);
  const [activeStopId, setActiveStopId] = useState<string | null>(null);
  const [stopQuery, setStopQuery] = useState('');
  const [olaStopResults, setOlaStopResults] = useState<PlaceLocation[]>([]);

  useEffect(() => {
    const q = pickupQuery.trim();
    if (q.length < 2) {
      setOlaPickupResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const results = await searchOlaPlaces(q, { lat: 12.9141, lng: 74.8560 });
      setOlaPickupResults(results);
    }, 350);
    return () => clearTimeout(timer);
  }, [pickupQuery]);

  useEffect(() => {
    const q = dropQuery.trim();
    if (q.length < 2) {
      setOlaDropResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const results = await searchOlaPlaces(q, { lat: 12.9141, lng: 74.8560 });
      setOlaDropResults(results);
    }, 350);
    return () => clearTimeout(timer);
  }, [dropQuery]);

  useEffect(() => {
    const q = stopQuery.trim();
    if (q.length < 2) {
      setOlaStopResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const results = await searchOlaPlaces(q, { lat: 12.9141, lng: 74.8560 });
      setOlaStopResults(results);
    }, 350);
    return () => clearTimeout(timer);
  }, [stopQuery]);

  const handleSelectPickup = (place: PlaceLocation) => {
    setPickupAddress(place.label);
    setPickupLat(place.lat);
    setPickupLng(place.lng);
    setPickupQuery('');
    setShowPickupSuggestions(false);
  };

  const handleSelectDrop = (place: PlaceLocation) => {
    // 1. Same location check
    if (pickupAddress && isSameLocation(pickupAddress, place.label)) {
      alert('Pickup and drop location cannot be the same. Please choose a different destination.');
      return;
    }

    // 2. Same city / local distance route check (< 22 km)
    if (
      pickupAddress &&
      (tripType === TripType.ONEWAY || tripType === TripType.ROUND || activeTab === 'AIRPORT' || activeTab === 'ONEWAY')
    ) {
      const pLoc = ALL_LOCATIONS.find((l) => l.label.toLowerCase() === pickupAddress.toLowerCase().trim()) || {
        label: pickupAddress,
        lat: pickupLat || 12.9613,
        lng: pickupLng || 74.8901,
        category: 'MANGALURU' as const,
      };
      const viaLocs: PlaceLocation[] = stops.map((s) => ({
        label: s.address,
        lat: s.lat,
        lng: s.lng,
        category: 'MANGALURU' as const,
      }));
      if (isLocalDistanceRoute(pLoc, place, viaLocs)) {
        setLocationModalOpen(false);
        setDropAddress('');
        setDropLat(null);
        setDropLng(null);
        setDropQuery('');
        setShowDropSuggestions(false);
        setPendingLocalNavigation(false);
        setLocalSwitchModalOpen(true);
        return;
      }
    }

    setDropAddress(place.label);
    setDropLat(place.lat);
    setDropLng(place.lng);
    setDropQuery('');
    setShowDropSuggestions(false);
  };

  const handleConfirmLocalSwitch = () => {
    setLocalSwitchModalOpen(false);
    setActiveTab('LOCAL');
    setTripType(TripType.LOCAL);
    setLocalPackage('8_80');
    setDropAddress('');
    setDropLat(0);
    setDropLng(0);
    setStops([]);
    setPendingLocalNavigation(false);
  };

  const handleSelectLocation = (place: PlaceLocation) => {
    if (locationModalTarget === 'PICKUP') {
      handleSelectPickup(place);
    } else if (locationModalTarget === 'DROP') {
      handleSelectDrop(place);
    } else {
      setStops((prev) =>
        prev.map((s) => (s.id === locationModalTarget ? { ...s, address: place.label, lat: place.lat, lng: place.lng } : s))
      );
    }
  };

  const handleSwapLocations = () => {
    const tempAddr = pickupAddress;
    const tempLat = pickupLat;
    const tempLng = pickupLng;

    setPickupAddress(dropAddress);
    setPickupLat(dropLat);
    setPickupLng(dropLng);

    setDropAddress(tempAddr);
    setDropLat(tempLat);
    setDropLng(tempLng);
  };

  const handleAddStop = () => {
    const newId = `stop_${Date.now()}`;
    setStops((prev) => [...prev, { id: newId, address: '', lat: 0, lng: 0 }]);
    setActiveStopId(newId);
    setStopQuery('');
  };

  const handleSelectStopLocation = (stopId: string, place: PlaceLocation) => {
    setStops((prev) =>
      prev.map((s) => (s.id === stopId ? { ...s, address: place.label, lat: place.lat, lng: place.lng } : s))
    );
    setActiveStopId(null);
    setStopQuery('');
  };

  const handleRemoveStop = (id: string) => {
    setStops((prev) => prev.filter((s) => s.id !== id));
    if (activeStopId === id) {
      setActiveStopId(null);
      setStopQuery('');
    }
  };

  const handleBookYourRide = (selectedCat?: VehicleCategory) => {
    if (!pickupAddress.trim()) {
      alert('Please enter a pickup location');
      return;
    }
    const effectiveDrop =
      activeTab === 'AIRPORT'
        ? selectedAirport
        : activeTab === 'LOCAL'
        ? `Local Rental (${localPackage === '4_40' ? '4 Hrs / 40 km' : localPackage === '12_120' ? '12 Hrs / 120 km' : '8 Hrs / 80 km'})`
        : dropAddress;

    if (!effectiveDrop.trim()) {
      alert('Please enter a destination or drop location');
      return;
    }

    // 1. Same location check (only if not local rental)
    if (activeTab !== 'LOCAL' && isSameLocation(pickupAddress, effectiveDrop)) {
      alert('Pickup and drop location cannot be the same. Please choose a different destination.');
      return;
    }

    // 2. Same city / local distance check for outstation or airport bookings!
    if (
      activeTab !== 'LOCAL' &&
      activeTab !== 'CORPORATE' &&
      (tripType === TripType.ONEWAY ||
        tripType === TripType.ROUND ||
        activeTab === 'AIRPORT' ||
        activeTab === 'ONEWAY')
    ) {
      const pLoc = ALL_LOCATIONS.find((l) => l.label.toLowerCase() === pickupAddress.toLowerCase().trim()) || {
        label: pickupAddress,
        lat: pickupLat || 12.9613,
        lng: pickupLng || 74.8901,
        category: 'MANGALURU' as const,
      };
      const dLoc = ALL_LOCATIONS.find((l) => l.label.toLowerCase() === effectiveDrop.toLowerCase().trim()) || {
        label: effectiveDrop,
        lat: dropLat || 12.8634,
        lng: dropLng || 74.8436,
        category: 'MANGALURU' as const,
      };

      const viaLocs: PlaceLocation[] = stops.map((s) => ({
        label: s.address,
        lat: s.lat,
        lng: s.lng,
        category: 'MANGALURU' as const,
      }));
      if (isLocalDistanceRoute(pLoc, dLoc, viaLocs)) {
        setPendingLocalNavigation(true);
        setLocalSwitchModalOpen(true);
        return;
      }
    }

    if (activeTab === 'CORPORATE' && corporateMode === 'DAILY' && corporateActiveDatesCount <= 0) {
      alert('Please select at least 1 ride date in your schedule');
      return;
    }

    if (activeTab !== 'CORPORATE') {
      if (!scheduledDate) {
        alert('Please select your trip start date');
        return;
      }
      if (!isValidFullDate(scheduledDate)) {
        alert('Please enter a complete trip start date including a 4-digit year.');
        return;
      }
      if (scheduledDate < todayStr) {
        alert('The selected trip date has already crossed! Please change the date to today or a future date to proceed.');
        return;
      }
    }

    if (activeTab === 'CORPORATE' && corporateMode === 'ONCE') {
      if (!scheduledDate) {
        alert('Please select your pickup date');
        return;
      }
      if (!isValidFullDate(scheduledDate)) {
        alert('Please enter a complete pickup date including a 4-digit year.');
        return;
      }
      if (scheduledDate < todayStr) {
        alert('The selected pickup date has already crossed! Please change the date to today or a future date to proceed.');
        return;
      }
    }

    if (activeTab !== 'CORPORATE' && !scheduledTime) {
      alert('Please select your pickup time');
      return;
    }

    if (tripType === TripType.ROUND || tripType === TripType.PACKAGE || activeTab === 'ROUND' || activeTab === 'TOUR') {
      if (!returnDate) {
        alert('Please select your return date');
        return;
      }
      if (!isValidFullDate(returnDate)) {
        alert('Please enter a complete return date including a 4-digit year.');
        return;
      }
      if (returnDate < scheduledDate) {
        alert('Return date cannot be earlier than the departure date. Please change the return date.');
        return;
      }
    }

    const finalDate = activeTab === 'CORPORATE' && corporateMode === 'DAILY'
      ? `${corporateStartDate} to ${corporateEndDate} (${corporateActiveDatesCount} days)`
      : scheduledDate;

    const finalTime = activeTab === 'CORPORATE'
      ? corporatePickupTimes.map(format12HourTime).join(', ')
      : scheduledTime;

    const params = new URLSearchParams({
      step: '2',
      tripType: activeTab === 'CORPORATE' ? 'CORPORATE' : tripType,
      pickup: pickupAddress,
      pickupLat: (pickupLat ?? 0).toString(),
      pickupLng: (pickupLng ?? 0).toString(),
      drop: effectiveDrop,
      dropLat: (dropLat ?? 0).toString(),
      dropLng: (dropLng ?? 0).toString(),
      date: finalDate,
      time: finalTime,
      category: selectedCat || VehicleCategory.SEDAN,
    });

    if (flightNumber) {
      params.set('flightNumber', flightNumber);
    }
    if (activeTab === 'LOCAL') {
      params.set('localPackage', localPackage);
    }
    if (activeTab === 'CORPORATE') {
      params.set('corporateMode', corporateMode);
      if (corporateMode === 'DAILY') {
        params.set('corporateStartDate', corporateStartDate);
        params.set('corporateEndDate', corporateEndDate);
        params.set('corporateTotalDays', String(corporateActiveDatesCount));
        params.set('corporateExcludedDatesJson', JSON.stringify(corporateExcludedDates));
      }
      params.set('corporatePickupTimesJson', JSON.stringify(corporatePickupTimes));
    }
    if (tripType === TripType.ROUND || tripType === TripType.PACKAGE || activeTab === 'ROUND' || activeTab === 'TOUR') {
      params.set('returnDate', returnDate);
      if (returnTime) params.set('returnTime', returnTime);
    }

    if (stops.length > 0) {
      params.set('stops', JSON.stringify(stops));
    }

    router.push(`/booking?${params.toString()}`);
  };

  const handleTabClick = (tabId: TabCategory) => {
    setActiveTab(tabId);
    if (tabId === 'ONEWAY') {
      setTripType(TripType.ONEWAY);
    } else if (tabId === 'ROUND') {
      setTripType(TripType.ROUND);
    } else {
      handleCategorySelect(tabId);
    }
  };

  const handleCategorySelect = (catId: string) => {
    setActiveTab(catId as TabCategory);
    if (catId === 'AIRPORT') {
      setSelectedAirport('Mangaluru Airport (IXE)');
      setTripType(TripType.AIRPORT);
      if (dropAddress.includes('Temple') || dropAddress.includes('Local')) {
        setDropAddress('');
        setDropLat(null);
        setDropLng(null);
      }
    } else if (catId === 'LOCAL') {
      setTripType(TripType.LOCAL);
    } else if (catId === 'CORPORATE') {
      setTripType(TripType.ONEWAY);
      setDropAddress('');
      setDropLat(null);
      setDropLng(null);
    } else if (catId === 'TOUR') {
      setDropAddress('');
      setDropLat(null);
      setDropLng(null);
      setTripType(TripType.PACKAGE);
    }
  };

  const filteredPickupLocations = useMemo(() => {
    const q = (pickupQuery || pickupAddress || '').toLowerCase().trim();
    const localMatches = ALL_LOCATIONS.filter((l) => {
      if (!q) return true;
      return (
        l.label.toLowerCase().includes(q) ||
        (l.sublabel && l.sublabel.toLowerCase().includes(q))
      );
    });
    if (q.length < 2 || olaPickupResults.length === 0) {
      return localMatches.slice(0, 8);
    }
    const seen = new Set(localMatches.map((l) => l.label.toLowerCase()));
    const merged = [...localMatches];
    for (const item of olaPickupResults) {
      if (!seen.has(item.label.toLowerCase())) {
        seen.add(item.label.toLowerCase());
        merged.push(item);
      }
    }
    return merged.slice(0, 8);
  }, [pickupQuery, pickupAddress, olaPickupResults]);

  const filteredDropLocations = useMemo(() => {
    const q = (dropQuery || dropAddress || '').toLowerCase().trim();
    const localMatches = ALL_LOCATIONS.filter((l) => {
      if (!q) return true;
      return (
        l.label.toLowerCase().includes(q) ||
        (l.sublabel && l.sublabel.toLowerCase().includes(q))
      );
    });
    if (q.length < 2 || olaDropResults.length === 0) {
      return localMatches.slice(0, 8);
    }
    const seen = new Set(localMatches.map((l) => l.label.toLowerCase()));
    const merged = [...localMatches];
    for (const item of olaDropResults) {
      if (!seen.has(item.label.toLowerCase())) {
        seen.add(item.label.toLowerCase());
        merged.push(item);
      }
    }
    return merged.slice(0, 8);
  }, [dropQuery, dropAddress, olaDropResults]);

  const filteredStopLocations = useMemo(() => {
    const q = stopQuery.toLowerCase().trim();
    const localMatches = ALL_LOCATIONS.filter((l) => {
      if (!q) return true;
      return (
        l.label.toLowerCase().includes(q) ||
        (l.sublabel && l.sublabel.toLowerCase().includes(q))
      );
    });
    if (q.length < 2 || olaStopResults.length === 0) {
      return localMatches.slice(0, 8);
    }
    const seen = new Set(localMatches.map((l) => l.label.toLowerCase()));
    const merged = [...localMatches];
    for (const item of olaStopResults) {
      if (!seen.has(item.label.toLowerCase())) {
        seen.add(item.label.toLowerCase());
        merged.push(item);
      }
    }
    return merged.slice(0, 8);
  }, [stopQuery, olaStopResults]);

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-800 pb-12 sm:pb-16">
      {/* Top Header Matching Customer App */}
      <CustomerHeader onOpenAuth={() => setAuthModalOpen(true)} activeNav="home" />

      {/* ===================================================================== */}
      {/* DESKTOP / LAPTOP / TABLET HERO BANNER + BOOKING CARD + TRUST STRIP    */}
      {/* ===================================================================== */}
      <div className="hidden md:block relative z-30 bg-[#0b1d36] overflow-visible mb-5 md:mb-6">
        {/* Upper Hero Stage: Full Coastal Highway, Lighthouse & Fleet Scene + Hero Copy */}
        <div className="relative h-[265px] md:h-[290px] lg:h-[335px] xl:h-[365px] w-full overflow-hidden bg-[#0b1d36]">
          {/* Right-aligned scaled scene pinned to the right edge so lighthouse + all 4 cars stay 100% uncropped */}
          <div className="absolute inset-y-0 right-0 w-full lg:w-auto lg:aspect-[1344/514]">
            <Image
              src="/images/hero-desktop-banner.jpg"
              alt="Kandy Cabs Inter-State & Outstation Fleet"
              fill
              priority
              className="object-cover object-right-bottom lg:[mask-image:linear-gradient(to_right,transparent_0%,black_28%)]"
              sizes="(max-width: 1024px) 100vw, 1000px"
            />
            {/* Seamless left-edge shadow fade into #0b1d36 */}
            <div className="hidden lg:block absolute inset-y-0 left-0 w-64 bg-gradient-to-r from-[#0b1d36] via-[#0b1d36]/75 to-transparent pointer-events-none" />
          </div>
          <div className="lg:hidden absolute inset-0 bg-gradient-to-r from-[#0b1d36]/90 via-[#0b1d36]/45 to-transparent pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0b1d36] via-[#0b1d36]/60 to-transparent pointer-events-none" />

          <div className="absolute inset-0 z-10 max-w-6xl xl:max-w-7xl mx-auto px-4 md:px-6 pt-4 md:pt-5 lg:pt-7 xl:pt-8 pointer-events-none">
            <div className="max-w-xl lg:max-w-2xl pointer-events-auto">
              <h1 className="text-2xl md:text-3xl lg:text-[38px] xl:text-[44px] font-black italic leading-[1.08] tracking-tight drop-shadow-sm">
                <span className="text-white block">Your Journey.</span>
                <span className="text-[#f0750f] block">Our Responsibility.</span>
              </h1>
              <p className="mt-1.5 lg:mt-2 text-xs md:text-sm lg:text-base font-medium text-slate-100 leading-snug drop-shadow-sm">
                Cab Rental &amp; Travel Services in Mangaluru
                <br />
                Since 2012
              </p>

              {/* Safe | Reliable | Hassle-Free */}
              <div className="mt-2.5 lg:mt-3.5 flex items-center gap-3 lg:gap-4 text-xs lg:text-sm font-bold text-white">
                <span className="flex items-center gap-1.5">
                  <svg className="w-4 h-4 lg:w-5 lg:h-5 text-[#f0750f] flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1.06 13.54L7.4 12l1.41-1.41 2.12 2.12 4.24-4.24 1.41 1.41-5.64 5.66z" />
                  </svg>
                  Safe
                </span>
                <span className="h-4 w-px bg-white/30" />
                <span className="flex items-center gap-1.5">
                  <svg className="w-4 h-4 lg:w-5 lg:h-5 text-[#f0750f] flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M2 21h4V9H2v12zm20-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L13.17 1 6.59 7.59C6.22 7.95 6 8.45 6 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z" />
                  </svg>
                  Reliable
                </span>
                <span className="h-4 w-px bg-white/30" />
                <span className="flex items-center gap-1.5">
                  <svg className="w-4 h-4 lg:w-5 lg:h-5 text-[#f0750f] flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z" />
                  </svg>
                  Hassle-Free
                </span>
              </div>

              {/* Hero CTA Buttons */}
              <div className="mt-3 lg:mt-4 flex items-center gap-3">
                <a
                  href="#booking-card"
                  className="inline-flex items-center gap-2 px-4 lg:px-5 py-2 lg:py-2.5 rounded-lg bg-[#f0750f] hover:bg-[#d96509] text-white font-bold text-xs lg:text-sm shadow-md transition-all active:scale-95"
                >
                  <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  Book a Cab
                </a>
                <Link
                  href="/support"
                  className="inline-flex items-center justify-center px-4 lg:px-5 py-2 lg:py-2.5 rounded-lg border border-white/80 hover:bg-white/10 text-white font-bold text-xs lg:text-sm transition-all active:scale-95"
                >
                  Get a Quote
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Overlapping Booking Widget (Starts on dark asphalt below the 4 cars) */}
        <div className="relative z-30 max-w-6xl xl:max-w-7xl mx-auto px-4 md:px-6 -mt-8 lg:-mt-10 pb-6">
          {/* ======================================================== */}
          {/* DESKTOP VIEW (Excluding Mobile): Unified 6-Tab Single Card */}
          {/* ======================================================== */}
          <section id="booking-card" className="relative bg-white rounded-3xl shadow-2xl shadow-black/30 border border-slate-100 p-3 md:p-3.5 pb-5 md:pb-6 transition-all">
          {/* Merged Single-Bar Segmented Tabs (Centered in Middle with Balanced Padding) */}
          <div className="flex justify-center w-full mb-2.5 overflow-x-auto scrollbar-none">
            <div className="inline-flex rounded-xl border border-slate-200 overflow-hidden bg-white shadow-xs max-w-full">
              {DESKTOP_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleTabClick(tab.id)}
                    className={`py-2 md:py-2.5 lg:py-3 px-2 md:px-3 lg:px-6 text-center font-extrabold uppercase tracking-wide text-[10px] md:text-[11px] lg:text-xs whitespace-nowrap transition-all border-r last:border-r-0 ${
                      isActive
                        ? 'bg-[#f0750f] text-white border-[#f0750f]'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {tab.title}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Corporate Mode Selector: Book Once vs Daily Rides (Matching Customer App Image 2) */}
          {activeTab === 'CORPORATE' && (
            <div className="grid grid-cols-2 gap-2 mb-2 max-w-md mx-auto">
              <button
                type="button"
                onClick={() => setCorporateMode('ONCE')}
                className={`py-1 px-2.5 rounded-xl border text-left transition-all flex items-center gap-2 cursor-pointer shadow-xs ${
                  corporateMode === 'ONCE'
                    ? 'border-2 border-slate-900 bg-[#eef2f6]'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-md flex items-center justify-center border transition-all flex-shrink-0 ${
                    corporateMode === 'ONCE'
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-300'
                  }`}
                >
                  {corporateMode === 'ONCE' && (
                    <svg className="w-3 h-3 text-white" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-[13px] font-bold text-slate-900 leading-tight">Book Once</p>
                  <p className="text-[9.5px] sm:text-[10px] text-slate-500 font-medium mt-0.5 leading-tight">Single day ride</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCorporateMode('DAILY')}
                className={`py-1 px-2.5 rounded-xl border text-left transition-all flex items-center gap-2 cursor-pointer shadow-xs ${
                  corporateMode === 'DAILY'
                    ? 'border-2 border-slate-900 bg-[#eef2f6]'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-md flex items-center justify-center border transition-all flex-shrink-0 ${
                    corporateMode === 'DAILY'
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-300'
                  }`}
                >
                  {corporateMode === 'DAILY' && (
                    <svg className="w-3 h-3 text-white" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-[13px] font-bold text-slate-900 leading-tight">Daily Rides</p>
                  <p className="text-[9.5px] sm:text-[10px] text-slate-500 font-medium mt-0.5 leading-tight">Daily commute</p>
                </div>
              </button>
            </div>
          )}

          {/* Locations + Schedule Row (1 Row on Tablet, Laptop & Desktop for standard tabs) */}
          {activeTab !== 'CORPORATE' ? (
            <>
              <div
                className={`grid grid-cols-1 gap-1.5 mb-2 items-stretch ${
                  activeTab === 'LOCAL'
                    ? 'md:grid-cols-3'
                    : 'md:grid-cols-[1.2fr_1.2fr_1fr_0.9fr]'
                }`}
              >
                {/* 1. Pickup Location Box */}
                <div ref={pickupWrapperRef} className="relative flex">
                  <div className="flex-1 flex items-center gap-1.5 py-1.5 px-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus-within:bg-white transition-all min-w-0">
                    <div className="text-emerald-500 flex items-center justify-center flex-shrink-0">
                      <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                        <path fillRule="evenodd" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" clipRule="evenodd" />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0 pr-2">
                      <span className="block text-[11px] font-extrabold text-black uppercase tracking-wider truncate">
                        PICKUP LOCATION
                      </span>
                      <input
                        type="text"
                        value={pickupAddress}
                        onChange={(e) => {
                          setPickupAddress(e.target.value);
                          setPickupQuery(e.target.value);
                          setShowPickupSuggestions(true);
                        }}
                        onFocus={() => {
                          setLocationModalTarget('PICKUP');
                          setShowPickupSuggestions(true);
                        }}
                        placeholder="Enter pickup location"
                        className="w-full bg-transparent text-[14px] font-semibold text-slate-900 focus:outline-none truncate placeholder:text-slate-400"
                      />
                    </div>
                  </div>

                  {/* Swap Button between Pickup & Drop */}
                  {activeTab !== 'LOCAL' && (
                    <div className="hidden md:block absolute -right-4 top-1/2 -translate-y-1/2 z-20">
                      <button
                        type="button"
                        onClick={handleSwapLocations}
                        className="w-7 h-7 rounded-full bg-white hover:bg-slate-50 border border-slate-200 shadow-md flex items-center justify-center text-slate-600 hover:text-[#f0750f] transition-all active:scale-95"
                        title="Swap Pickup and Drop"
                      >
                        <svg className="w-3.5 h-3.5 rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
                        </svg>
                      </button>
                    </div>
                  )}

                  {showPickupSuggestions && filteredPickupLocations.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-2xl shadow-2xl border border-slate-100 z-50 overflow-hidden divide-y divide-slate-50">
                      {filteredPickupLocations.map((loc) => (
                        <button
                          key={loc.label}
                          type="button"
                          onClick={() => handleSelectPickup(loc)}
                          className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                        >
                          <svg className="w-4 h-4 text-emerald-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                          </svg>
                          <div className="truncate">
                            <p className="text-xs font-semibold text-slate-900 truncate">{loc.label}</p>
                            {loc.sublabel && <p className="text-[11px] text-slate-400 truncate">{loc.sublabel}</p>}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* 2. Drop Location Box (Hidden for Local Rental) */}
                {activeTab !== 'LOCAL' && (
                  <div ref={dropWrapperRef} className="relative flex">
                    <div className="flex-1 flex items-center gap-1.5 py-1.5 pr-2.5 pl-3 rounded-xl border border-slate-200 bg-slate-50/70 focus-within:bg-white transition-all min-w-0">
                      <div className="text-red-500 flex items-center justify-center flex-shrink-0">
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                          <path fillRule="evenodd" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" clipRule="evenodd" />
                        </svg>
                      </div>
                      <div className="flex-1 min-w-0 pr-1">
                        <span className="block text-[11px] font-extrabold text-black uppercase tracking-wider truncate">
                          {activeTab === 'TOUR' ? 'DESTINATION DROP' : 'DROP LOCATION'}
                        </span>
                        <input
                          type="text"
                          value={dropAddress}
                          onChange={(e) => {
                            setDropAddress(e.target.value);
                            setDropQuery(e.target.value);
                            setShowDropSuggestions(true);
                          }}
                          onFocus={() => {
                            setLocationModalTarget('DROP');
                            setShowDropSuggestions(true);
                          }}
                          placeholder={activeTab === 'TOUR' ? 'Enter destination drop' : 'Enter drop location'}
                          className="w-full bg-transparent text-[14px] font-semibold text-slate-900 focus:outline-none truncate placeholder:text-slate-400"
                        />
                      </div>
                    </div>

                    {showDropSuggestions && filteredDropLocations.length > 0 && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-2xl shadow-2xl border border-slate-100 z-50 overflow-hidden divide-y divide-slate-50">
                        {filteredDropLocations.map((loc) => (
                          <button
                            key={loc.label}
                            type="button"
                            onClick={() => handleSelectDrop(loc)}
                            className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                          >
                            <svg className="w-4 h-4 text-red-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                            </svg>
                            <div className="truncate">
                              <p className="text-xs font-semibold text-slate-900 truncate">{loc.label}</p>
                              {loc.sublabel && <p className="text-[11px] text-slate-400 truncate">{loc.sublabel}</p>}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 3. Trip Start Date */}
                <div className={`py-1.5 px-2.5 rounded-xl border transition-all flex flex-col justify-center min-w-0 ${
                  isTripDatePassed
                    ? 'border-red-400 bg-red-50/80 ring-1 ring-red-400'
                    : 'border-slate-200 bg-slate-50/70 focus-within:bg-white'
                }`}>
                  <div className="flex items-center justify-between mb-0.5">
                    <div className="flex items-center gap-1 text-black min-w-0">
                      <svg className={`w-3.5 h-3.5 flex-shrink-0 ${isTripDatePassed ? 'text-red-600' : 'text-black'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      <span className={`text-[11px] font-extrabold uppercase tracking-wider truncate ${isTripDatePassed ? 'text-red-700' : 'text-black'}`}>
                        {activeTab === 'TOUR' || activeTab === 'ROUND' ? 'DEPARTURE DATE' : activeTab === 'LOCAL' ? 'PICKUP DATE' : 'TRIP START DATE'}
                      </span>
                    </div>
                    {isTripDatePassed && (
                      <span className="text-[10px] font-bold text-red-600 uppercase bg-red-100 px-1.5 py-0.5 rounded flex-shrink-0">Passed</span>
                    )}
                  </div>
                  <input
                    type="date"
                    value={scheduledDate}
                    min={todayStr}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className={`w-full bg-transparent text-[14px] font-semibold focus:outline-none cursor-pointer ${
                      isTripDatePassed ? 'text-red-700 font-bold' : (scheduledDate ? 'text-slate-900 font-semibold' : 'text-slate-400')
                    }`}
                  />
                  {isTripDatePassed && (
                    <p className="text-[10px] font-bold text-red-600 mt-0.5 leading-tight">
                      Date crossed
                    </p>
                  )}
                </div>

                {/* 4. Pickup Time */}
                <div
                  onClick={() => setTimeModalOpen(true)}
                  className="py-1.5 px-2.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white cursor-pointer focus-within:bg-white transition-all select-none flex flex-col justify-center min-w-0"
                >
                  <div className="flex items-center gap-1 text-black mb-0.5">
                    <svg className="w-3.5 h-3.5 text-black flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-black truncate">
                      {activeTab === 'TOUR' || activeTab === 'ROUND' ? 'DEPARTURE TIME' : 'PICKUP TIME'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={`text-[14px] font-semibold truncate ${scheduledTime ? 'text-slate-900' : 'text-slate-400'}`}>
                      {scheduledTime ? format12HourTime(scheduledTime) : 'Select Time'}
                    </span>
                    {scheduledTime && (
                      <span className="text-[10.5px] text-[#f0750f] font-bold uppercase ml-1 flex-shrink-0">
                        Change
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* Corporate Tab: Locations Container in 1 Row on Tablet/Laptop/Desktop */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 mb-2 items-stretch">
            {/* Pickup Location Box */}
            <div ref={pickupWrapperRef} className="relative flex">
              <div className="flex-1 flex items-center gap-1.5 py-1.5 px-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus-within:bg-white transition-all min-w-0">
                <div className="text-emerald-500 flex items-center justify-center flex-shrink-0">
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                    <path fillRule="evenodd" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" clipRule="evenodd" />
                  </svg>
                </div>
                <div className="flex-1 min-w-0 pr-2">
                  <span className="block text-[11px] font-extrabold text-black uppercase tracking-wider">
                    PICKUP LOCATION
                  </span>
                  <input
                    type="text"
                    value={pickupAddress}
                    onChange={(e) => {
                      setPickupAddress(e.target.value);
                      setPickupQuery(e.target.value);
                      setShowPickupSuggestions(true);
                    }}
                    onFocus={() => {
                      setLocationModalTarget('PICKUP');
                      setShowPickupSuggestions(true);
                    }}
                    placeholder="Enter pickup location"
                    className="w-full bg-transparent text-[15px] font-semibold text-slate-900 focus:outline-none truncate placeholder:text-slate-400"
                  />
                </div>
              </div>

              {showPickupSuggestions && filteredPickupLocations.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-2xl shadow-2xl border border-slate-100 z-50 overflow-hidden divide-y divide-slate-50">
                  {filteredPickupLocations.map((loc) => (
                    <button
                      key={loc.label}
                      type="button"
                      onClick={() => handleSelectPickup(loc)}
                      className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                    >
                      <svg className="w-4 h-4 text-emerald-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                      </svg>
                      <div className="truncate">
                        <p className="text-xs font-semibold text-slate-900 truncate">{loc.label}</p>
                        {loc.sublabel && <p className="text-[11px] text-slate-400 truncate">{loc.sublabel}</p>}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            {/* Swap Button between Pickup & Drop */}
            <div className="hidden md:block absolute -right-4 top-1/2 -translate-y-1/2 z-20">
                  <button
                    type="button"
                    onClick={handleSwapLocations}
                    className="w-7 h-7 rounded-full bg-white hover:bg-slate-50 border border-slate-200 shadow-md flex items-center justify-center text-slate-600 hover:text-[#f0750f] transition-all active:scale-95"
                    title="Swap Pickup and Drop"
                  >
                    <svg className="w-3.5 h-3.5 rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
                    </svg>
                  </button>
                </div>
            </div>

                {/* Drop Location Box */}
                <div ref={dropWrapperRef} className="relative flex">
                  <div className="flex-1 flex items-center gap-1.5 py-1.5 pr-2.5 pl-3 rounded-xl border border-slate-200 bg-slate-50/70 focus-within:bg-white transition-all min-w-0">
                    <div className="text-red-500 flex items-center justify-center flex-shrink-0">
                      <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                        <path fillRule="evenodd" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" clipRule="evenodd" />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0 pr-2">
                      <span className="block text-[11px] font-extrabold text-black uppercase tracking-wider">
                        {activeTab === 'CORPORATE' || activeTab === 'TOUR' ? 'DESTINATION DROP' : 'DROP LOCATION'}
                      </span>
                      <input
                        type="text"
                        value={dropAddress}
                        onChange={(e) => {
                          setDropAddress(e.target.value);
                          setDropQuery(e.target.value);
                          setShowDropSuggestions(true);
                        }}
                        onFocus={() => {
                          setLocationModalTarget('DROP');
                          setShowDropSuggestions(true);
                        }}
                        placeholder={activeTab === 'CORPORATE' || activeTab === 'TOUR' ? 'Enter destination drop' : 'Enter drop location'}
                        className="w-full bg-transparent text-[15px] font-semibold text-slate-900 focus:outline-none truncate placeholder:text-slate-400"
                      />
                    </div>
                  </div>

                  {showDropSuggestions && filteredDropLocations.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-2xl shadow-2xl border border-slate-100 z-50 overflow-hidden divide-y divide-slate-50">
                      {filteredDropLocations.map((loc) => (
                        <button
                          key={loc.label}
                          type="button"
                          onClick={() => handleSelectDrop(loc)}
                          className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                        >
                          <svg className="w-4 h-4 text-red-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                          </svg>
                          <div className="truncate">
                            <p className="text-xs font-semibold text-slate-900 truncate">{loc.label}</p>
                            {loc.sublabel && <p className="text-[11px] text-slate-400 truncate">{loc.sublabel}</p>}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
          </div>
          )}

          {/* RENTAL DURATION & DISTANCE (Only for Local Rental - Matching Customer App) */}
          {activeTab === 'LOCAL' && (
            <div className="mt-1.5 mb-2">
              <span className="block text-[11px] font-extrabold text-black uppercase tracking-wider mb-1">
                RENTAL DURATION &amp; DISTANCE
              </span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: '4_40', hours: 4, km: 40, label: '4 Hours', sublabel: '40 km included' },
                  { id: '8_80', hours: 8, km: 80, label: '8 Hours', sublabel: '80 km included' },
                  { id: '12_120', hours: 12, km: 120, label: '12 Hours', sublabel: '120 km included' },
                ].map((pkg) => {
                  const isSelected = localPackage === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setLocalPackage(pkg.id as any)}
                      className={`py-1.5 md:py-2 px-2 rounded-xl text-center transition-all cursor-pointer border ${
                        isSelected
                          ? 'bg-[#eef2f6] border-2 border-slate-900 shadow-xs'
                          : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <p className={`text-xs md:text-sm font-extrabold leading-tight ${isSelected ? 'text-slate-900' : 'text-slate-800'}`}>
                        {pkg.label}
                      </p>
                      <p className={`text-[10px] md:text-[11px] font-medium mt-0.5 leading-tight ${isSelected ? 'text-slate-600' : 'text-slate-400'}`}>
                        {pkg.sublabel}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Stops List (Hidden for Local Rental) */}
          {activeTab !== 'LOCAL' && stops.map((stop, index) => (
            <div key={stop.id} data-stop-wrapper className="relative mb-1.5">
              <div className="flex items-center gap-2 p-2 rounded-xl bg-orange-50/70 border border-orange-100 text-xs focus-within:bg-white focus-within:border-orange-300 transition-colors">
                <span className="font-bold text-[#f0750f] flex-shrink-0">{index + 1}. Stop:</span>
                <input
                  type="text"
                  value={stop.address}
                  autoFocus={activeStopId === stop.id}
                  onFocus={() => {
                    setActiveStopId(stop.id);
                    setStopQuery(stop.address);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStops((prev) => prev.map((s) => (s.id === stop.id ? { ...s, address: val } : s)));
                    setStopQuery(val);
                    setActiveStopId(stop.id);
                  }}
                  placeholder="Enter stop location"
                  className="flex-1 min-w-0 bg-transparent font-medium text-slate-800 focus:outline-none placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveStop(stop.id)}
                  className="text-red-500 hover:text-red-700 font-bold ml-1 flex-shrink-0"
                  title="Remove stop"
                >
                  ✕
                </button>
              </div>

              {activeStopId === stop.id && filteredStopLocations.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-2xl shadow-2xl border border-slate-100 z-50 overflow-hidden divide-y divide-slate-50 max-h-56 overflow-y-auto">
                  {filteredStopLocations.map((loc) => (
                    <button
                      key={loc.label}
                      type="button"
                      onClick={() => handleSelectStopLocation(stop.id, loc)}
                      className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                    >
                      <svg className="w-4 h-4 text-[#f0750f] flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                      </svg>
                      <div className="truncate">
                        <p className="text-xs font-semibold text-slate-900 truncate">{loc.label}</p>
                        {loc.sublabel && <p className="text-[11px] text-slate-400 truncate">{loc.sublabel}</p>}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}

          {/* Schedule Row */}
          {activeTab === 'CORPORATE' ? (
            corporateMode === 'DAILY' ? (
              /* Corporate Daily Rides Schedule (Matching Customer App) */
              <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3 mb-2.5">
                <div className="flex items-center gap-1.5 text-[#f0750f]">
                  <svg className="w-4 h-4 text-[#f0750f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span className="text-xs font-extrabold text-[#f0750f]">Daily Rides Schedule</span>
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <div>
                    <span className="block text-[10.5px] font-extrabold text-slate-700 uppercase tracking-wider mb-0.5 leading-none">
                      FROM DATE
                    </span>
                    <input
                      type="date"
                      value={corporateStartDate}
                      min={new Date().toISOString().split('T')[0]}
                      onChange={(e) => setCorporateStartDate(e.target.value)}
                      className="w-full py-2 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none"
                    />
                  </div>
                  <div className="pt-3 text-slate-400">→</div>
                  <div>
                    <span className="block text-[10.5px] font-extrabold text-slate-700 uppercase tracking-wider mb-0.5 leading-none">
                      TO DATE
                    </span>
                    <input
                      type="date"
                      value={corporateEndDate}
                      min={corporateStartDate}
                      onChange={(e) => setCorporateEndDate(e.target.value)}
                      className="w-full py-2 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-extrabold text-slate-900">Included Dates ({corporateActiveDatesCount})</p>
                      <p className="text-[10px] text-slate-500 font-medium">Tap any date below to exclude it from schedule</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#162232] text-white text-[10px] font-bold">
                      {corporateActiveDatesCount} {corporateActiveDatesCount === 1 ? 'Ride' : 'Rides'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleExcludeCorporateWeekends}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold transition-all"
                    >
                      {corporateHasWeekendExcluded ? 'Include Weekends' : 'Exclude Weekends (Sat/Sun)'}
                    </button>
                    {corporateExcludedDates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCorporateExcludedDates([])}
                        className="px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold transition-all"
                      >
                        Include All
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-7 gap-1 sm:gap-1.5 pt-1 max-h-44 overflow-y-auto">
                    {corporateDatesList.map((item, idx) => {
                      const isExcluded = corporateExcludedDates.includes(item.formatted);
                      return (
                        <button
                          key={item.formatted}
                          type="button"
                          onClick={() => handleToggleExcludeCorporateDate(item.formatted)}
                          className={`py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-lg sm:rounded-xl border text-center transition-all cursor-pointer ${
                            idx === 0 ? getColStartClass(item.monColIndex) : ''
                          } ${
                            isExcluded
                              ? 'bg-slate-100/70 border-slate-200 text-slate-400 opacity-60'
                              : 'bg-white border-slate-900/40 text-slate-900 shadow-2xs'
                          }`}
                        >
                          <p className="text-[8px] sm:text-[10px] font-bold uppercase leading-none">{item.dayName}</p>
                          <p className="text-[11px] sm:text-sm font-black my-0.5 leading-none">{item.dayNum}</p>
                          <p className="hidden sm:block text-[9px] font-medium leading-none">{item.monthName}</p>
                          <span className={`inline-block sm:mt-1 text-[7px] sm:text-[9px] font-bold px-0.5 sm:px-1 py-0.2 rounded leading-tight ${isExcluded ? 'bg-slate-200 text-slate-600' : 'bg-emerald-100 text-emerald-800'}`}>
                            {isExcluded ? 'Skip' : 'Ride'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10.5px] font-extrabold text-slate-700 uppercase tracking-wider leading-none">
                      DAILY PICKUP TIMES ({corporatePickupTimes.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddCorporatePickupTime}
                      className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#162232] hover:text-[#f0750f]"
                    >
                      <span className="w-4 h-4 rounded-full bg-[#162232] text-white flex items-center justify-center text-xs font-black leading-none">+</span>
                      <span>Add Pickup Time</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {corporatePickupTimes.map((time, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <div
                          onClick={() => {
                            setActiveEditingTimeIndex(idx);
                            setTimeModalOpen(true);
                          }}
                          className="flex-1 flex items-center justify-between py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition-all"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <svg className="w-4 h-4 text-slate-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <div className="min-w-0">
                              <p className="text-[10px] font-bold text-slate-500 leading-tight">
                                {idx === 0 ? 'Morning / Primary Pickup' : idx === 1 ? 'Evening / Return Pickup' : `Pickup Time ${idx + 1}`}
                              </p>
                              <p className="text-xs font-bold text-slate-900 leading-tight">{format12HourTime(time)}</p>
                            </div>
                          </div>
                          <span className="text-[11px] text-[#f0750f] font-bold uppercase ml-1">Change</span>
                        </div>
                        {corporatePickupTimes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCorporatePickupTime(idx)}
                            className="p-2 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-all"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              /* Corporate Book Once Schedule (Matching Image 2) */
              <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5 mb-2.5">
                <div className="flex items-center gap-1.5 text-[#f0750f]">
                  <svg className="w-4 h-4 text-[#f0750f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span className="text-xs font-extrabold text-[#f0750f]">Schedule</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className={`p-2.5 rounded-2xl border transition-all ${
                    isTripDatePassed
                      ? 'border-red-400 bg-red-50/80 ring-1 ring-red-400'
                      : 'border-slate-200 bg-white'
                  }`}>
                    <div className="flex items-center justify-between mb-0.5">
                      <div className="flex items-center gap-1 text-black">
                        <svg className={`w-3.5 h-3.5 ${isTripDatePassed ? 'text-red-600' : 'text-black'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                        <span className={`text-[11px] font-extrabold uppercase tracking-wider ${isTripDatePassed ? 'text-red-700' : 'text-black'}`}>PICKUP DATE</span>
                      </div>
                      {isTripDatePassed && (
                        <span className="text-[10px] font-bold text-red-600 uppercase bg-red-100 px-1.5 py-0.5 rounded">Passed</span>
                      )}
                    </div>
                    <input
                      type="date"
                      value={scheduledDate}
                      min={todayStr}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      className={`w-full bg-transparent text-[15px] font-semibold focus:outline-none cursor-pointer ${
                        isTripDatePassed ? 'text-red-700 font-bold' : (scheduledDate ? 'text-slate-900 font-semibold' : 'text-slate-400')
                      }`}
                    />
                    {isTripDatePassed && (
                      <p className="text-[11px] font-bold text-red-600 mt-1 flex items-center gap-1 leading-tight animate-in fade-in duration-150">
                        <svg className="w-3.5 h-3.5 flex-shrink-0 text-red-600" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                        </svg>
                        <span>Date has already crossed. Please change the date.</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10.5px] font-extrabold text-slate-700 uppercase tracking-wider leading-none">
                        {corporatePickupTimes.length > 1 ? `PICKUP TIMES (${corporatePickupTimes.length})` : 'ADD PICKUP TIME'}
                      </span>
                      <button
                        type="button"
                        onClick={handleAddCorporatePickupTime}
                        className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#162232] hover:text-[#f0750f]"
                      >
                        <span className="w-4 h-4 rounded-full bg-[#162232] text-white flex items-center justify-center text-xs font-black leading-none">+</span>
                        <span>Add Time</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {corporatePickupTimes.map((time, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <div
                            onClick={() => {
                              setActiveEditingTimeIndex(idx);
                              setTimeModalOpen(true);
                            }}
                            className="flex-1 flex items-center justify-between p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition-all"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <svg className="w-3.5 h-3.5 text-slate-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                              </svg>
                              <div className="min-w-0">
                                <p className="text-[9.5px] font-bold text-slate-500 leading-tight">
                                  {idx === 0 ? 'Primary Pickup' : idx === 1 ? 'Evening / Return' : `Time ${idx + 1}`}
                                </p>
                                <p className="text-xs font-bold text-slate-900 leading-tight">{format12HourTime(time)}</p>
                              </div>
                            </div>
                            <span className="text-[10px] text-[#f0750f] font-bold uppercase ml-1">Change</span>
                          </div>
                          {corporatePickupTimes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCorporatePickupTime(idx)}
                              className="p-1 text-red-500 hover:text-red-700"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          ) : (
            (tripType === TripType.ROUND || tripType === TripType.PACKAGE || activeTab === 'ROUND' || activeTab === 'TOUR') && (
              <div className="space-y-1.5 mb-2">
                <div className="flex items-center gap-1.5 text-[#f0750f]">
                  <svg className="w-4 h-4 text-[#f0750f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span className="text-xs font-extrabold text-[#f0750f]">Return Schedule</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                    <div className={`p-2.5 rounded-2xl border transition-all ${
                      isReturnDatePassed
                        ? 'border-red-400 bg-red-50/80 ring-1 ring-red-400'
                        : 'border-slate-200 bg-slate-50/70 focus-within:bg-white'
                    }`}>
                      <div className="flex items-center justify-between mb-0.5">
                        <div className="flex items-center gap-1 text-black">
                          <svg className={`w-3.5 h-3.5 ${isReturnDatePassed ? 'text-red-600' : 'text-black'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <span className={`text-[11px] font-extrabold uppercase tracking-wider ${isReturnDatePassed ? 'text-red-700' : 'text-black'}`}>
                            RETURN DATE
                          </span>
                        </div>
                        {isReturnDatePassed && (
                          <span className="text-[10px] font-bold text-red-600 uppercase bg-red-100 px-1.5 py-0.5 rounded">Invalid</span>
                        )}
                      </div>
                      <input
                        type="date"
                        value={returnDate}
                        min={scheduledDate || todayStr}
                        onChange={(e) => setReturnDate(e.target.value)}
                        className={`w-full bg-transparent text-[15px] font-semibold focus:outline-none cursor-pointer ${
                          isReturnDatePassed ? 'text-red-700 font-bold' : (returnDate ? 'text-slate-900 font-semibold' : 'text-slate-400')
                        }`}
                      />
                      {isReturnDatePassed && (
                        <p className="text-[11px] font-bold text-red-600 mt-1 flex items-center gap-1 leading-tight animate-in fade-in duration-150">
                          <svg className="w-3.5 h-3.5 flex-shrink-0 text-red-600" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                          </svg>
                          <span>Return date cannot be before departure date.</span>
                        </p>
                      )}
                    </div>

                    <div
                      onClick={() => setReturnTimeModalOpen(true)}
                      className="p-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 hover:bg-white cursor-pointer focus-within:bg-white transition-all select-none"
                    >
                      <div className="flex items-center gap-1 text-black mb-0.5">
                        <svg className="w-3.5 h-3.5 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-black">
                          RETURN TIME
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className={`text-[15px] font-semibold truncate ${returnTime ? format12HourTime(returnTime) : 'Select Time'}`}>
                          {returnTime ? format12HourTime(returnTime) : 'Select Time'}
                        </span>
                        {returnTime && (
                          <span className="text-[11px] text-[#f0750f] font-bold uppercase ml-1 flex-shrink-0">
                            Change
                          </span>
                        )}
                      </div>
                    </div>
                </div>
              </div>
            )
          )}

          {/* Add Stop Button at Bottom (Hidden for Local Rental) */}
          {activeTab !== 'LOCAL' && (
            <div className="mb-0">
              <button
                type="button"
                onClick={handleAddStop}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl font-bold shadow-xs transition-all active:scale-95 ${
                  activeTab === 'CORPORATE' || activeTab === 'TOUR'
                    ? 'bg-[#162232] hover:bg-slate-800 text-white text-xs'
                    : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs'
                }`}
              >
                <span className={activeTab === 'CORPORATE' || activeTab === 'TOUR' ? 'text-white font-black' : 'text-[#f0750f] font-bold text-sm'}>+</span>
                <span>Add a Stop</span>
              </button>
            </div>
          )}

          {/* Centered Straddling Button */}
          <div className="absolute left-1/2 -translate-x-1/2 bottom-0 translate-y-1/2 z-20">
            <button
              type="button"
              onClick={() => handleBookYourRide()}
              className="py-2.5 px-8 rounded-xl font-black text-white bg-[#f0750f] hover:bg-[#ea580c] active:scale-[0.98] transition-all flex items-center justify-center gap-2 text-[14px] tracking-wider uppercase whitespace-nowrap shadow-md"
            >
              <span>{activeTab === 'TOUR' ? 'SELECT CAB & VIEW FARES' : 'BOOK YOUR RIDE'}</span>
              <span className="text-xl leading-none">→</span>
            </button>
          </div>
          </section>
        </div>

        {/* Bottom 5-Point Trust Strip */}
        <div className="relative z-10 bg-[#0b1d36] border-t border-white/10">
          <div className="max-w-6xl xl:max-w-7xl mx-auto px-4 md:px-6 py-3 md:py-3.5">
            <div className="grid grid-cols-5 gap-2 md:gap-4 items-center justify-items-center">
              <div className="flex items-center gap-2 lg:gap-2.5 text-white">
                <svg className="w-6 h-6 lg:w-7 lg:h-7 text-[#f0750f] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <circle cx="12" cy="9" r="5" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 9l1.8 1.8 3.2-3.3M8.5 13.5L7 21l5-2.5L17 21l-1.5-7.5" />
                </svg>
                <span className="text-[11px] lg:text-xs font-semibold leading-tight">
                  Verified<br />Chauffeurs
                </span>
              </div>

              <div className="flex items-center gap-2 lg:gap-2.5 text-white">
                <svg className="w-6 h-6 lg:w-7 lg:h-7 text-[#f0750f] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 11l1.5-4.5A2 2 0 018.4 5h7.2a2 2 0 011.9 1.5L19 11m-14 0h14m-14 0v6a1 1 0 001 1h1a1 1 0 001-1v-1h8v1a1 1 0 001 1h1a1 1 0 001-1v-6m-11.5 2.5h.01M16.5 13.5h.01" />
                </svg>
                <span className="text-[11px] lg:text-xs font-semibold leading-tight">
                  Well-Maintained<br />Fleet
                </span>
              </div>

              <div className="flex items-center gap-2 lg:gap-2.5 text-white">
                <svg className="w-6 h-6 lg:w-7 lg:h-7 text-[#f0750f] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 12l1.8 1.8 3.5-3.8" />
                </svg>
                <span className="text-[11px] lg:text-xs font-semibold leading-tight">
                  Safe &amp;<br />Hygienic
                </span>
              </div>

              <div className="flex items-center gap-2 lg:gap-2.5 text-white">
                <svg className="w-6 h-6 lg:w-7 lg:h-7 text-[#f0750f] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 8.5h5M9.5 11.5h4a1.5 1.5 0 000-3M11 11.5l3 4.5" />
                </svg>
                <span className="text-[11px] lg:text-xs font-semibold leading-tight">
                  Transparent<br />Pricing
                </span>
              </div>

              <div className="flex items-center gap-2 lg:gap-2.5 text-white">
                <svg className="w-6 h-6 lg:w-7 lg:h-7 text-[#f0750f] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 13v-2a8 8 0 0116 0v2" />
                  <rect x="3" y="13" width="3.5" height="5" rx="1.5" />
                  <rect x="17.5" y="13" width="3.5" height="5" rx="1.5" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 18a3 3 0 01-3 3h-3" />
                </svg>
                <span className="text-[11px] lg:text-xs font-semibold leading-tight">
                  Dedicated<br />Customer Support
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="max-w-6xl xl:max-w-7xl mx-auto px-2 sm:px-4 md:px-6 pt-1.5 sm:pt-3 md:pt-0 space-y-2.5 sm:space-y-4">

        {/* ======================================================== */}
        {/* MOBILE VIEW (Excluding Desktop): Clean One Way / Round   */}
        {/* ======================================================== */}
        <div className="md:hidden relative z-30 space-y-2.5 mb-9">
          {/* Clean Compact Mobile Booking Card (Tabs Arranged Inside the Same Box Card) */}
          <div className="relative bg-white rounded-2xl border border-slate-100 shadow-sm p-3 pb-8 space-y-2.5">
            {/* Top Tabs (ONE WAY vs ROUND TRIP or LOCAL RENTAL or CORPORATE) */}
            {activeTab === 'LOCAL' ? (
              <div className="flex items-center justify-between py-1.5 px-2 bg-orange-50/70 border border-orange-100 rounded-xl mb-0.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-[#f0750f] text-white flex items-center justify-center text-xs">
                    🕒
                  </span>
                  <div>
                    <p className="text-xs font-black text-slate-900 leading-tight">Local Rental</p>
                    <p className="text-[10px] text-slate-500 font-medium leading-tight">Hourly packages with included km</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleTabClick('ONEWAY')}
                  className="text-[11px] font-bold text-[#f0750f] hover:underline"
                >
                  Switch
                </button>
              </div>
            ) : activeTab === 'CORPORATE' ? (
              <div className="flex items-center justify-between py-1.5 px-2 bg-orange-50/70 border border-orange-100 rounded-xl mb-0.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-[#f0750f] text-white flex items-center justify-center text-xs">
                    💼
                  </span>
                  <div>
                    <p className="text-xs font-black text-slate-900 leading-tight">Corporate Travel</p>
                    <p className="text-[10px] text-slate-500 font-medium leading-tight">Business &amp; official travel</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleTabClick('ONEWAY')}
                  className="text-[11px] font-bold text-[#f0750f] hover:underline"
                >
                  Switch
                </button>
              </div>
            ) : activeTab === 'TOUR' ? (
              <div className="flex items-center justify-between py-1.5 px-2 bg-orange-50/70 border border-orange-100 rounded-xl mb-0.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-[#f0750f] text-white flex items-center justify-center text-xs">
                    🏢
                  </span>
                  <div>
                    <p className="text-xs font-black text-slate-900 leading-tight">Tour &amp; Pilgrimage</p>
                    <p className="text-[10px] text-slate-500 font-medium leading-tight">Family tours and pilgrimages</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleTabClick('ONEWAY')}
                  className="text-[11px] font-bold text-[#f0750f] hover:underline"
                >
                  Switch
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleTabClick('ONEWAY')}
                  className={`flex items-center gap-2 py-2 px-2.5 rounded-xl text-left transition-all ${
                    activeTab === 'ONEWAY'
                      ? 'bg-[#f0750f] text-white shadow-xs'
                      : 'bg-slate-50/80 hover:bg-slate-100 text-slate-700 border border-slate-200'
                  }`}
                >
                  <div className={`flex items-center justify-center flex-shrink-0 ${activeTab === 'ONEWAY' ? 'text-white' : 'text-slate-500'}`}>
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14M12 5l7 7-7 7" />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-extrabold uppercase leading-tight truncate">ONE WAY</p>
                    <p className={`text-[10px] font-medium leading-tight truncate ${activeTab === 'ONEWAY' ? 'text-white/85' : 'text-slate-400'}`}>Drop-off only</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleTabClick('ROUND')}
                  className={`flex items-center gap-2 py-2 px-2.5 rounded-xl text-left transition-all ${
                    activeTab === 'ROUND'
                      ? 'bg-[#f0750f] text-white shadow-xs'
                      : 'bg-slate-50/80 hover:bg-slate-100 text-slate-700 border border-slate-200'
                  }`}
                >
                  <div className={`flex items-center justify-center flex-shrink-0 ${activeTab === 'ROUND' ? 'text-white' : 'text-slate-500'}`}>
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 12a8 8 0 0 1 14.93-4M20 4v5h-5" />
                      <path d="M20 12a8 8 0 0 1-14.93 4M4 20v-5h5" />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-extrabold uppercase leading-tight truncate">ROUND TRIP</p>
                    <p className={`text-[10px] font-medium leading-tight truncate ${activeTab === 'ROUND' ? 'text-white/85' : 'text-slate-400'}`}>Return same cab</p>
                  </div>
                </button>
              </div>
            )}

            {/* Corporate Mode Selector: Book Once vs Daily Rides (Mobile) */}
            {activeTab === 'CORPORATE' && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setCorporateMode('ONCE')}
                  className={`py-1 px-2 rounded-xl border text-left transition-all flex items-center gap-1.5 cursor-pointer shadow-xs ${
                    corporateMode === 'ONCE'
                      ? 'border-2 border-slate-900 bg-[#eef2f6]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`w-3.5 h-3.5 rounded-md flex items-center justify-center border transition-all flex-shrink-0 ${
                      corporateMode === 'ONCE'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300'
                    }`}
                  >
                    {corporateMode === 'ONCE' && (
                      <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-bold text-slate-900 leading-tight">Book Once</p>
                    <p className="text-[9px] text-slate-500 font-medium mt-0.5 leading-tight">Single day ride</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCorporateMode('DAILY')}
                  className={`py-1 px-2 rounded-xl border text-left transition-all flex items-center gap-1.5 cursor-pointer shadow-xs ${
                    corporateMode === 'DAILY'
                      ? 'border-2 border-slate-900 bg-[#eef2f6]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`w-3.5 h-3.5 rounded-md flex items-center justify-center border transition-all flex-shrink-0 ${
                      corporateMode === 'DAILY'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300'
                    }`}
                  >
                    {corporateMode === 'DAILY' && (
                      <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-bold text-slate-900 leading-tight">Daily Rides</p>
                    <p className="text-[9px] text-slate-500 font-medium mt-0.5 leading-tight">Daily commute</p>
                  </div>
                </button>
              </div>
            )}

            {/* Pickup & Drop with Swap */}
            <div className="relative space-y-1.5">
              {/* Pickup */}
              <div ref={mobilePickupWrapperRef} className="relative">
                <div className="flex items-center gap-2 py-2 px-3 rounded-xl border border-slate-200 bg-slate-50/70 focus-within:bg-white">
                  <div className="text-emerald-500 flex-shrink-0">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                      <path fillRule="evenodd" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" clipRule="evenodd" />
                    </svg>
                  </div>
                  <div className="flex-1 min-w-0 pr-1">
                    <span className="block text-[10.5px] font-extrabold text-black uppercase tracking-wider leading-none mb-0.5">
                      PICKUP LOCATION
                    </span>
                    <input
                      type="text"
                      value={pickupAddress}
                      onChange={(e) => {
                        setPickupAddress(e.target.value);
                        setPickupQuery(e.target.value);
                        setShowPickupSuggestions(true);
                      }}
                      onFocus={() => {
                        if (filteredPickupLocations.length > 0) {
                          setShowPickupSuggestions(true);
                        }
                      }}
                      placeholder="Enter pickup location"
                      className="w-full bg-transparent text-sm font-semibold text-slate-900 focus:outline-none truncate placeholder:text-slate-400 leading-tight"
                    />
                  </div>
                </div>

                {showPickupSuggestions && filteredPickupLocations.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-xl shadow-2xl border border-slate-100 z-50 overflow-hidden divide-y divide-slate-50 max-h-56 overflow-y-auto">
                    {filteredPickupLocations.map((loc) => (
                      <button
                        key={loc.label}
                        type="button"
                        onClick={() => handleSelectPickup(loc)}
                        className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center gap-2 transition-colors"
                      >
                        <svg className="w-4 h-4 text-emerald-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                        </svg>
                        <div className="truncate">
                          <p className="text-xs font-semibold text-slate-900 truncate">{loc.label}</p>
                          {loc.sublabel && <p className="text-[10px] text-slate-400 truncate">{loc.sublabel}</p>}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Floating Swap Button & Drop (Hidden for Local Rental) */}
              {activeTab !== 'LOCAL' && (
                <>
                  <div className="absolute right-2 top-[50%] -translate-y-1/2 z-20">
                    <button
                      type="button"
                      onClick={handleSwapLocations}
                      className="w-7 h-7 rounded-full bg-white hover:bg-slate-50 border border-slate-200 shadow-md flex items-center justify-center text-slate-600 hover:text-[#f0750f] active:scale-95 transition-all"
                      title="Swap"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
                      </svg>
                    </button>
                  </div>

                  {/* Drop */}
                  <div ref={mobileDropWrapperRef} className="relative">
                    <div className="flex items-center gap-2 py-2 px-3 rounded-xl border border-slate-200 bg-slate-50/70 focus-within:bg-white">
                      <div className="text-red-500 flex-shrink-0">
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                          <path fillRule="evenodd" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" clipRule="evenodd" />
                        </svg>
                      </div>
                      <div className="flex-1 min-w-0 pr-1">
                        <span className="block text-[10.5px] font-extrabold text-black uppercase tracking-wider leading-none mb-0.5">
                          {activeTab === 'CORPORATE' || activeTab === 'TOUR' ? 'DESTINATION DROP' : 'DROP LOCATION'}
                        </span>
                        <input
                          type="text"
                          value={dropAddress}
                          onChange={(e) => {
                            setDropAddress(e.target.value);
                            setDropQuery(e.target.value);
                            setShowDropSuggestions(true);
                          }}
                          onFocus={() => {
                            if (filteredDropLocations.length > 0) {
                              setShowDropSuggestions(true);
                            }
                          }}
                          placeholder={activeTab === 'CORPORATE' || activeTab === 'TOUR' ? 'Enter destination drop' : 'Enter drop location'}
                          className="w-full bg-transparent text-sm font-semibold text-slate-900 focus:outline-none truncate placeholder:text-slate-400 leading-tight"
                        />
                      </div>
                    </div>

                    {showDropSuggestions && filteredDropLocations.length > 0 && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-xl shadow-2xl border border-slate-100 z-50 overflow-hidden divide-y divide-slate-50 max-h-56 overflow-y-auto">
                        {filteredDropLocations.map((loc) => (
                          <button
                            key={loc.label}
                            type="button"
                            onClick={() => handleSelectDrop(loc)}
                            className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center gap-2 transition-colors"
                          >
                            <svg className="w-4 h-4 text-red-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                            </svg>
                            <div className="truncate">
                              <p className="text-xs font-semibold text-slate-900 truncate">{loc.label}</p>
                              {loc.sublabel && <p className="text-[10px] text-slate-400 truncate">{loc.sublabel}</p>}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* RENTAL DURATION & DISTANCE (Only for Local Rental - Matching Customer App) */}
            {activeTab === 'LOCAL' && (
              <div className="space-y-1">
                <span className="block text-[10.5px] font-extrabold text-black uppercase tracking-wider leading-none">
                  RENTAL DURATION &amp; DISTANCE
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: '4_40', hours: 4, km: 40, label: '4 Hours', sublabel: '40 km included' },
                    { id: '8_80', hours: 8, km: 80, label: '8 Hours', sublabel: '80 km included' },
                    { id: '12_120', hours: 12, km: 120, label: '12 Hours', sublabel: '120 km included' },
                  ].map((pkg) => {
                    const isSelected = localPackage === pkg.id;
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => setLocalPackage(pkg.id as any)}
                        className={`py-2 px-1 rounded-xl text-center transition-all cursor-pointer border ${
                          isSelected
                            ? 'bg-[#eef2f6] border-2 border-slate-900 shadow-xs'
                            : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <p className={`text-xs font-extrabold leading-tight ${isSelected ? 'text-slate-900' : 'text-slate-800'}`}>
                          {pkg.label}
                        </p>
                        <p className={`text-[10px] font-medium mt-0.5 leading-tight ${isSelected ? 'text-slate-600' : 'text-slate-400'}`}>
                          {pkg.sublabel}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Add a Stop (Hidden for Local Rental) */}
            {activeTab !== 'LOCAL' && (
              <div>
                <button
                  type="button"
                  onClick={handleAddStop}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold shadow-xs transition-all ${
                    activeTab === 'CORPORATE' || activeTab === 'TOUR'
                      ? 'bg-[#162232] text-white hover:bg-slate-800 border border-slate-900'
                      : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className={activeTab === 'CORPORATE' || activeTab === 'TOUR' ? 'text-white font-bold text-xs' : 'text-[#f0750f] font-bold text-xs'}>+</span> Add a Stop
                </button>
              </div>
            )}

            {/* Stops list if any (Hidden for Local Rental) */}
            {activeTab !== 'LOCAL' && stops.map((stop, index) => (
              <div key={stop.id} data-stop-wrapper className="relative">
                <div className="flex items-center gap-1.5 p-1.5 rounded-lg bg-orange-50 border border-orange-100 text-xs focus-within:bg-white focus-within:border-orange-300 transition-colors">
                  <span className="font-bold text-[#f0750f] text-[11px] flex-shrink-0">{index + 1}. Stop:</span>
                  <input
                    type="text"
                    value={stop.address}
                    autoFocus={activeStopId === stop.id}
                    onFocus={() => {
                      setActiveStopId(stop.id);
                      setStopQuery(stop.address);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setStops((prev) => prev.map((s) => (s.id === stop.id ? { ...s, address: val } : s)));
                      setStopQuery(val);
                      setActiveStopId(stop.id);
                    }}
                    placeholder="Enter stop location"
                    className="flex-1 min-w-0 bg-transparent text-slate-800 text-xs focus:outline-none placeholder:text-slate-400"
                  />
                  <button type="button" onClick={() => handleRemoveStop(stop.id)} className="text-red-500 font-bold ml-1 text-xs flex-shrink-0">✕</button>
                </div>

                {activeStopId === stop.id && filteredStopLocations.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-xl shadow-2xl border border-slate-100 z-50 overflow-hidden divide-y divide-slate-50 max-h-56 overflow-y-auto">
                    {filteredStopLocations.map((loc) => (
                      <button
                        key={loc.label}
                        type="button"
                        onClick={() => handleSelectStopLocation(stop.id, loc)}
                        className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center gap-2 transition-colors"
                      >
                        <svg className="w-4 h-4 text-[#f0750f] flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                        </svg>
                        <div className="truncate">
                          <p className="text-xs font-semibold text-slate-900 truncate">{loc.label}</p>
                          {loc.sublabel && <p className="text-[10px] text-slate-400 truncate">{loc.sublabel}</p>}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {/* Corporate Daily Rides Schedule (Mobile) */}
            {activeTab === 'CORPORATE' && corporateMode === 'DAILY' && (
              <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[#f0750f]">
                  <svg className="w-4 h-4 text-[#f0750f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span className="text-xs font-extrabold text-[#f0750f]">Daily Rides Schedule</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2 rounded-xl border border-slate-200 bg-white">
                    <span className="block text-[10px] font-extrabold text-black uppercase tracking-wider leading-none mb-1">
                      FROM DATE
                    </span>
                    <input
                      type="date"
                      value={corporateStartDate}
                      min={new Date().toISOString().split('T')[0]}
                      onChange={(e) => setCorporateStartDate(e.target.value)}
                      className="w-full bg-transparent text-xs font-bold text-slate-900 focus:outline-none cursor-pointer"
                    />
                  </div>

                  <div className="p-2 rounded-xl border border-slate-200 bg-white">
                    <span className="block text-[10px] font-extrabold text-black uppercase tracking-wider leading-none mb-1">
                      TO DATE
                    </span>
                    <input
                      type="date"
                      value={corporateEndDate}
                      min={corporateStartDate}
                      onChange={(e) => setCorporateEndDate(e.target.value)}
                      className="w-full bg-transparent text-xs font-bold text-slate-900 focus:outline-none cursor-pointer"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider leading-none">
                      Included Dates ({corporateActiveDatesCount})
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleExcludeWeekends}
                      className="text-[10px] font-bold text-[#f0750f] hover:underline"
                    >
                      {corporateHasWeekendExcluded ? 'Include Weekends' : 'Exclude Weekends'}
                    </button>
                  </div>

                  <div className="grid grid-cols-7 gap-1 max-h-36 overflow-y-auto pr-0.5">
                    {corporateDatesList.map((item, idx) => {
                      const isExcluded = corporateExcludedDates.includes(item.formatted);
                      return (
                        <button
                          key={item.formatted}
                          type="button"
                          onClick={() => handleToggleExcludeCorporateDate(item.formatted)}
                          className={`py-1 px-0.5 rounded-lg border text-center transition-all cursor-pointer ${
                            idx === 0 ? getColStartClass(item.monColIndex) : ''
                          } ${
                            isExcluded
                              ? 'bg-slate-100/70 border-slate-200 text-slate-400 opacity-60'
                              : 'bg-white border-slate-900/40 text-slate-900 shadow-2xs'
                          }`}
                        >
                          <p className="text-[8px] font-bold uppercase leading-none">{item.dayName}</p>
                          <p className="text-[11px] font-black my-0.5 leading-none">{item.dayNum}</p>
                          <span className={`inline-block text-[7px] font-extrabold px-0.5 py-0.2 rounded leading-tight ${isExcluded ? 'bg-slate-200 text-slate-600' : 'bg-emerald-100 text-emerald-800'}`}>
                            {isExcluded ? 'Skip' : 'Ride'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider leading-none">
                      DAILY PICKUP TIMES ({corporatePickupTimes.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddCorporatePickupTime}
                      className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-[#162232] hover:text-[#f0750f]"
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-[#162232] text-white flex items-center justify-center text-[10px] font-black leading-none">+</span>
                      <span>Add Time</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {corporatePickupTimes.map((time, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <div
                          onClick={() => {
                            setActiveEditingTimeIndex(idx);
                            setTimeModalOpen(true);
                          }}
                          className="flex-1 flex items-center justify-between p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition-all"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <svg className="w-3.5 h-3.5 text-slate-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <div className="min-w-0">
                              <p className="text-[9px] font-bold text-slate-500 leading-tight">
                                {idx === 0 ? 'Primary Pickup' : idx === 1 ? 'Evening / Return Pickup' : `Pickup Time ${idx + 1}`}
                              </p>
                              <p className="text-xs font-bold text-slate-900 leading-tight">{format12HourTime(time)}</p>
                            </div>
                          </div>
                          <span className="text-[10px] text-[#f0750f] font-bold uppercase ml-1">Change</span>
                        </div>
                        {corporatePickupTimes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCorporatePickupTime(idx)}
                            className="p-1.5 text-red-500 hover:text-red-700"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Corporate Book Once Schedule (Mobile) */}
            {activeTab === 'CORPORATE' && corporateMode === 'ONCE' && (
              <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center gap-1.5 text-[#f0750f]">
                  <svg className="w-4 h-4 text-[#f0750f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span className="text-xs font-extrabold text-[#f0750f]">Schedule</span>
                </div>

                <div className={`p-2 rounded-xl border transition-all ${
                  isTripDatePassed
                    ? 'border-red-400 bg-red-50/80 ring-1 ring-red-400'
                    : 'border-slate-200 bg-white'
                }`}>
                  <div className="flex items-center justify-between mb-0.5">
                    <div className="flex items-center gap-1 text-black">
                      <svg className={`w-3.5 h-3.5 ${isTripDatePassed ? 'text-red-600' : 'text-black'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      <span className={`text-[10.5px] font-extrabold uppercase tracking-wider ${isTripDatePassed ? 'text-red-700' : 'text-black'}`}>PICKUP DATE</span>
                    </div>
                    {isTripDatePassed && (
                      <span className="text-[9px] font-bold text-red-600 uppercase bg-red-100 px-1 py-0.2 rounded">Passed</span>
                    )}
                  </div>
                  <input
                    type="date"
                    value={scheduledDate}
                    min={todayStr}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className={`w-full bg-transparent text-sm font-semibold focus:outline-none cursor-pointer leading-tight ${
                      isTripDatePassed ? 'text-red-700 font-bold' : (scheduledDate ? 'text-slate-900 font-semibold' : 'text-slate-400')
                    }`}
                  />
                  {isTripDatePassed && (
                    <p className="text-[10px] font-bold text-red-600 mt-1 flex items-center gap-1 leading-tight animate-in fade-in duration-150">
                      <svg className="w-3 h-3 flex-shrink-0 text-red-600" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                      </svg>
                      <span>Date has crossed. Please change the date.</span>
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider leading-none">
                      {corporatePickupTimes.length > 1 ? `PICKUP TIMES (${corporatePickupTimes.length})` : 'ADD PICKUP TIME'}
                    </span>
                    <button
                      type="button"
                      onClick={handleAddCorporatePickupTime}
                      className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-[#162232] hover:text-[#f0750f]"
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-[#162232] text-white flex items-center justify-center text-[10px] font-black leading-none">+</span>
                      <span>Add Time</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {corporatePickupTimes.map((time, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <div
                          onClick={() => {
                            setActiveEditingTimeIndex(idx);
                            setTimeModalOpen(true);
                          }}
                          className="flex-1 flex items-center justify-between p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition-all"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <svg className="w-3.5 h-3.5 text-slate-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <div className="min-w-0">
                              <p className="text-[9px] font-bold text-slate-500 leading-tight">
                                {idx === 0 ? 'Primary Pickup' : idx === 1 ? 'Evening / Return Pickup' : `Time ${idx + 1}`}
                              </p>
                              <p className="text-xs font-bold text-slate-900 leading-tight">{format12HourTime(time)}</p>
                            </div>
                          </div>
                          <span className="text-[10px] text-[#f0750f] font-bold uppercase ml-1">Change</span>
                        </div>
                        {corporatePickupTimes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCorporatePickupTime(idx)}
                            className="p-1.5 text-red-500 hover:text-red-700"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Trip Schedule Header (for Local Rental, Round Trip, or Tour) */}
            {(activeTab === 'LOCAL' || activeTab === 'ROUND' || activeTab === 'TOUR') && (
              <div className="flex items-center gap-1.5 text-[#f0750f] pt-0.5">
                <svg className="w-3.5 h-3.5 text-[#f0750f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <span className="text-xs font-extrabold text-[#f0750f]">Trip Schedule</span>
              </div>
            )}

            {/* Dates & Times (for Non-Corporate) */}
            {activeTab !== 'CORPORATE' && (
              <div className="grid grid-cols-2 gap-2">
                <div className={`py-2 px-2.5 rounded-xl border transition-all ${
                  isTripDatePassed
                    ? 'border-red-400 bg-red-50/80 ring-1 ring-red-400'
                    : 'border-slate-200 bg-slate-50/70'
                }`}>
                  <div className="flex items-center justify-between mb-0.5">
                    <div className="flex items-center gap-1 text-black">
                      <svg className={`w-3.5 h-3.5 ${isTripDatePassed ? 'text-red-600' : 'text-black'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      <span className={`text-[10.5px] font-extrabold uppercase tracking-wider ${isTripDatePassed ? 'text-red-700' : 'text-black'}`}>
                        {activeTab === 'TOUR' || activeTab === 'ROUND' ? 'DEPARTURE DATE' : activeTab === 'LOCAL' ? 'PICKUP DATE' : 'TRIP START DATE'}
                      </span>
                    </div>
                    {isTripDatePassed && (
                      <span className="text-[9px] font-bold text-red-600 uppercase bg-red-100 px-1 py-0.2 rounded">Passed</span>
                    )}
                  </div>
                  <input
                    type="date"
                    value={scheduledDate}
                    min={todayStr}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className={`w-full bg-transparent text-sm font-semibold focus:outline-none cursor-pointer leading-tight ${
                      isTripDatePassed ? 'text-red-700 font-bold' : (scheduledDate ? 'text-slate-900 font-semibold' : 'text-slate-400')
                    }`}
                  />
                  {isTripDatePassed && (
                    <p className="text-[10px] font-bold text-red-600 mt-1 flex items-center gap-1 leading-tight animate-in fade-in duration-150">
                      <svg className="w-3 h-3 flex-shrink-0 text-red-600" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                      </svg>
                      <span>Date has crossed. Please change the date.</span>
                    </p>
                  )}
                </div>

                <div
                  onClick={() => setTimeModalOpen(true)}
                  className="py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white cursor-pointer select-none"
                >
                  <div className="flex items-center gap-1 text-black mb-0.5">
                    <svg className="w-3.5 h-3.5 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-black">
                      {activeTab === 'TOUR' || activeTab === 'ROUND' ? 'DEPARTURE TIME' : 'PICKUP TIME'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={`text-sm font-semibold truncate ${scheduledTime ? 'text-slate-900' : 'text-slate-400'}`}>
                      {scheduledTime ? format12HourTime(scheduledTime) : 'Select Time'}
                    </span>
                    {scheduledTime && (
                      <span className="text-[10px] text-[#f0750f] font-bold uppercase ml-1 flex-shrink-0">
                        Change
                      </span>
                    )}
                  </div>
                </div>

                {(activeTab === 'ROUND' || activeTab === 'TOUR' || tripType === TripType.ROUND || tripType === TripType.PACKAGE) && (
                  <>
                    <div className={`py-2 px-2.5 rounded-xl border transition-all ${
                      isReturnDatePassed
                        ? 'border-red-400 bg-red-50/80 ring-1 ring-red-400'
                        : 'border-slate-200 bg-slate-50/70'
                    }`}>
                      <div className="flex items-center justify-between mb-0.5">
                        <div className="flex items-center gap-1 text-black">
                          <svg className={`w-3.5 h-3.5 ${isReturnDatePassed ? 'text-red-600' : 'text-black'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <span className={`text-[10.5px] font-extrabold uppercase tracking-wider ${isReturnDatePassed ? 'text-red-700' : 'text-black'}`}>
                            RETURN DATE
                          </span>
                        </div>
                        {isReturnDatePassed && (
                          <span className="text-[9px] font-bold text-red-600 uppercase bg-red-100 px-1 py-0.2 rounded">Invalid</span>
                        )}
                      </div>
                      <input
                        type="date"
                        value={returnDate}
                        min={scheduledDate || todayStr}
                        onChange={(e) => setReturnDate(e.target.value)}
                        className={`w-full bg-transparent text-sm font-semibold focus:outline-none cursor-pointer leading-tight ${
                          isReturnDatePassed ? 'text-red-700 font-bold' : (returnDate ? 'text-slate-900 font-semibold' : 'text-slate-400')
                        }`}
                      />
                      {isReturnDatePassed && (
                        <p className="text-[10px] font-bold text-red-600 mt-1 flex items-center gap-1 leading-tight animate-in fade-in duration-150">
                          <svg className="w-3 h-3 flex-shrink-0 text-red-600" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                          </svg>
                          <span>Return date cannot be before departure date.</span>
                        </p>
                      )}
                    </div>

                    <div
                      onClick={() => setReturnTimeModalOpen(true)}
                      className="py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-1 text-black mb-0.5">
                        <svg className="w-3.5 h-3.5 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-black">
                          RETURN TIME
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className={`text-sm font-semibold truncate ${returnTime ? format12HourTime(returnTime) : 'Select Time'}`}>
                          {returnTime ? format12HourTime(returnTime) : 'Select Time'}
                        </span>
                        {returnTime && (
                          <span className="text-[10px] text-[#f0750f] font-bold uppercase ml-1 flex-shrink-0">
                            Change
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Centered Straddling Button */}
            <div className="absolute left-1/2 -translate-x-1/2 bottom-0 translate-y-1/2 z-20">
              <button
                type="button"
                onClick={() => handleBookYourRide()}
                className="py-2.5 px-8 rounded-xl font-black text-white bg-[#f0750f] hover:bg-[#ea580c] active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 text-sm tracking-wider uppercase whitespace-nowrap shadow-md"
              >
                <span>{activeTab === 'TOUR' ? 'SELECT CAB & VIEW FARES' : 'BOOK YOUR RIDE'}</span>
                <span className="text-base leading-none">→</span>
              </button>
            </div>
          </div>
        </div>

        {/* 4-Card Quick Category Grid (Mobile Only - Navigates to Dedicated Pages) */}
        <section className="grid grid-cols-4 gap-2 sm:gap-2.5 md:hidden pt-6 pb-1">
          {SERVICE_CATEGORIES.map((cat) => (
            <Link
              key={cat.id}
              href={`/${cat.id.toLowerCase()}`}
              className="bg-white hover:bg-slate-50 active:scale-95 transition-all pt-3 pb-2 px-1 sm:pt-3.5 sm:pb-2.5 sm:px-2 rounded-xl border border-slate-100 shadow-sm flex flex-col items-center justify-center text-center group"
            >
              <div className="flex items-center justify-center mb-1">
                {cat.icon}
              </div>
              <span className="text-[11px] sm:text-xs font-bold leading-tight text-slate-800">
                {cat.title}
              </span>
            </Link>
          ))}
        </section>

        {/* App Store, Google & Play Store Reviews Banner (Matching Reference Image) */}
        <div className="w-full mt-4 mb-2 sm:mt-6 sm:mb-2.5">
          <AppRatingsBanner />
        </div>

        {/* Mobile View (Excluding Desktop): Single Banner Slider */}
        <div className="md:hidden">
          <PromoBannerSlider onSelectCategory={handleCategorySelect} />
        </div>

        {/* Desktop & Tablet View (Excluding Mobile): 2 in a Row (Left: Slider, Right: Ratings Section) */}
        <section className="hidden md:grid md:grid-cols-[1.3fr_1fr] lg:grid-cols-[1.5fr_0.9fr] gap-3 md:gap-3.5 lg:gap-5 items-center mt-3 sm:mt-4">
          <div className="w-full">
            <PromoBannerSlider onSelectCategory={handleCategorySelect} className="w-full" />
          </div>
          <CustomerRatingsCard />
        </section>

        {/* 24/7 Help & Support Card (Matching Screenshot) */}
        <section className="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 border border-slate-100 shadow-sm flex items-center justify-between">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="text-emerald-600 flex items-center justify-center flex-shrink-0">
              <svg className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-600" viewBox="0 0 24 24" fill="currentColor">
                <path d="M20 15.5c-1.25 0-2.45-.2-3.57-.57a1.02 1.02 0 0 0-1.02.24l-2.2 2.2a15.045 15.045 0 0 1-6.59-6.59l2.2-2.21a.96.96 0 0 0 .25-1A11.36 11.36 0 0 1 8.5 4c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1 0 9.39 7.61 17 17 17 .55 0 1-.45 1-1v-3.5c0-.55-.45-1-1-1z" />
              </svg>
            </div>
            <div>
              <h4 className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
                24/7 Help & Support
              </h4>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Need assistance with your ride?
              </p>
            </div>
          </div>
          <a
            href="tel:+919481086058"
            className="bg-[#162232] hover:bg-slate-800 text-white text-xs sm:text-sm font-bold px-3 py-1.5 sm:px-4 sm:py-2.5 rounded-lg sm:rounded-xl transition-all shadow-sm flex items-center gap-1 flex-shrink-0"
          >
            Get Help &gt;
          </a>
        </section>


      </main>



      {/* OpenStreetMap Interactive Modal */}
      <LocationPickerModal
        isOpen={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
        targetType={locationModalTarget === 'PICKUP' ? 'PICKUP' : locationModalTarget === 'DROP' ? 'DROP' : 'STOP'}
        selectedAddress={locationModalTarget === 'PICKUP' ? pickupAddress : dropAddress}
        onSelectLocation={handleSelectLocation}
        title={
          locationModalTarget === 'PICKUP'
            ? 'Select Pickup Location'
            : locationModalTarget === 'DROP'
            ? 'Select Destination Location'
            : 'Select Stop Location'
        }
      />

      {/* Web Auth Modal */}
      <WebAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />

      {/* Driver App Download Modal */}
      <DriverAppModal
        isOpen={driverModalOpen}
        onClose={() => setDriverModalOpen(false)}
      />

      {/* 12-Hour Time Picker Modal (Pickup) */}
      <TimePickerModal
        isOpen={timeModalOpen}
        onClose={() => {
          setTimeModalOpen(false);
          setActiveEditingTimeIndex(null);
        }}
        onSelectTime={(t) => {
          if (activeTab === 'CORPORATE' && activeEditingTimeIndex !== null) {
            setCorporatePickupTimes((prev) =>
              prev.map((time, i) => (i === activeEditingTimeIndex ? t : time))
            );
          } else {
            setScheduledTime(t);
            setCorporatePickupTimes((prev) => (prev.length > 0 ? [t, ...prev.slice(1)] : [t]));
          }
          setTimeModalOpen(false);
          setActiveEditingTimeIndex(null);
        }}
        currentTime={
          activeTab === 'CORPORATE' && activeEditingTimeIndex !== null && corporatePickupTimes[activeEditingTimeIndex]
            ? corporatePickupTimes[activeEditingTimeIndex]
            : scheduledTime || '09:00'
        }
        title="Select Pickup Time"
      />

      {/* 12-Hour Time Picker Modal (Return) */}
      <TimePickerModal
        isOpen={returnTimeModalOpen}
        onClose={() => setReturnTimeModalOpen(false)}
        onSelectTime={(t) => setReturnTime(t)}
        currentTime={returnTime}
        title="Select Return Time"
      />

      {/* Local Rental Switched Modal */}
      <LocalSwitchModal
        isOpen={localSwitchModalOpen}
        onConfirm={handleConfirmLocalSwitch}
      />
    </div>
  );
}
