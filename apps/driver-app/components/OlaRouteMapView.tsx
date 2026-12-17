import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Linking,
  Platform,
  Modal,
  TextInput,
  FlatList,
  SafeAreaView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Location from 'expo-location';
import {
  getOlaDirections,
  searchOlaPlaces,
  geocodeOlaAddress,
  snapToRoadOla,
  OLA_MAPS_API_KEY,
  PlaceLocation,
} from '../lib/olaMaps';
import {
  OlaNativeMapView,
  isNativeOlaMapAvailable,
  isNativeOlaNavigationAvailable,
  startNativeOlaNavigation,
  decodePolyline,
} from './OlaNativeMapView';

interface OlaRouteMapViewProps {
  driverLocation?: { lat: number; lng: number } | null;
  destinationLocation?: { lat: number; lng: number } | null;
  destinationAddress?: string;
  isPickup?: boolean;
  isLocalTrip?: boolean;
  height?: number;
  fillHeight?: boolean;
  borderRadius?: number;
  viaStops?: string[];
  topControlsOffset?: number;
  bottomControlsOffset?: number;
  onOpenNavigation?: () => void;
}

export function OlaRouteMapView({
  driverLocation,
  destinationLocation,
  destinationAddress = 'Mangaluru Airport (IXE)',
  isPickup = true,
  isLocalTrip = false,
  height = 230,
  fillHeight = false,
  borderRadius = 20,
  viaStops = [],
  topControlsOffset = 12,
  bottomControlsOffset = 12,
  onOpenNavigation,
}: OlaRouteMapViewProps) {
  const { t } = useTranslation();
  const [routeInfo, setRouteInfo] = useState<{
    distanceKm: number;
    durationMinutes: number;
    polyline?: string;
  } | null>(null);

  const [liveGps, setLiveGps] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let watchSub: Location.LocationSubscription | null = null;
    (async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status !== 'granted') return;

        const initial = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        if (!cancelled && initial?.coords) {
          const { latitude: lat, longitude: lng } = initial.coords;
          setLiveGps({ lat, lng });
        }

        if (!cancelled) {
          watchSub = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.High,
              timeInterval: 2000,
              distanceInterval: 3,
            },
            (loc) => {
              if (cancelled || !loc?.coords) return;
              const { latitude: lat, longitude: lng, accuracy } = loc.coords;
              if (accuracy != null && accuracy > 1000) return;
              setLiveGps((prev) => {
                if (prev && Math.abs(prev.lat - lat) < 0.00002 && Math.abs(prev.lng - lng) < 0.00002) {
                  return prev;
                }
                return { lat, lng };
              });
            }
          );
        }
      } catch {
        // Fallback to passed driverLocation / native Ola SDK location
      }
    })();
    return () => {
      cancelled = true;
      if (watchSub) {
        watchSub.remove();
      }
    };
  }, []);

  const recentTrailRef = React.useRef<Array<{ lat: number; lng: number }>>([]);

  useEffect(() => {
    if (!driverLocation?.lat || !driverLocation?.lng) return;
    const { lat, lng } = driverLocation;
    const trail = recentTrailRef.current;
    const last = trail[trail.length - 1];
    if (last && Math.abs(last.lat - lat) < 0.00003 && Math.abs(last.lng - lng) < 0.00003) {
      return;
    }

    let cancelled = false;
    setLiveGps({ lat, lng });
    trail.push({ lat, lng });
    if (trail.length > 4) trail.shift();

    snapToRoadOla(trail, false).then((snapped) => {
      if (!cancelled && snapped && snapped.length > 0) {
        const latest = snapped[snapped.length - 1];
        if (Math.abs(latest.lat - lat) > 0.0004 || Math.abs(latest.lng - lng) > 0.0004) {
          return;
        }
        setLiveGps((prev) => {
          if (
            prev &&
            Math.abs(prev.lat - latest.lat) < 0.00002 &&
            Math.abs(prev.lng - latest.lng) < 0.00002
          ) {
            return prev;
          }
          return { lat: latest.lat, lng: latest.lng };
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [driverLocation?.lat, driverLocation?.lng]);

  // Prefer live device GPS, else passed driverLocation, else Mangaluru fallback
  const dLat = liveGps?.lat ?? driverLocation?.lat ?? 12.9141;
  const dLng = liveGps?.lng ?? driverLocation?.lng ?? 74.8560;
  const baseDestLat = destinationLocation?.lat ?? 12.9614;
  const baseDestLng = destinationLocation?.lng ?? 74.8900;

  const [fullScreenOpen, setFullScreenOpen] = useState(false);
  const [recenterSeq, setRecenterSeq] = useState(0);
  const [focusDestSeq, setFocusDestSeq] = useState(0);
  const [focusStopIndex, setFocusStopIndex] = useState(-1);
  const [focusStopSeq, setFocusStopSeq] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(isLocalTrip ? '' : destinationAddress || '');
  const [searchActive, setSearchActive] = useState(false);
  const [addingStopMode, setAddingStopMode] = useState(false);
  const [searchResults, setSearchResults] = useState<PlaceLocation[]>([]);
  const [customDest, setCustomDest] = useState<{ lat: number; lng: number; address: string } | null>(null);
  const [stopWaypoints, setStopWaypoints] = useState<Array<{ label: string; lat: number; lng: number; custIdx: number }>>([]);
  const [removedViaStops, setRemovedViaStops] = useState<number[]>([]);
  const [customStopsOverride, setCustomStopsOverride] = useState<Array<{ label: string; lat: number; lng: number }> | null>(null);
  const [addedStops, setAddedStops] = useState<Array<{ label: string; lat: number; lng: number }>>([]);
  const [multiStopModalOpen, setMultiStopModalOpen] = useState(false);
  const [stopDrafts, setStopDrafts] = useState<Array<{ text: string; lat?: number; lng?: number }>>([{ text: '' }]);
  const [destDraft, setDestDraft] = useState<{ text: string; lat?: number; lng?: number }>({ text: '' });
  const [activeDraftIdx, setActiveDraftIdx] = useState<number | null>(null);
  const [draftSuggestions, setDraftSuggestions] = useState<PlaceLocation[]>([]);
  const [pickingStopIdxForMap, setPickingStopIdxForMap] = useState<number | null>(null);
  const [dropdownTop, setDropdownTop] = useState<number>(110);
  const backdropRef = useRef<View>(null);
  const draftRowRefs = useRef<Record<number, View | null>>({});
  const destRowRef = useRef<View>(null);

  const measureActiveRow = useCallback((idx: number | null) => {
    if (idx === null) return;
    const targetNode = idx === -1 ? destRowRef.current : draftRowRefs.current[idx];
    if (!targetNode || !backdropRef.current) return;
    backdropRef.current.measureInWindow((_bx: number, by: number) => {
      targetNode.measureInWindow((_rx: number, ry: number, _rw: number, rh: number) => {
        if (typeof ry === 'number' && typeof rh === 'number' && rh > 0) {
          setDropdownTop(Math.max(56, ry - by + rh + 2));
        }
      });
    });
  }, []);

  useEffect(() => {
    if (activeDraftIdx !== null && draftSuggestions.length > 0) {
      measureActiveRow(activeDraftIdx);
    }
  }, [activeDraftIdx, draftSuggestions.length, measureActiveRow]);

  useEffect(() => {
    if (activeDraftIdx === null || !multiStopModalOpen) {
      setDraftSuggestions([]);
      return;
    }
    const q = (
      activeDraftIdx === -1
        ? destDraft.text
        : stopDrafts[activeDraftIdx]?.text || ''
    ).trim();
    if (q.length < 2) {
      setDraftSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      const results = await searchOlaPlaces(q, { lat: dLat, lng: dLng });
      setDraftSuggestions(results);
    }, 300);
    return () => clearTimeout(timer);
  }, [stopDrafts, destDraft, activeDraftIdx, multiStopModalOpen, dLat, dLng]);

  const openMultiStopModal = () => {
    const currentStops = displayStops.map((s, idx) => {
      const wp = allStopWaypoints[idx];
      return { text: s.label, lat: wp?.lat, lng: wp?.lng };
    });
    setStopDrafts(currentStops.length > 0 ? currentStops : [{ text: '' }]);
    setDestDraft({
      text: activeDestAddress || '',
      lat: destLat,
      lng: destLng,
    });
    setActiveDraftIdx(null);
    setDraftSuggestions([]);
    setMultiStopModalOpen(true);
  };

  const handleApplyMultiStops = async () => {
    const resolved: Array<{ label: string; lat: number; lng: number }> = [];
    for (const draft of stopDrafts) {
      const label = draft.text.trim();
      if (!label) continue;
      if (typeof draft.lat === 'number' && typeof draft.lng === 'number' && draft.lat !== 0 && draft.lng !== 0) {
        resolved.push({ label, lat: draft.lat, lng: draft.lng });
      } else {
        const geo = await geocodeOlaAddress(label);
        if (geo) {
          resolved.push({ label, lat: geo.lat, lng: geo.lng });
        }
      }
    }

    const finalDestLabel = destDraft.text.trim();
    if (finalDestLabel && finalDestLabel !== activeDestAddress) {
      let fLat = destDraft.lat;
      let fLng = destDraft.lng;
      if (typeof fLat !== 'number' || typeof fLng !== 'number' || fLat === 0 || fLng === 0) {
        const geo = await geocodeOlaAddress(finalDestLabel);
        if (geo) {
          fLat = geo.lat;
          fLng = geo.lng;
        }
      }
      if (typeof fLat === 'number' && typeof fLng === 'number' && fLat !== 0 && fLng !== 0) {
        setCustomDest({ address: finalDestLabel, lat: fLat, lng: fLng });
        setSearchQuery(finalDestLabel);
      }
    }

    setCustomStopsOverride(resolved);
    setAddedStops([]);
    setMultiStopModalOpen(false);
    setActiveDraftIdx(null);
    setDraftSuggestions([]);
    setFocusDestSeq((n) => n + 1);
  };

  useEffect(() => {
    if (!customDest && !searchActive && !addingStopMode && !isLocalTrip && destinationAddress) {
      setSearchQuery(destinationAddress);
    }
  }, [destinationAddress, customDest, searchActive, addingStopMode, isLocalTrip]);

  const viaStopsKey = useMemo(() => (viaStops || []).join('||'), [viaStops]);

  useEffect(() => {
    setRemovedViaStops([]);
    setCustomStopsOverride(null);
    if (!viaStops || viaStops.length === 0) {
      setStopWaypoints([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const resolved: Array<{ label: string; lat: number; lng: number; custIdx: number }> = [];
      for (let idx = 0; idx < viaStops.length; idx++) {
        const stop = viaStops[idx];
        if (cancelled) break;
        const localResults = await searchOlaPlaces(stop, { lat: dLat, lng: dLng });
        const firstLocal = localResults.find((r) => r.lat && r.lng);
        if (firstLocal) {
          resolved.push({ label: stop, lat: firstLocal.lat, lng: firstLocal.lng, custIdx: idx });
          continue;
        }
        const geo = await geocodeOlaAddress(stop);
        if (geo) {
          resolved.push({ label: stop, lat: geo.lat, lng: geo.lng, custIdx: idx });
        }
      }
      if (!cancelled) {
        setStopWaypoints(resolved);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [viaStopsKey]);

  const hasExplicitDest =
    Boolean(customDest) ||
    (!isLocalTrip &&
      typeof destinationLocation?.lat === 'number' &&
      typeof destinationLocation?.lng === 'number' &&
      destinationLocation.lat !== 0 &&
      destinationLocation.lng !== 0);
  const destLat = customDest?.lat ?? (hasExplicitDest ? baseDestLat : 0);
  const destLng = customDest?.lng ?? (hasExplicitDest ? baseDestLng : 0);
  const activeDestAddress = customDest?.address ?? (isLocalTrip ? '' : destinationAddress);

  const activeStopWaypoints = useMemo(
    () => stopWaypoints.filter((w) => !removedViaStops.includes(w.custIdx)),
    [stopWaypoints, removedViaStops]
  );

  const baseStopWaypoints = useMemo(
    () => (customStopsOverride !== null ? customStopsOverride : activeStopWaypoints),
    [customStopsOverride, activeStopWaypoints]
  );

  const allStopWaypoints = useMemo(
    () => [...baseStopWaypoints, ...addedStops],
    [baseStopWaypoints, addedStops]
  );

  const stopPins = useMemo(
    () => allStopWaypoints.map((s) => ({ lat: s.lat, lng: s.lng, title: s.label })),
    [allStopWaypoints]
  );

  const displayStops = useMemo(() => {
    const baseStops =
      customStopsOverride !== null
        ? customStopsOverride.map((s, idx) => ({
            id: `ovr-${idx}`,
            label: s.label,
            isAdded: false,
            isOverride: true,
            ovrIdx: idx,
            addedIdx: -1,
            custIdx: -1,
          }))
        : (viaStops || [])
            .map((label, idx) => ({
              id: `cust-${idx}`,
              label,
              isAdded: false,
              isOverride: false,
              ovrIdx: -1,
              addedIdx: -1,
              custIdx: idx,
            }))
            .filter((s) => !removedViaStops.includes(s.custIdx));
    const driverStops = addedStops.map((s, idx) => ({
      id: `drv-${idx}`,
      label: s.label,
      isAdded: true,
      isOverride: false,
      ovrIdx: -1,
      addedIdx: idx,
      custIdx: -1,
    }));
    return [...baseStops, ...driverStops];
  }, [viaStops, addedStops, removedViaStops, customStopsOverride]);

  const routePoints = useMemo(
    () => decodePolyline(routeInfo?.polyline),
    [routeInfo?.polyline]
  );

  // Debounced Ola Places Search (only when user actively edits searchQuery)
  useEffect(() => {
    if (!searchActive) {
      setSearchResults([]);
      return;
    }
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const results = await searchOlaPlaces(q, { lat: dLat, lng: dLng });
      setSearchResults(results);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery, searchActive, dLat, dLng]);

  const handleSelectSearchPlace = async (place: PlaceLocation) => {
    let lat = place.lat;
    let lng = place.lng;
    if (!lat || !lng) {
      const geo = await geocodeOlaAddress(place.sublabel || place.label);
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
      }
    }
    if (lat && lng) {
      if (pickingStopIdxForMap !== null) {
        setStopDrafts((prev) =>
          prev.map((d, i) => (i === pickingStopIdxForMap ? { text: place.label, lat, lng } : d))
        );
        setPickingStopIdxForMap(null);
        setFullScreenOpen(false);
        setSearchOpen(false);
        setSearchActive(false);
        setSearchQuery(activeDestAddress || '');
        setSearchResults([]);
        setMultiStopModalOpen(true);
        return;
      }
      if (addingStopMode) {
        setAddedStops((prev) => [...prev, { label: place.label, lat, lng }]);
        setSearchQuery(activeDestAddress || '');
      } else {
        setCustomDest({ lat, lng, address: place.label });
        setSearchQuery(place.label);
        setFocusDestSeq((n) => n + 1);
      }
    }
    setAddingStopMode(false);
    setSearchActive(false);
    setSearchOpen(false);
    setSearchResults([]);
  };

  const lastRouteOriginRef = React.useRef<{
    lat: number;
    lng: number;
    destLat: number;
    destLng: number;
    wpKey: string;
  } | null>(null);

  // Fetch real road routing, distance, and duration from Ola Maps Directions API
  // Quantize driver position (~200m grid) so small GPS updates never cancel an in-flight route fetch
  const wpKey = useMemo(
    () => allStopWaypoints.map((w) => `${w.lat.toFixed(4)},${w.lng.toFixed(4)}`).join('|'),
    [allStopWaypoints]
  );
  const routeGridLat = Math.round(dLat * 500);
  const routeGridLng = Math.round(dLng * 500);

  useEffect(() => {
    if (!hasExplicitDest) {
      setRouteInfo(null);
      return;
    }
    let isCancelled = false;
    async function loadDirections() {
      try {
        const origin = { lat: dLat, lng: dLng };
        const destination = { lat: destLat, lng: destLng };
        const result = await getOlaDirections(origin, destination, allStopWaypoints);
        if (!isCancelled && result) {
          setRouteInfo(result);
        }
      } catch (e) {
        console.warn('[OlaRouteMapView] Directions error:', e);
      }
    }

    loadDirections();
    return () => {
      isCancelled = true;
    };
  }, [hasExplicitDest, routeGridLat, routeGridLng, destLat, destLng, wpKey]);

  const handleRecenterPress = async () => {
    setRecenterSeq((n) => n + 1);
    try {
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (pos?.coords) {
        setLiveGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setRecenterSeq((n) => n + 1);
      }
    } catch {
      // Native map will still recenter on nativeLoc/current coords
    }
  };

  const handleOpenNav = () => {
    if (!hasExplicitDest) {
      setFullScreenOpen(true);
      setSearchOpen(true);
      return;
    }
    if (isNativeOlaNavigationAvailable) {
      const projectId =
        process.env.EXPO_PUBLIC_OLA_MAPS_CLIENT_ID || '96125418-aae1-499e-b86c-772d62468dec';
      const launched = startNativeOlaNavigation({
        apiKey: OLA_MAPS_API_KEY,
        projectId,
        originLat: dLat,
        originLng: dLng,
        destLat,
        destLng,
        destName: activeDestAddress,
      });
      if (launched) return;
    }
    if (onOpenNavigation) {
      onOpenNavigation();
      return;
    }
    const navUrl = Platform.select({
      ios: `maps://app?saddr=${dLat},${dLng}&daddr=${destLat},${destLng}`,
      android: `google.navigation:q=${destLat},${destLng}&mode=d`,
      default: `https://www.google.com/maps/dir/?api=1&origin=${dLat},${dLng}&destination=${destLat},${destLng}&travelmode=driving`,
    });
    Linking.openURL(navUrl).catch(() => {
      Linking.openURL(
        `https://www.google.com/maps/dir/?api=1&origin=${dLat},${dLng}&destination=${destLat},${destLng}&travelmode=driving`
      );
    });
  };

  const safeDestName = activeDestAddress.replace(/['"\\]/g, ' ').slice(0, 30);

  return (
    <>
      <View
        style={[
          styles.container,
          fillHeight ? { flex: 1, minHeight: 320 } : { height },
          { borderRadius },
          borderRadius === 0 && { borderWidth: 0 },
        ]}
      >
        {isNativeOlaMapAvailable ? (
          <OlaNativeMapView
            apiKey={OLA_MAPS_API_KEY}
            driverLat={dLat}
            driverLng={dLng}
            destLat={hasExplicitDest ? destLat : 0}
            destLng={hasExplicitDest ? destLng : 0}
            destTitle={hasExplicitDest ? safeDestName : ''}
            followDriver={true}
            recenterSeq={recenterSeq}
            focusDestSeq={focusDestSeq}
            focusStopIndex={focusStopIndex}
            focusStopSeq={focusStopSeq}
            routePoints={hasExplicitDest ? routePoints : []}
            stopPoints={stopPins}
            style={StyleSheet.absoluteFillObject}
          />
        ) : (
          <TouchableOpacity
            style={styles.mapCanvas}
            onPress={handleOpenNav}
            activeOpacity={0.96}
            accessibilityLabel="Tap to open turn-by-turn navigation"
          >
            {/* Soft Water / Coastline boundary */}
            <View style={styles.mapWaterArea} />

            {/* Clean Arterial Road Grid */}
            <View style={styles.roadH1} />
            <View style={styles.roadH2} />
            <View style={styles.roadV1} />
            <View style={styles.roadDiag1} />
            <View style={styles.roadDiag2} />

            {/* Dynamic Route Polyline Path (hidden when no drop point is set on Local trips) */}
            {hasExplicitDest && (
              <>
                <View style={styles.routeCasing1} />
                <View style={styles.routeCurve1} />
                <View style={styles.routeCasing2} />
                <View style={styles.routeCurve2} />
              </>
            )}

            {/* Driver Navigation Vehicle Marker with Subtle Pulse */}
            <View style={styles.driverMarkerContainer}>
              <View style={styles.driverPulse} />
              <View style={styles.driverMarkerInner}>
                <Ionicons
                  name="navigate"
                  size={14}
                  color="#ffffff"
                  style={{ transform: [{ rotate: '45deg' }] }}
                />
              </View>
            </View>

            {/* Destination Pin & Tag (hidden on Local until driver sets a drop location) */}
            {hasExplicitDest && (
              <>
                <View style={styles.destinationPinContainer}>
                  <Ionicons name="location-sharp" size={28} color="#ef4444" />
                </View>

                <View style={styles.destinationTagPill}>
                  <Ionicons
                    name={isPickup ? 'pin' : 'airplane'}
                    size={12}
                    color="#2563eb"
                    style={{ marginRight: 4 }}
                  />
                  <Text style={styles.destinationTagText} numberOfLines={1}>
                    {safeDestName}
                  </Text>
                </View>
              </>
            )}
          </TouchableOpacity>
        )}

        {/* Top-Left Inline Search Bar */}
        <View style={[styles.inlineSearchWrapper, { top: topControlsOffset }]}>
          <View style={styles.inlineSearchBar}>
            <Ionicons name="search" size={14} color="#64748b" />
            <TextInput
              style={styles.inlineSearchInput}
              value={searchQuery}
              onChangeText={(txt) => {
                setSearchActive(true);
                setSearchQuery(txt);
              }}
              placeholder={
                addingStopMode
                  ? 'Add stop location...'
                  : isPickup
                  ? 'Pickup location...'
                  : isLocalTrip
                  ? 'Set drop location (optional)...'
                  : 'Drop location...'
              }
              placeholderTextColor="#94a3b8"
              returnKeyType="search"
            />
            {(searchQuery.length > 0 || customDest !== null || addingStopMode) && (
              <TouchableOpacity
                onPress={() => {
                  setSearchActive(false);
                  setSearchResults([]);
                  if (addingStopMode) {
                    setAddingStopMode(false);
                    setSearchQuery(activeDestAddress || '');
                  } else {
                    setSearchQuery('');
                    setCustomDest(null);
                  }
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={16} color="#94a3b8" />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.addStopPillBtn, addingStopMode && styles.addStopPillBtnActive]}
              onPress={openMultiStopModal}
              activeOpacity={0.85}
              accessibilityLabel="Add multi-stop locations"
            >
              <Ionicons name="add" size={13} color={addingStopMode ? '#1d4ed8' : '#2563eb'} />
            </TouchableOpacity>
          </View>
          {displayStops.length > 0 && (
            <View style={styles.multiStopsStrip}>
              <View style={styles.multiStopsBadge}>
                <Ionicons name="git-commit-outline" size={12} color="#1d4ed8" />
                <Text style={styles.multiStopsBadgeText}>
                  {displayStops.length} {displayStops.length === 1 ? 'Stop' : 'Stops'}
                </Text>
              </View>
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={displayStops}
                keyExtractor={(s) => s.id}
                contentContainerStyle={{ gap: 6, paddingRight: 4 }}
                renderItem={({ item, index }) => (
                  <View style={styles.multiStopChip}>
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}
                      activeOpacity={0.8}
                      onPress={() => {
                        setFocusStopIndex(index);
                        setFocusStopSeq((n) => n + 1);
                      }}
                    >
                      <View style={styles.multiStopNumCircle}>
                        <Text style={styles.multiStopNumText}>{index + 1}</Text>
                      </View>
                      <Text style={styles.multiStopChipText} numberOfLines={1}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        if (focusStopIndex === index) {
                          setFocusStopIndex(-1);
                        }
                        if (item.isAdded) {
                          setAddedStops((prev) => prev.filter((_, i) => i !== item.addedIdx));
                        } else if (item.isOverride) {
                          setCustomStopsOverride((prev) =>
                            prev ? prev.filter((_, i) => i !== item.ovrIdx) : prev
                          );
                        } else {
                          setRemovedViaStops((prev) => [...prev, item.custIdx]);
                        }
                      }}
                      hitSlop={{ top: 6, bottom: 6, left: 4, right: 6 }}
                    >
                      <Ionicons name="close-circle" size={14} color="#94a3b8" />
                    </TouchableOpacity>
                  </View>
                )}
                ListFooterComponent={
                  activeDestAddress ? (
                    <TouchableOpacity
                      style={[styles.multiStopChip, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}
                      activeOpacity={0.8}
                      onPress={() => {
                        setFocusStopIndex(-1);
                        setFocusDestSeq((n) => n + 1);
                      }}
                    >
                      <View style={[styles.multiStopNumCircle, { backgroundColor: '#ef4444' }]}>
                        <Ionicons name="flag" size={9} color="#ffffff" />
                      </View>
                      <Text style={[styles.multiStopChipText, { color: '#991b1b' }]} numberOfLines={1}>
                        {activeDestAddress}
                      </Text>
                    </TouchableOpacity>
                  ) : null
                }
              />
            </View>
          )}
          {searchResults.length > 0 && !fullScreenOpen && (
            <View style={styles.inlineSearchDropdown}>
              <FlatList
                data={searchResults.slice(0, 5)}
                keyExtractor={(item, idx) => `inline-${item.label}-${idx}`}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.inlineSearchItem}
                    onPress={() => handleSelectSearchPlace(item)}
                  >
                    <Ionicons name="location-outline" size={14} color="#f0750f" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inlineSearchMain} numberOfLines={1}>
                        {item.label}
                      </Text>
                      {item.sublabel ? (
                        <Text style={styles.inlineSearchSub} numberOfLines={1}>
                          {item.sublabel}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                )}
              />
            </View>
          )}
        </View>

        {/* Top-Right Directions Button (replaces Full Map at top) */}
        <TouchableOpacity
          style={[styles.topDirectionsBtn, { top: topControlsOffset }]}
          onPress={handleOpenNav}
          activeOpacity={0.85}
          accessibilityLabel="Open turn-by-turn directions"
        >
          <View style={styles.directionDiamondWrap}>
            <View style={styles.directionDiamond} />
            <Ionicons
              name="return-up-forward"
              size={12}
              color="#0f766e"
            />
          </View>
          <Text style={styles.floatingNavBtnText}>{t('en_route.directions', 'Directions')}</Text>
        </TouchableOpacity>

        {/* Bottom-Left Controls: Re-center GPS + Full Map */}
        <View style={[styles.bottomLeftControls, { bottom: bottomControlsOffset }]}>
          {isNativeOlaMapAvailable && (
            <TouchableOpacity
              style={[styles.recenterBtn, { position: 'relative', bottom: 0, left: 0 }]}
              onPress={handleRecenterPress}
              activeOpacity={0.85}
              accessibilityLabel="Re-center on current GPS location"
            >
              <Ionicons name="locate" size={20} color="#2563eb" />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.fullMapBtn}
            onPress={() => setFullScreenOpen(true)}
            activeOpacity={0.85}
            accessibilityLabel="Open full-screen interactive map"
          >
            <Ionicons name="expand" size={18} color="#0f172a" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Full-Screen Interactive Map + Search Modal */}
      <Modal
        visible={fullScreenOpen}
        animationType="slide"
        onRequestClose={() => setFullScreenOpen(false)}
      >
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setFullScreenOpen(false)}
            >
              <Ionicons name="arrow-back" size={20} color="#0f172a" />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {activeDestAddress || 'Live Trip Tracking'}
              </Text>
              <Text style={styles.modalSubtitle}>
                {!hasExplicitDest
                  ? 'Moving live GPS • Set drop location if needed'
                  : routeInfo
                  ? `${routeInfo.distanceKm} km • ${routeInfo.durationMinutes} mins`
                  : 'Calculating route...'}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.modalSearchToggle}
              onPress={() => setSearchOpen((prev) => !prev)}
            >
              <Ionicons name={searchOpen ? 'close' : 'search'} size={18} color="#ffffff" />
            </TouchableOpacity>
          </View>

          {searchOpen && (
            <View style={styles.searchContainer}>
              <View style={styles.searchInputRow}>
                <Ionicons name="search" size={16} color="#64748b" />
              <TextInput
                  style={styles.searchInput}
                  value={searchQuery}
                  onChangeText={(txt) => {
                    setSearchActive(true);
                    setSearchQuery(txt);
                  }}
                  placeholder={
                    pickingStopIdxForMap !== null
                      ? `Search Stop ${pickingStopIdxForMap + 1} on map...`
                      : 'Search destination on Ola Maps...'
                  }
                  placeholderTextColor="#94a3b8"
                  autoFocus
                />
                {customDest && (
                  <TouchableOpacity onPress={() => setCustomDest(null)}>
                    <Text style={styles.resetText}>Reset</Text>
                  </TouchableOpacity>
                )}
              </View>
              {searchResults.length > 0 && (
                <FlatList
                  data={searchResults}
                  keyExtractor={(item, idx) => `${item.label}-${idx}`}
                  style={styles.searchList}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={styles.searchResultRow}
                      onPress={() => handleSelectSearchPlace(item)}
                    >
                      <Ionicons name="location-outline" size={16} color="#f0750f" />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.searchResultMain} numberOfLines={1}>
                          {item.label}
                        </Text>
                        {item.sublabel ? (
                          <Text style={styles.searchResultSub} numberOfLines={1}>
                            {item.sublabel}
                          </Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  )}
                />
              )}
            </View>
          )}

          <View style={styles.modalMapBody}>
            {isNativeOlaMapAvailable ? (
              <OlaNativeMapView
                apiKey={OLA_MAPS_API_KEY}
                driverLat={dLat}
                driverLng={dLng}
                destLat={hasExplicitDest ? destLat : 0}
                destLng={hasExplicitDest ? destLng : 0}
                destTitle={hasExplicitDest ? safeDestName : ''}
                followDriver={true}
                recenterSeq={recenterSeq}
                routePoints={hasExplicitDest ? routePoints : []}
                stopPoints={stopPins}
                style={StyleSheet.absoluteFillObject}
              />
            ) : (
              <View style={[styles.mapCanvas, { justifyContent: 'center', alignItems: 'center' }]}>
                <Ionicons name="map-outline" size={44} color="#64748b" />
                <Text style={styles.expoFallbackTitle}>Native Ola Map Active in APK Build</Text>
                <Text style={styles.expoFallbackSub}>
                  Expo Go uses the fallback preview. Build Android APK to zoom & pan the native Ola Map.
                </Text>
              </View>
            )}

            {isNativeOlaMapAvailable && (
              <TouchableOpacity
                style={[styles.recenterBtn, { bottom: 24, left: 16 }]}
                onPress={handleRecenterPress}
                activeOpacity={0.85}
                accessibilityLabel="Re-center on current GPS location"
              >
                <Ionicons name="locate" size={20} color="#2563eb" />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.floatingNavBtn, { bottom: 24, right: 16 }]}
              onPress={handleOpenNav}
              activeOpacity={0.85}
            >
              <View style={styles.directionDiamondWrap}>
                <View style={styles.directionDiamond} />
                <Ionicons
                  name="return-up-forward"
                  size={12}
                  color="#0f766e"
                />
              </View>
              <Text style={styles.floatingNavBtnText}>{t('en_route.directions', 'Directions')}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Multi-Stop Locations Modal (Google Maps-style borderless blue header + underlined inputs) */}
      <Modal
        visible={multiStopModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setMultiStopModalOpen(false)}
      >
        <View ref={backdropRef} collapsable={false} style={styles.multiStopModalBackdrop}>
          <View style={styles.multiStopModalCard}>
            <View style={styles.multiStopTopBlue}>
              <View style={styles.multiStopModalHeader}>
                <Text style={styles.multiStopModalTitle}>Route Stops</Text>
                <TouchableOpacity
                  onPress={() => setMultiStopModalOpen(false)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={20} color="#ffffff" />
                </TouchableOpacity>
              </View>

              <FlatList
                data={stopDrafts}
                keyExtractor={(_, idx) => `draft-stop-${idx}`}
                keyboardShouldPersistTaps="always"
                style={{ maxHeight: 165 }}
                onScroll={() => {
                  if (activeDraftIdx !== null && activeDraftIdx >= 0) {
                    measureActiveRow(activeDraftIdx);
                  }
                }}
                scrollEventThrottle={32}
                renderItem={({ item, index }) => (
                  <View
                    ref={(el) => {
                      draftRowRefs.current[index] = el;
                    }}
                    collapsable={false}
                    style={styles.draftStopBlock}
                  >
                    <View style={styles.draftStopRow}>
                      <View style={styles.draftStopNumBadge}>
                        <Text style={styles.draftStopNumText}>{index + 1}</Text>
                      </View>
                      <View style={styles.draftStopInputWrap}>
                        <TextInput
                          style={styles.draftStopInput}
                          value={item.text}
                          onFocus={() => {
                            setActiveDraftIdx(index);
                            requestAnimationFrame(() => measureActiveRow(index));
                          }}
                          onChangeText={(txt) => {
                            setActiveDraftIdx(index);
                            requestAnimationFrame(() => measureActiveRow(index));
                            setStopDrafts((prev) =>
                              prev.map((d, i) => (i === index ? { text: txt } : d))
                            );
                          }}
                          placeholder={`Location ${index + 1}`}
                          placeholderTextColor="rgba(255,255,255,0.68)"
                        />
                        <TouchableOpacity
                          onPress={() => {
                            if (stopDrafts.length > 1) {
                              setStopDrafts((prev) => prev.filter((_, i) => i !== index));
                            } else {
                              setStopDrafts([{ text: '' }]);
                            }
                            setActiveDraftIdx(null);
                            setDraftSuggestions([]);
                          }}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        >
                          <Ionicons name="close" size={16} color="rgba(255,255,255,0.8)" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                )}
              />

              {(() => {
                const lastStopFilled =
                  stopDrafts.length === 0 || Boolean(stopDrafts[stopDrafts.length - 1]?.text?.trim());
                return (
                  <TouchableOpacity
                    style={[styles.addAnotherLocBtn, !lastStopFilled && { opacity: 0.45 }]}
                    disabled={!lastStopFilled}
                    onPress={() => {
                      if (!lastStopFilled) return;
                      const nextIdx = stopDrafts.length;
                      setStopDrafts((prev) => [...prev, { text: '' }]);
                      setActiveDraftIdx(nextIdx);
                      setDraftSuggestions([]);
                    }}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="add-circle-outline" size={20} color="#ffffff" />
                    <Text style={styles.addAnotherLocText}>
                      Add destination {stopDrafts.length + 1}
                    </Text>
                  </TouchableOpacity>
                );
              })()}

              {/* Final Drop Location pinned below stops */}
              <View
                ref={destRowRef}
                collapsable={false}
                style={[styles.draftStopBlock, { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.22)' }]}
              >
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#fee2e2', letterSpacing: 0.6, marginBottom: 4 }}>
                  FINAL DROP DESTINATION
                </Text>
                <View style={styles.draftStopRow}>
                  <View style={[styles.draftStopNumBadge, { backgroundColor: '#ef4444', borderColor: '#fecaca' }]}>
                    <Ionicons name="flag" size={11} color="#ffffff" />
                  </View>
                  <View style={styles.draftStopInputWrap}>
                    <TextInput
                      style={styles.draftStopInput}
                      value={destDraft.text}
                      onFocus={() => {
                        setActiveDraftIdx(-1);
                        requestAnimationFrame(() => measureActiveRow(-1));
                      }}
                      onChangeText={(txt) => {
                        setActiveDraftIdx(-1);
                        requestAnimationFrame(() => measureActiveRow(-1));
                        setDestDraft({ text: txt });
                      }}
                      placeholder="Final Drop Location"
                      placeholderTextColor="rgba(255,255,255,0.68)"
                    />
                    {destDraft.text.length > 0 && (
                      <TouchableOpacity
                        onPress={() => {
                          setDestDraft({ text: '' });
                          setActiveDraftIdx(-1);
                          setDraftSuggestions([]);
                        }}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <Ionicons name="close" size={16} color="rgba(255,255,255,0.8)" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            </View>

            <View style={styles.multiStopModalActions}>
              <TouchableOpacity
                onPress={() => setMultiStopModalOpen(false)}
                activeOpacity={0.8}
                style={styles.cancelStopsBtn}
              >
                <Text style={styles.cancelStopsBtnText}>CANCEL</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.applyStopsBtn}
                onPress={handleApplyMultiStops}
                activeOpacity={0.85}
              >
                <Text style={styles.applyStopsBtnText}>SAVE ROUTE</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* High-zIndex Unclipped Autocomplete Suggestions Dropdown anchored directly below the active typing input */}
          {activeDraftIdx !== null && draftSuggestions.length > 0 && (
            <View style={[styles.floatingDraftSuggestionsCard, { top: dropdownTop }]}>
              <View style={styles.floatingSuggestionsHeader}>
                <Text style={styles.floatingSuggestionsHeaderText}>
                  {activeDraftIdx === -1
                    ? 'Select Final Drop Location'
                    : `Select Stop ${activeDraftIdx + 1}`}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setDraftSuggestions([]);
                    setActiveDraftIdx(null);
                  }}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Ionicons name="close-circle" size={16} color="#94a3b8" />
                </TouchableOpacity>
              </View>
              <FlatList
                data={draftSuggestions.slice(0, 5)}
                keyExtractor={(sug, sIdx) => `float-sug-${sug.label}-${sIdx}`}
                keyboardShouldPersistTaps="always"
                style={{ maxHeight: 200 }}
                renderItem={({ item: sug }) => (
                  <TouchableOpacity
                    style={styles.draftSuggestionItem}
                    onPress={async () => {
                      const targetIdx = activeDraftIdx;
                      let lat = sug.lat;
                      let lng = sug.lng;
                      if (!lat || !lng) {
                        const geo = await geocodeOlaAddress(sug.sublabel || sug.label);
                        if (geo) {
                          lat = geo.lat;
                          lng = geo.lng;
                        }
                      }
                      if (targetIdx === -1) {
                        setDestDraft({ text: sug.label, lat, lng });
                      } else if (targetIdx !== null && targetIdx >= 0) {
                        setStopDrafts((prev) =>
                          prev.map((d, i) =>
                            i === targetIdx ? { text: sug.label, lat, lng } : d
                          )
                        );
                      }
                      setDraftSuggestions([]);
                      setActiveDraftIdx(null);
                    }}
                  >
                    <Ionicons name="location-outline" size={15} color="#2563eb" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inlineSearchMain} numberOfLines={1}>
                        {sug.label}
                      </Text>
                      {sug.sublabel ? (
                        <Text style={styles.inlineSearchSub} numberOfLines={1}>
                          {sug.sublabel}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                )}
              />
            </View>
          )}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 20,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#eef2f6',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  mapCanvas: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#f1f5f9',
    overflow: 'hidden',
  },
  mapWaterArea: {
    position: 'absolute',
    top: -20,
    left: -40,
    width: 170,
    height: 320,
    backgroundColor: '#dbeafe',
    borderTopRightRadius: 180,
    borderBottomRightRadius: 120,
    opacity: 0.85,
  },
  roadH1: {
    position: 'absolute',
    top: 55,
    left: 0,
    right: 0,
    height: 8,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#e2e8f0',
  },
  roadH2: {
    position: 'absolute',
    top: 155,
    left: 0,
    right: 0,
    height: 7,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#e2e8f0',
  },
  roadV1: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '52%',
    width: 8,
    backgroundColor: '#ffffff',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#e2e8f0',
  },
  roadDiag1: {
    position: 'absolute',
    top: -30,
    left: '25%',
    width: 14,
    height: 320,
    backgroundColor: '#ffffff',
    transform: [{ rotate: '-35deg' }],
    borderColor: '#e2e8f0',
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  roadDiag2: {
    position: 'absolute',
    top: 20,
    right: '15%',
    width: 10,
    height: 280,
    backgroundColor: '#ffffff',
    transform: [{ rotate: '42deg' }],
    borderColor: '#e2e8f0',
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  routeCasing1: {
    position: 'absolute',
    bottom: 84,
    left: '38%',
    width: 76,
    height: 8,
    backgroundColor: '#ffffff',
    borderRadius: 4,
    transform: [{ rotate: '-46deg' }],
  },
  routeCurve1: {
    position: 'absolute',
    bottom: 85,
    left: '39%',
    width: 74,
    height: 5,
    backgroundColor: '#2563eb',
    borderRadius: 3,
    transform: [{ rotate: '-46deg' }],
  },
  routeCasing2: {
    position: 'absolute',
    top: 67,
    left: '54%',
    width: 44,
    height: 8,
    backgroundColor: '#ffffff',
    borderRadius: 4,
    transform: [{ rotate: '-18deg' }],
  },
  routeCurve2: {
    position: 'absolute',
    top: 68,
    left: '55%',
    width: 42,
    height: 5,
    backgroundColor: '#2563eb',
    borderRadius: 3,
    transform: [{ rotate: '-18deg' }],
  },
  driverMarkerContainer: {
    position: 'absolute',
    bottom: 58,
    left: '34%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverPulse: {
    position: 'absolute',
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(37, 99, 235, 0.22)',
  },
  driverMarkerInner: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#2563eb',
    borderWidth: 2.5,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  destinationPinContainer: {
    position: 'absolute',
    top: 50,
    right: '34%',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
  },
  destinationTagPill: {
    position: 'absolute',
    top: 54,
    right: '12%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
    maxWidth: 160,
  },
  destinationTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f172a',
  },
  topInfoPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  topInfoText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  topDirectionsBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: '#2563eb',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#2563eb',
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 5,
  },
  bottomLeftControls: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
    zIndex: 20,
  },
  floatingNavBtn: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: '#2563eb',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7.5,
    paddingHorizontal: 14,
    borderRadius: 20,
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 5,
  },
  floatingNavBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  directionDiamondWrap: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  directionDiamond: {
    position: 'absolute',
    width: 15,
    height: 15,
    borderRadius: 3.5,
    backgroundColor: '#ffffff',
    transform: [{ rotate: '45deg' }],
  },
  fullMapBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 4,
    elevation: 4,
  },
  fullMapBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  inlineSearchWrapper: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 126,
    zIndex: 20,
  },
  inlineSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 4,
  },
  inlineSearchInput: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#0f172a',
    padding: 0,
  },
  inlineSearchDropdown: {
    marginTop: 4,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    maxHeight: 180,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
  },
  inlineSearchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  inlineSearchMain: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  inlineSearchSub: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 1,
  },
  recenterBtn: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
  modalSafe: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    backgroundColor: '#ffffff',
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  modalSubtitle: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#2563eb',
    marginTop: 1,
  },
  modalSearchToggle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#0f2744',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchContainer: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    zIndex: 20,
  },
  searchInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0f172a',
    padding: 0,
  },
  resetText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#f0750f',
  },
  searchList: {
    maxHeight: 220,
    marginTop: 6,
  },
  searchResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  searchResultMain: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  searchResultSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  modalMapBody: {
    flex: 1,
    position: 'relative',
  },
  expoFallbackTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 10,
  },
  expoFallbackSub: {
    fontSize: 12.5,
    color: '#64748b',
    textAlign: 'center',
    paddingHorizontal: 28,
    marginTop: 6,
  },
  multiStopsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 16,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 4,
    gap: 6,
  },
  multiStopsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#eff6ff',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 10,
  },
  multiStopsBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1d4ed8',
  },
  multiStopChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: 165,
  },
  multiStopNumCircle: {
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
  },
  multiStopNumText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#ffffff',
  },
  multiStopChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0f172a',
    flexShrink: 1,
  },
  addStopPillBtn: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'transparent',
    borderWidth: 1.25,
    borderColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addStopPillBtnActive: {
    backgroundColor: '#eff6ff',
  },
  multiStopModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-start',
  },
  multiStopModalCard: {
    backgroundColor: '#3b82f6',
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    maxHeight: '90%',
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  multiStopTopBlue: {
    backgroundColor: '#3b82f6',
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 12,
  },
  multiStopModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  multiStopModalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  customerStopsInfoBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 10,
    padding: 8,
    marginBottom: 10,
  },
  customerStopsInfoTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#dbeafe',
    marginBottom: 2,
  },
  customerStopsInfoItem: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ffffff',
  },
  draftStopBlock: {
    marginBottom: 10,
  },
  draftStopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  draftStopNumBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#ffffff',
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  draftStopNumText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#ffffff',
  },
  draftStopInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.45)',
    paddingBottom: 6,
  },
  draftStopInput: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '500',
    color: '#ffffff',
    padding: 0,
  },
  draftMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  draftMapBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#ffffff',
  },
  draftSuggestionsBox: {
    marginTop: 6,
    marginLeft: 32,
    backgroundColor: '#ffffff',
    borderRadius: 10,
    overflow: 'hidden',
    elevation: 4,
  },
  draftSuggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  multiStopModalActions: {
    backgroundColor: '#2563eb',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 20,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  addAnotherLocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
    marginTop: 2,
  },
  addAnotherLocText: {
    fontSize: 14.5,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.85)',
  },
  cancelStopsBtn: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  cancelStopsBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.85)',
    letterSpacing: 0.4,
  },
  applyStopsBtn: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  applyStopsBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
  floatingDraftSuggestionsCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    zIndex: 999,
    elevation: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
  },
  floatingSuggestionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  floatingSuggestionsHeaderText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1d4ed8',
    letterSpacing: 0.3,
  },
});
