import React from 'react';
import {
  NativeModules,
  Platform,
  StyleProp,
  UIManager,
  ViewStyle,
  requireNativeComponent,
} from 'react-native';

export interface RouteCoord {
  lat: number;
  lng: number;
}

export interface StopPinCoord {
  lat: number;
  lng: number;
  title?: string;
}

export interface OlaNativeMapViewProps {
  apiKey: string;
  driverLat: number;
  driverLng: number;
  destLat: number;
  destLng: number;
  destTitle?: string;
  zoomLevel?: number;
  followDriver?: boolean;
  recenterSeq?: number;
  focusDestSeq?: number;
  focusStopIndex?: number;
  focusStopSeq?: number;
  routePoints?: RouteCoord[];
  stopPoints?: StopPinCoord[];
  style?: StyleProp<ViewStyle>;
}

const COMPONENT_NAME = 'OlaNativeMapView';

export const isNativeOlaMapAvailable =
  Platform.OS === 'android' && UIManager.getViewManagerConfig(COMPONENT_NAME) != null;

export const isNativeOlaNavigationAvailable =
  Platform.OS === 'android' && NativeModules.OlaNavigationModule != null;

export function startNativeOlaNavigation(params: {
  apiKey: string;
  projectId: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  destName: string;
}): boolean {
  if (!isNativeOlaNavigationAvailable) return false;
  NativeModules.OlaNavigationModule.startNavigation(
    params.apiKey,
    params.projectId,
    params.originLat,
    params.originLng,
    params.destLat,
    params.destLng,
    params.destName
  );
  return true;
}

const NativeOlaMapView = isNativeOlaMapAvailable
  ? requireNativeComponent<OlaNativeMapViewProps>(COMPONENT_NAME)
  : null;

export function OlaNativeMapView(props: OlaNativeMapViewProps) {
  if (!NativeOlaMapView) return null;
  return <NativeOlaMapView {...props} />;
}

/**
 * Decodes an encoded polyline string (Google/Ola precision 5) into lat/lng coordinates.
 */
export function decodePolyline(encoded?: string): RouteCoord[] {
  if (!encoded) return [];
  const points: RouteCoord[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }

  return points;
}
