import { isLaunchPromoActive } from '../utils/promoLaunch';
import { NotificationBellButton } from '../components/NotificationBellButton';
import { getVehicle3DIconAsset, getVehicleTopDownIconAsset } from '../utils/vehicleAssets';
import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Dimensions,
  View, Text, TouchableOpacity, StyleSheet, Alert, Modal,
  KeyboardAvoidingView, Platform, StatusBar, Image, Vibration, Switch,
  Animated, PanResponder, ScrollView, AppState, AppStateStatus
} from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Haptics from 'expo-haptics';
import * as Battery from 'expo-battery';
import NetInfo from '@react-native-community/netinfo';
import { Ionicons } from '@expo/vector-icons';
import Mapbox from '@rnmapbox/maps';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { registerAndSendPushToken as registerForPushNotifications } from '../services/notifications';
import { ChatModal } from '../components/ChatModal';
import { InAppCallModal, CallDirection } from '../components/InAppCallModal';
import { saveActionToQueue, processOfflineQueue } from '../services/offlineSync';
import { TurnByTurnSheet } from '../components/TurnByTurnSheet';
import { socket, connectDriverSocket } from '../services/socket';
import { useAuth } from '../contexts/AuthContext';
import { useNavigation, useRoute } from '@react-navigation/native';
import { CancelModal } from '../components/CancelModal';
import { RatingModal } from '../components/RatingModal';
import { StartRideOtpModal } from '../components/StartRideOtpModal';
import { api } from '../services/api';
import { Illustration3D } from '../components/Illustration3D';
import { DriverSOSModal } from '../components/DriverSOSModal';
import { RideCheckAlertModal } from '../components/RideCheckAlertModal';
import {
  SharedRideGroupPanel,
  SharedOfferBadge,
  SharedGroupPayload,
  SharedOfferInfo,
  SharedRidePassengerItem,
} from '../components/SharedRideGroupPanel';
import { useRideCheckGuard } from '../hooks/useRideCheckGuard';
import { openExternalNavigation } from '../utils/navigationHelper';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import { AudioModule, createAudioPlayer } from 'expo-audio';
import { useBilingualVoice } from '../hooks/useBilingualVoice';
import { speakText, triggerHapticFeedback } from '../utils/accessibility';

// 🛡️ Token Mapbox
const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN || process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || 'pk.eyJ1IjoibWFtYWR1Y2FuZGUiLCJhIjoiY211ZTRyc3NmMDBzMTJ5cTA1anJvYjFsOSJ9.pUAoGXwZS8FtYNr85VD1TA';
if (MAPBOX_TOKEN) {
  Mapbox.setAccessToken(MAPBOX_TOKEN);
}

// 🛡️ Configuração de URL da API
const RAW_API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com';
const CLEAN_BASE_URL = RAW_API_URL.replace(/\/api\/?$/, '').replace(/\/$/, '');
const API_URL = `${CLEAN_BASE_URL}/api`;

const BACKGROUND_LOCATION_TASK = 'BACKGROUND_LOCATION_TASK';
const ALLOW_MOCK_GPS_FOR_TESTING = true;
const STORAGE_ACTIVE_RIDE_ID = '@nobai245:activeRideId';
const STORAGE_ACTIVE_RIDE_DATA = '@nobai245:activeRideData';
const STORAGE_ACTIVE_RIDE_STATE = '@nobai245:activeRideState';
const STORAGE_ACTIVE_RIDE_ROUTE = '@nobai245:activeRideRoute';
const STORAGE_DRIVER_ONLINE_INTENT = '@nobai245:driverOnlineIntent';

const BISSAU_CENTER_LNG = -15.5977;
const BISSAU_CENTER_LAT = 11.8632;

const demandZonesData = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [BISSAU_CENTER_LNG, BISSAU_CENTER_LAT] },
      properties: { name: 'Centro de Bissau / Praça do Império' },
    },
  ],
};

function translateToKriol(text: string): string {
  if (!text) return '';
  return text
    .replace(/Vire à direita/gi, 'Dobra pa direitu')
    .replace(/Vire à esquerda/gi, 'Dobra pa eskerda')
    .replace(/Mantenha-se à direita/gi, 'Pega na ladu direitu')
    .replace(/Mantenha-se à esquerda/gi, 'Pega na ladu eskerdu')
    .replace(/Siga em frente/gi, 'Siga na frenti')
    .replace(/Em (\d+) metros/gi, 'Na $1 metro')
    .replace(/Na rotatória/gi, 'Na rotunda')
    .replace(/pegue a (\d+)ª saída/gi, 'pense $1 saída')
    .replace(/Você chegou ao seu destino/gi, 'Bu tchega ja na bu distinu')
    .replace(/Você está se aproximando do seu destino/gi, 'Bu sta kuazi pa tchega na bu distinu');
}

TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }: any) => {
  if (error || !data) return;
  const { locations } = data;
  const location = locations?.[0];

  if (location?.coords) {
    const isMocked = location.mocked || (location.coords as any)?.mocked;
    if (isMocked && !__DEV__ && !ALLOW_MOCK_GPS_FOR_TESTING) return;

    try {
      const storedUser = await AsyncStorage.getItem('@nobai245:driverUser');
      const driverId = storedUser ? JSON.parse(storedUser)?.id : null;
      const rideId = await AsyncStorage.getItem(STORAGE_ACTIVE_RIDE_ID);

      let token = await SecureStore.getItemAsync('@nobai245:driverAccessToken');
      if (!token) {
        token = await AsyncStorage.getItem('@nobai245:driverAccessToken') || await AsyncStorage.getItem('@nobai245:driverToken');
      }

      if (!driverId) return;

      const payload = {
        driverId,
        rideId: rideId || undefined,
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        speed: Math.max(0, location.coords.speed || 0),
        heading: Math.max(0, location.coords.heading || 0)
      };

      const sendFallbackHttp = async (locPayload: any, authToken: string | null) => {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);

          await fetch(`${API_URL}/drivers/location`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${authToken || ''}`
            },
            body: JSON.stringify(locPayload),
            signal: controller.signal
          });
          clearTimeout(timeoutId);
        } catch (e) {}
      };

      const nowTask = Date.now();
      if (nowTask - lastSocketLocationEmitAt >= 3000) {
        lastSocketLocationEmitAt = nowTask;
        if (socket && socket.connected) {
          socket.emit('driver:location_update', payload);
        } else {
          sendFallbackHttp(payload, token);
        }
      }
    } catch (err) {}
  }
});

let lastSocketLocationEmitAt = 0;
let lastDriverOnlineEmitAt = 0;

export type RideState = 'idle' | 'searching' | 'accepted' | 'arrived' | 'in_progress' | 'completed';

export interface IncomingRideData {
  rideId: string;
  passengerId: string;
  passengerName?: string;
  passengerPhone?: string;
  passengerPhoto?: string;
  passengerRating?: number;
  pickupLat: number;
  pickupLng: number;
  originAddress?: string;
  destinationLat?: number;
  destinationLng?: number;
  destinationAddress?: string;
  pickupReferencePoint?: string;
  extraStopReferencePoint?: string;
  dropoffReferencePoint?: string;
  referencePoint?: string;
  startOtp?: string;
  hasStartPin?: boolean;
  hasFinishPin?: boolean;
  serviceType?: 'RIDE' | 'DELIVERY' | 'RENTAL';
  vehicleType?: 'PARTICULAR' | 'TAXI' | 'MOTO' | 'MOTO_CARRO' | 'TOCA_TOCA';
  paymentMethod?: 'ORANGE_MONEY' | 'MTN_MOMO' | 'WALLET' | 'CASH' | 'CORPORATE' | 'CORPORATE_B2B' | string;
  priceXof?: number;
  deliveryNotes?: string;
  recipientName?: string;
  guestName?: string;
  guestPhone?: string;
  extraStopLat?: number;
  extraStopLng?: number;
  extraStopAddress?: string;
  estimatedPrice?: number;
  distanceKm?: number;
  durationMin?: number;
  transactionId?: string;
  stops?: any[];
  isShared?: boolean;
  seatsRequested?: number;
  sharedDiscountPercent?: number;
  sharedGroupId?: string | null;
  sharedInfo?: SharedOfferInfo | null;
  sharedGroup?: SharedGroupPayload | null;
}

export interface CompletedRideInfo { fareXOF: number; distanceKm: number; transactionId: string; }

function calculateDirectDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function calculateBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;

  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);

  const brng = toDeg(Math.atan2(y, x));
  return Math.round((brng + 360) % 360);
}

function lerpAngle(start: number, end: number, t: number): number {
  const diff = ((end - start + 540) % 360) - 180;
  return (start + diff * t + 360) % 360;
}

function getRouteAlignedPosition(
  lat: number,
  lng: number,
  rawHeading: number,
  routeCoords: number[][] | null
): { latitude: number; longitude: number; bearing: number; isOnRoute: boolean } {
  if (!routeCoords || routeCoords.length < 2) {
    return { latitude: lat, longitude: lng, bearing: rawHeading, isOnRoute: false };
  }

  const cosLat = Math.cos((lat * Math.PI) / 180);
  let bestDistSq = Infinity;
  let bestLng = lng;
  let bestLat = lat;
  let bestBearing = rawHeading;

  for (let i = 0; i < routeCoords.length - 1; i++) {
    const [x1, y1] = routeCoords[i];
    const [x2, y2] = routeCoords[i + 1];
    if (x1 === x2 && y1 === y2) continue;

    const dx = (x2 - x1) * cosLat;
    const dy = y2 - y1;
    const px = (lng - x1) * cosLat;
    const py = lat - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) continue;

    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
    const projLng = x1 + t * (x2 - x1);
    const projLat = y1 + t * (y2 - y1);

    const errX = (lng - projLng) * cosLat;
    const errY = lat - projLat;
    const distSq = errX * errX + errY * errY;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestLng = projLng;
      bestLat = projLat;
      bestBearing = calculateBearing(y1, x1, y2, x2);
    }
  }

  const distMeters = Math.sqrt(bestDistSq) * 111320;
  if (distMeters <= 35) {
    return {
      latitude: bestLat,
      longitude: bestLng,
      bearing: bestBearing,
      isOnRoute: true,
    };
  }

  return { latitude: lat, longitude: lng, bearing: rawHeading, isOnRoute: false };
}

function trimRouteFromPosition(
  routeCoords: number[][] | null,
  carLng: number,
  carLat: number,
  carHeading?: number
): number[][] | null {
  if (!routeCoords || routeCoords.length < 2) return routeCoords;
  if (!Number.isFinite(carLng) || !Number.isFinite(carLat)) return routeCoords;

  const cosLat = Math.cos((carLat * Math.PI) / 180);
  let bestScore = Infinity;
  let bestDistSq = Infinity;
  let bestIdx = 0;
  let bestProjLng = carLng;
  let bestProjLat = carLat;

  for (let i = 0; i < routeCoords.length - 1; i++) {
    const [x1, y1] = routeCoords[i];
    const [x2, y2] = routeCoords[i + 1];
    if (x1 === x2 && y1 === y2) continue;

    const dx = (x2 - x1) * cosLat;
    const dy = y2 - y1;
    const px = (carLng - x1) * cosLat;
    const py = carLat - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) continue;

    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
    const projLng = x1 + t * (x2 - x1);
    const projLat = y1 + t * (y2 - y1);

    const errX = (carLng - projLng) * cosLat;
    const errY = carLat - projLat;
    const distSq = errX * errX + errY * errY;

    let score = distSq;
    if (typeof carHeading === 'number' && Number.isFinite(carHeading)) {
      const segBearing = calculateBearing(y1, x1, y2, x2);
      const angleDiff = Math.abs(((segBearing - carHeading + 540) % 360) - 180);
      if (angleDiff > 110) {
        const penaltyDeg = 25 / 111320;
        score += penaltyDeg * penaltyDeg;
      }
    }

    if (score < bestScore) {
      bestScore = score;
      bestDistSq = distSq;
      bestIdx = i;
      bestProjLng = projLng;
      bestProjLat = projLat;
    }
  }

  const distMeters = Math.sqrt(bestDistSq) * 111320;
  if (distMeters > 45) {
    return routeCoords;
  }

  const remaining = routeCoords.slice(bestIdx + 1);
  if (remaining.length === 0) {
    return [[bestProjLng, bestProjLat], routeCoords[routeCoords.length - 1]];
  }

  return [[bestProjLng, bestProjLat], ...remaining];
}

function computeRemainingRouteMetrics(
  routeCoords: number[][] | null,
  carLng: number,
  carLat: number,
  totalDurationSec?: number | null,
  totalDistanceMeters?: number | null
): { remainingKm: number; remainingMin: number } | null {
  if (!routeCoords || routeCoords.length < 2) return null;
  if (!Number.isFinite(carLng) || !Number.isFinite(carLat)) return null;

  const trimmed = trimRouteFromPosition(routeCoords, carLng, carLat);
  const coords = trimmed && trimmed.length >= 2 ? trimmed : routeCoords;

  let remMeters = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const [lng1, lat1] = coords[i];
    const [lng2, lat2] = coords[i + 1];
    remMeters += calculateDirectDistance(lat1, lng1, lat2, lng2) * 1000;
  }

  const remainingKm = Number(Math.max(0.1, remMeters / 1000).toFixed(2));
  let remainingMin = Math.max(1, Math.ceil((remainingKm / 28) * 60));

  if (
    totalDistanceMeters &&
    totalDistanceMeters > 20 &&
    totalDurationSec &&
    totalDurationSec > 0
  ) {
    const ratio = Math.min(1, Math.max(0.03, remMeters / totalDistanceMeters));
    remainingMin = Math.max(1, Math.ceil((totalDurationSec * ratio) / 60));
  }

  return { remainingKm, remainingMin };
}



const formatCurrency = (val?: number | string | null): string => {
  const num = Number(val || 0);
  if (isNaN(num)) return '0';
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const formatWaitTime = (seconds: number = 0): string => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
};

const formatImageUrl = (path?: string | null): string | undefined => {
  if (!path) return undefined;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${CLEAN_BASE_URL}${cleanPath}`;
};

function lerp(start: number, end: number, amt: number): number {
  return (1 - amt) * start + amt * end;
}

export function Home() {
  const { t, i18n } = useTranslation();

  const { driver, refreshDriverProfile } = useAuth();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const audioRecorder = useAudioRecorder();
  const route = useRoute<any>();
  const isMountedRef = useRef(true);
  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  const [isOnline, setIsOnline] = useState(false);
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isMapReady, setIsMapReady] = useState(false);

  const [incomingRide, setIncomingRide] = useState<IncomingRideData | null>(null);
  const [queuedOfferData, setQueuedOfferData] = useState<IncomingRideData | null>(null);
  const [rideState, setRideState] = useState<RideState>('idle');
  const [activeRideId, setActiveRideId] = useState<string | null>(null);
  const [sharedGroup, setSharedGroup] = useState<SharedGroupPayload | null>(null);
  const sharedGroupRef = useRef<SharedGroupPayload | null>(null);
  const [isTogglingShared, setIsTogglingShared] = useState(false);
  const [sharedModalRideId, setSharedModalRideId] = useState<string | null>(null);
  const [sharedModalPassengerName, setSharedModalPassengerName] = useState<string | null>(null);
  const [sharedModalPassengerPhoto, setSharedModalPassengerPhoto] = useState<string | null>(null);
  const [completedInfo, setCompletedInfo] = useState<CompletedRideInfo | null>(null);
  const [driverEta, setDriverEta] = useState<number | null>(null);
  const [remainingDistanceKm, setRemainingDistanceKm] = useState<number | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<number[][] | null>(null);
  const carAnnotationRef = useRef<Mapbox.PointAnnotation>(null);
  const driverEtaRef = useRef<number | null>(null);
  const remainingDistanceKmRef = useRef<number | null>(null);
  const routeTotalDurationSecRef = useRef<number | null>(null);
  const routeTotalDistanceMetersRef = useRef<number | null>(null);
  const lastRoutePolylineBroadcastAtRef = useRef<number>(0);

  const [isChatVisible, setIsChatVisible] = useState(false);
  const [isCallVisible, setIsCallVisible] = useState(false);
  const [callDirection, setCallDirection] = useState<CallDirection>('outgoing');
  const [activeCallLogId, setActiveCallLogId] = useState<string | null>(null);
  const [callRideId, setCallRideId] = useState<string>('');
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [finishedRideId, setFinishedRideId] = useState<string | null>(null);
  const [finishedTargetName, setFinishedTargetName] = useState<string>('');
  const [finishedRideSummary, setFinishedRideSummary] = useState<any>(null);
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [showFinishOtpModal, setShowFinishOtpModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [showSosModal, setShowSosModal] = useState(false);
  const [showNavSheet, setShowNavSheet] = useState(false);
  const [currentStopIndex, setCurrentStopIndex] = useState(0);
  const [isVoiceAssistEnabled, setIsVoiceAssistEnabled] = useState<boolean>(true);
  const [todayEarnings, setTodayEarnings] = useState<number>(0);
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [serviceFilters, setServiceFilters] = useState({ RIDE: true, DELIVERY: true, RENTAL: true });

  const [routeSteps, setRouteSteps] = useState<any[]>([]);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const OFFER_DURATION_SEC = 25;
  const OFFER_DURATION_MS = OFFER_DURATION_SEC * 1000;
  const [timeLeft, setTimeLeft] = useState(OFFER_DURATION_SEC);
  const offerExpiresAtRef = useRef<number | null>(null);
  const activeOfferRideIdRef = useRef<string | null>(null);
  const dismissedOfferIdsRef = useRef({} as { [rideId: string]: number });
  const markOfferDismissed = (rideId?: string | null) => {
    if (!rideId) return;
    const now = Date.now();
    const map = dismissedOfferIdsRef.current;
    Object.keys(map).forEach((id) => {
      if (now - map[id] > 180000) delete map[id];
    });
    map[String(rideId)] = now;
  };
  const isOfferDismissed = (rideId?: string | null): boolean => {
    if (!rideId) return false;
    const key = String(rideId);
    const map = dismissedOfferIdsRef.current;
    const ts = map[key];
    if (!ts) return false;
    if (Date.now() - ts > 180000) {
      delete map[key];
      return false;
    }
    return true;
  };

  const rideStateRef = useRef(rideState);
  const incomingRideRef = useRef(incomingRide);
  const queuedOfferDataRef = useRef(queuedOfferData);
  const activeRideIdRef = useRef(activeRideId);
  const isOnlineRef = useRef(isOnline);
  const serviceFiltersRef = useRef(serviceFilters);
  const lastDriverCoordsRef = useRef<{ latitude: number; longitude: number; heading: number } | null>(null);
  const routeCoordinatesRef = useRef<number[][] | null>(null);
  const lastRouteFetchRef = useRef<{ time: number; state: string; rideId: string | null; stopIdx: number }>({
    time: 0,
    state: '',
    rideId: null,
    stopIdx: 0,
  });
  const [mapCameraHeading, setMapCameraHeading] = useState(0);
  const [snappedCarPos, setSnappedCarPos] = useState<{ latitude: number; longitude: number; heading: number } | null>(null);
  const { speakInstruction: playBilingualVoice, resetVoiceHistory, stopVoice } = useBilingualVoice();
  const alertPlayerRef = useRef<any>(null);

  useEffect(() => {
    routeCoordinatesRef.current = routeCoordinates;
  }, [routeCoordinates]);

  useEffect(() => { rideStateRef.current = rideState; }, [rideState]);
  useEffect(() => { incomingRideRef.current = incomingRide; }, [incomingRide]);
  useEffect(() => { queuedOfferDataRef.current = queuedOfferData; }, [queuedOfferData]);
  useEffect(() => { activeRideIdRef.current = activeRideId; }, [activeRideId]);
  useEffect(() => { isOnlineRef.current = isOnline; }, [isOnline]);
  useEffect(() => { serviceFiltersRef.current = serviceFilters; }, [serviceFilters]);

  const panY = useRef(new Animated.Value(0)).current;
  const isExpandedRef = useRef(true);
  const [isSheetExpanded, setIsSheetExpanded] = useState(true);
  const [sheetHeight, setSheetHeight] = useState(380);

  const collapsedBottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 20);
  const maxCollapsedY = Math.max(100, sheetHeight - 96 - collapsedBottomPadding);
  const maxCollapsedYRef = useRef(maxCollapsedY);
  useEffect(() => { maxCollapsedYRef.current = maxCollapsedY; }, [maxCollapsedY]);

  const snapToState = useCallback((toExpanded: boolean) => {
    isExpandedRef.current = toExpanded;
    setIsSheetExpanded(toExpanded);
    const targetY = toExpanded ? 0 : maxCollapsedYRef.current;
    Animated.spring(panY, {
      toValue: targetY,
      useNativeDriver: true,
      bounciness: 4,
      speed: 12,
    }).start();
  }, [panY]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gestureState) => {
        const maxLimit = maxCollapsedYRef.current;
        let newY = isExpandedRef.current ? gestureState.dy : maxLimit + gestureState.dy;
        if (newY < 0) newY = 0;
        if (newY > maxLimit) newY = maxLimit;
        panY.setValue(newY);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dy > 50 || gestureState.vy > 0.5) {
          snapToState(false);
        } else if (gestureState.dy < -50 || gestureState.vy < -0.5) {
          snapToState(true);
        } else {
          snapToState(isExpandedRef.current);
        }
      },
    })
  ).current;

  const cameraRef = useRef<Mapbox.Camera>(null);
  const locationWatcherRef = useRef<Location.LocationSubscription | null>(null);
  const acceptTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCameraUpdateRef = useRef<number>(0);
  const isChatVisibleRef = useRef(isChatVisible);

  const [waitTimeLeft, setWaitTimeLeft] = useState(300);
  const [canCancelNoShow, setCanCancelNoShow] = useState(false);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isLowBattery, setIsLowBattery] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const fitMapBounds = useCallback((
    driverLng: number,
    driverLat: number,
    targetLng: number,
    targetLat: number
  ) => {
    if (!cameraRef.current || !isMapReady) return;

    const minLng = Math.min(driverLng, targetLng);
    const maxLng = Math.max(driverLng, targetLng);
    const minLat = Math.min(driverLat, targetLat);
    const maxLat = Math.max(driverLat, targetLat);

    try {
      cameraRef.current.setCamera({
        bounds: {
          ne: [maxLng, maxLat],
          sw: [minLng, minLat],
          paddingTop: 120,
          paddingBottom: 280,
          paddingLeft: 50,
          paddingRight: 50,
        },
        animationDuration: 1200,
      });
    } catch (err) {}
  }, [isMapReady]);

  const stops = incomingRide?.stops || [];
  const isNavigatingToStop = currentStopIndex < stops.length;
  const displayPassengerName = incomingRide?.guestName || incomingRide?.passengerName || 'Passageiro';
  const isRideActive = ['accepted', 'arrived', 'in_progress'].includes(rideState);

  const mapStyle = useMemo(() => {
    const hour = new Date().getHours();
    return (hour >= 19 || hour < 6) ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/streets-v12';
  }, []);

  const navDestination = useMemo(() => {
    if (!incomingRide) return null;

    const isHeadingToDestination = rideState === 'in_progress';
    const pLat = Number(incomingRide.pickupLat);
    const pLng = Number(incomingRide.pickupLng);
    const dLat = Number(incomingRide.destinationLat);
    const dLng = Number(incomingRide.destinationLng);

    const destLat = isHeadingToDestination ? (isNaN(dLat) ? BISSAU_CENTER_LAT : dLat) : (isNaN(pLat) ? BISSAU_CENTER_LAT : pLat);
    const destLng = isHeadingToDestination ? (isNaN(dLng) ? BISSAU_CENTER_LNG : dLng) : (isNaN(pLng) ? BISSAU_CENTER_LNG : pLng);

    return {
      latitude: destLat,
      longitude: destLng,
      title: isHeadingToDestination ? 'Destino Final (Desembarque)' : 'Local de Embarque (Buscar Passageiro)',
      address: isHeadingToDestination ? (incomingRide.destinationAddress || 'Destino do Passageiro') : (incomingRide.originAddress || 'Ponto de Encontro'),
    };
  }, [incomingRide, rideState]);

  const resetDriverState = useCallback(async () => {
    Vibration.cancel();
    if (acceptTimeoutRef.current) clearTimeout(acceptTimeoutRef.current);
    await AsyncStorage.multiRemove([STORAGE_ACTIVE_RIDE_ID, STORAGE_ACTIVE_RIDE_DATA, STORAGE_ACTIVE_RIDE_STATE, STORAGE_ACTIVE_RIDE_ROUTE]);
    if (!isMountedRef.current) return;

    rideStateRef.current = 'idle';
    activeRideIdRef.current = null;
    incomingRideRef.current = null;

    setRideState('idle');
    setActiveRideId(null);
    setIncomingRide(null);
    setQueuedOfferData(null);
    setCompletedInfo(null);
    setFinishedRideSummary(null);
    setDriverEta(null);
    setRemainingDistanceKm(null);
    driverEtaRef.current = null;
    remainingDistanceKmRef.current = null;
    routeTotalDurationSecRef.current = null;
    routeTotalDistanceMetersRef.current = null;
    setRouteCoordinates(null);
    setIsChatVisible(false);
    setShowCancelModal(false);
    setShowRatingModal(false);
    setShowReceiptModal(false);
    setShowOtpModal(false);
    setShowFinishOtpModal(false);
    sharedGroupRef.current = null;
    setSharedGroup(null);
    setSharedModalRideId(null);
    setSharedModalPassengerName(null);
    setSharedModalPassengerPhoto(null);
    setIsLoading(false);
    setShowNavSheet(false);
    snapToState(true);
  }, [snapToState]);

  const profileImageUrl = formatImageUrl(driver?.profilePicture || undefined);

  const persistActiveRideState = async (
    rideData: IncomingRideData | null,
    state: RideState,
    rideId: string | null,
    coordsToCache?: number[][] | null
  ) => {
    try {
      if (rideData && rideId && state !== 'idle' && state !== 'completed') {
        const pairs: [string, string][] = [
          [STORAGE_ACTIVE_RIDE_ID, rideId],
          [STORAGE_ACTIVE_RIDE_DATA, JSON.stringify(rideData)],
          [STORAGE_ACTIVE_RIDE_STATE, state],
        ];
        if (Array.isArray(coordsToCache) && coordsToCache.length >= 2) {
          pairs.push([STORAGE_ACTIVE_RIDE_ROUTE, JSON.stringify(coordsToCache)]);
        }
        await AsyncStorage.multiSet(pairs);
      } else {
        await AsyncStorage.multiRemove([STORAGE_ACTIVE_RIDE_ID, STORAGE_ACTIVE_RIDE_DATA, STORAGE_ACTIVE_RIDE_STATE, STORAGE_ACTIVE_RIDE_ROUTE]);
      }
    } catch (err) {}
  };

  const lastActiveRideSyncRef = useRef<number>(0);
  const syncActiveRideWithServer = useCallback(async () => {
    const nowSync = Date.now();
    if (nowSync - lastActiveRideSyncRef.current < 2500) return;
    lastActiveRideSyncRef.current = nowSync;
    try {
      if (!api || typeof api.get !== 'function') return;
      const response = await api.get('/drivers/active-ride').catch(() => null);

      // 🛡️ PROTEÇÃO CRÍTICA: Se a rede falhou ou o token ainda não carregou (response === null),
      // NÃO apague o estado local que foi restaurado do AsyncStorage!
      if (!response || !response.data) {
        return;
      }

      if (isMountedRef.current) {
        const activeRide = response.data.ride;
        if (activeRide?.sharedGroup && Array.isArray(activeRide.sharedGroup.rides) && activeRide.sharedGroup.rides.length > 0) {
          sharedGroupRef.current = activeRide.sharedGroup;
          setSharedGroup(activeRide.sharedGroup);
        } else {
          sharedGroupRef.current = null;
          setSharedGroup(null);
        }

        // Só reseta se o servidor respondeu HTTP 200 confirmando que NÃO há corrida ativa
        if (!activeRide || activeRide.status === 'CANCELLED' || activeRide.status === 'COMPLETED') {
          const prevLocalRideId = activeRideIdRef.current;
          const lastRide = response.data.lastRide;
          if (rideStateRef.current !== 'idle' || prevLocalRideId !== null) {
            await resetDriverState();
            const terminalId = String(lastRide?.id || prevLocalRideId || '');
            const isPassengerCancelled =
              lastRide?.status === 'CANCELLED' &&
              String(lastRide?.cancelledBy || '').toUpperCase() === 'PASSENGER';
            if (isPassengerCancelled && terminalId) {
              const terminalKey = '@nobai245:last_notified_terminal_ride';
              const alreadyNotified = await AsyncStorage.getItem(terminalKey).catch(() => null);
              if (alreadyNotified !== terminalId) {
                await AsyncStorage.setItem(terminalKey, terminalId).catch(() => {});
                Alert.alert(
                  'Corrida Cancelada ⚠️',
                  lastRide?.cancelReason || 'O passageiro cancelou a corrida.',
                  [{ text: 'OK', style: 'default' }]
                );
              }
            }
          }
          return;
        }

        const mappedState: RideState =
          activeRide.status === 'ACCEPTED' ? 'accepted' :
          activeRide.status === 'ARRIVED' ? 'arrived' :
          activeRide.status === 'IN_PROGRESS' ? 'in_progress' : 'idle';

        if (mappedState !== 'idle') {
          let rawStops = activeRide.stops;
          if (typeof rawStops === 'string') {
            try { rawStops = JSON.parse(rawStops); } catch { rawStops = []; }
          }

          let stopsArray: any[] = [];
          if (Array.isArray(rawStops) && rawStops.length > 0) {
            stopsArray = rawStops.map((s: any, idx: number) => ({
              ...s,
              id: s.id || `stop_${idx}`,
              lat: Number(s.lat ?? s.latitude),
              lng: Number(s.lng ?? s.longitude),
              address: s.address || s.name || `Parada ${idx + 1}`,
              status: s.status || 'PENDING'
            }));
          }

          const cached = incomingRideRef.current;
          const formattedActiveData: IncomingRideData = {
            ...cached,
            rideId: activeRide.id,
            pickupReferencePoint: activeRide.pickupReferencePoint || activeRide.referencePoint || cached?.pickupReferencePoint || '',
            extraStopReferencePoint: activeRide.extraStopReferencePoint || cached?.extraStopReferencePoint || '',
            dropoffReferencePoint: activeRide.dropoffReferencePoint || cached?.dropoffReferencePoint || '',
            referencePoint: activeRide.referencePoint || cached?.referencePoint || '',
            passengerId: activeRide.passengerId || cached?.passengerId || '',
            passengerName: activeRide.passenger?.fullName || activeRide.passengerName || cached?.passengerName || 'Passageiro',
            passengerPhone: activeRide.passenger?.phone || activeRide.passengerPhone || cached?.passengerPhone,
            passengerPhoto: activeRide.passenger?.profilePicture || activeRide.passengerPhoto || cached?.passengerPhoto,
            passengerRating: Number(activeRide.passenger?.ratingAverage || activeRide.passengerRating || cached?.passengerRating || 5.0),
            pickupLat: Number(activeRide.originLat ?? activeRide.pickupLat ?? cached?.pickupLat ?? 0),
            pickupLng: Number(activeRide.originLng ?? activeRide.pickupLng ?? cached?.pickupLng ?? 0),
            originAddress: activeRide.originAddress || cached?.originAddress,
            destinationLat: Number(activeRide.destinationLat ?? cached?.destinationLat ?? 0),
            destinationLng: Number(activeRide.destinationLng ?? cached?.destinationLng ?? 0),
            destinationAddress: activeRide.destinationAddress || cached?.destinationAddress,
            priceXof: Number(activeRide.priceXof ?? activeRide.fareXOF ?? cached?.priceXof ?? 0),
            distanceKm: Number(activeRide.distanceKm ?? cached?.distanceKm ?? 0),
            durationMin: Number(activeRide.durationMin ?? cached?.durationMin ?? 0),
            paymentMethod: activeRide.paymentMethod || cached?.paymentMethod || 'CASH',
            isShared: Boolean(activeRide.isShared ?? cached?.isShared),
            seatsRequested: Math.max(1, Number(activeRide.seatsRequested ?? cached?.seatsRequested ?? 1)),
            sharedDiscountPercent: Number(activeRide.sharedDiscountPercent ?? cached?.sharedDiscountPercent ?? 0),
            sharedGroupId: activeRide.sharedGroupId || cached?.sharedGroupId || null,
            sharedGroup: activeRide.sharedGroup || null,
            serviceType: activeRide.serviceType || cached?.serviceType || 'RIDE',
            vehicleType: activeRide.vehicleType || cached?.vehicleType,
            startOtp: activeRide.startOtp || activeRide.otpPin || cached?.startOtp,
            hasStartPin: activeRide.hasStartPin !== undefined ? Boolean(activeRide.hasStartPin) : (cached?.hasStartPin !== undefined ? Boolean(cached.hasStartPin) : true),
            hasFinishPin: (activeRide.serviceType || cached?.serviceType) === 'DELIVERY' ? (activeRide.hasFinishPin !== undefined ? Boolean(activeRide.hasFinishPin) : (cached?.hasFinishPin !== undefined ? Boolean(cached.hasFinishPin) : true)) : false,
            guestName: activeRide.guestName || cached?.guestName,
            guestPhone: activeRide.guestPhone || cached?.guestPhone,
            deliveryNotes: activeRide.deliveryNotes || cached?.deliveryNotes,
            recipientName: activeRide.recipientName || cached?.recipientName,
            stops: stopsArray.length > 0 ? stopsArray : (cached?.stops || []),
          };

          activeRideIdRef.current = activeRide.id;
          rideStateRef.current = mappedState;
          incomingRideRef.current = formattedActiveData;
          isOnlineRef.current = true;

          setActiveRideId(activeRide.id);
          setRideState(mappedState);
          setIncomingRide(formattedActiveData);
          setIsOnline(true);

          await persistActiveRideState(formattedActiveData, mappedState, activeRide.id);

          if (socket && socket.connected) {
            socket.emit('ride:join', { rideId: activeRide.id });
          }
        }
      }
    } catch (err) {}
  }, [resetDriverState]);

  // 🛡️ RESTAURAÇÃO LOCAL INSTANTÂNEA NO INÍCIO + REVALIDAÇÃO NO SERVIDOR
  useEffect(() => {
    async function restoreLocalState() {
      try {
        const storedRideId = await AsyncStorage.getItem(STORAGE_ACTIVE_RIDE_ID);
        const storedRideData = await AsyncStorage.getItem(STORAGE_ACTIVE_RIDE_DATA);
        const storedRideState = await AsyncStorage.getItem(STORAGE_ACTIVE_RIDE_STATE);
        const storedRideRoute = await AsyncStorage.getItem(STORAGE_ACTIVE_RIDE_ROUTE);

        const storedOnlineIntent = await AsyncStorage.getItem(STORAGE_DRIVER_ONLINE_INTENT);

        if (storedRideId && storedRideData && storedRideState && isMountedRef.current) {
          const parsedData = JSON.parse(storedRideData);
          const restoredState = storedRideState as RideState;

          activeRideIdRef.current = storedRideId;
          rideStateRef.current = restoredState;
          incomingRideRef.current = parsedData;

          setActiveRideId(storedRideId);
          setIncomingRide(parsedData);
          setRideState(restoredState);

          if (storedRideRoute) {
            try {
              const cachedCoords = JSON.parse(storedRideRoute);
              if (Array.isArray(cachedCoords) && cachedCoords.length >= 2) {
                setRouteCoordinates(cachedCoords);
              }
            } catch {}
          }

          if (['accepted', 'arrived', 'in_progress'].includes(restoredState)) {
            isOnlineRef.current = true;
            setIsOnline(true);
            await connectDriverSocket();
            const oLat = Number(parsedData.pickupLat);
            const oLng = Number(parsedData.pickupLng);
            const dLat = Number(parsedData.destinationLat);
            const dLng = Number(parsedData.destinationLng);
            if (!isNaN(oLat) && !isNaN(oLng) && !isNaN(dLat) && !isNaN(dLng) && oLat !== 0 && dLat !== 0) {
              fetchMapboxRoute(oLng, oLat, dLng, dLat);
            }
          }
        }
      } catch (err) {}

      await syncActiveRideWithServer();

      if (isMountedRef.current && !activeRideIdRef.current) {
        const wantsOnline = await AsyncStorage.getItem(STORAGE_DRIVER_ONLINE_INTENT).catch(() => null);
        if (wantsOnline === 'true' && !isOnlineRef.current) {
          startTracking();
        }
      }
    }

    restoreLocalState();
  }, [syncActiveRideWithServer]);

  // 🛡️ RECONEXÃO E SINCRONIZAÇÃO AO VOLTAR DO SEGUNDO PLANO (APPSTATE)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextAppState) => {
      if (nextAppState === 'active' && isMountedRef.current) {
        try {
          if (isOnlineRef.current || activeRideIdRef.current) {
            await connectDriverSocket();
            const currentRideId = activeRideIdRef.current;
            if (socket && socket.connected && currentRideId) {
              socket.emit('ride:join', { rideId: currentRideId });
              socket.emit('join_room', currentRideId);
              socket.emit('join_room', `ride_${currentRideId}`);
            }
          }
          await syncActiveRideWithServer();
          setTimeout(() => {
            if (isMountedRef.current) {
              syncActiveRideWithServer();
            }
          }, 1200);
        } catch (err) {}
      }
    });

    return () => {
      subscription.remove();
    };
  }, [syncActiveRideWithServer]);

  // 🛡️ PERSISTÊNCIA AUTOMÁTICA INDEPENDENTE DO GPS
  useEffect(() => {
    if (['accepted', 'arrived', 'in_progress'].includes(rideState) && activeRideId && incomingRide) {
      persistActiveRideState(incomingRide, rideState, activeRideId, routeCoordinates);
    }
  }, [rideState, activeRideId, incomingRide]);

  // 🛡️ WATCHDOG DE SINCRONIZAÇÃO CONTÍNUA DURANTE CORRIDA ATIVA (6s)
  useEffect(() => {
    if (!['accepted', 'arrived', 'in_progress'].includes(rideState)) return;

    const rideWatchdog = setInterval(() => {
      if (isMountedRef.current) {
        if (socket && !socket.connected) {
          connectDriverSocket().catch(() => {});
        }
        syncActiveRideWithServer();
      }
    }, 6000);

    return () => clearInterval(rideWatchdog);
  }, [rideState, syncActiveRideWithServer]);
  const handleRideCancelled = useCallback(async (data: { cancelledBy?: string; rideId?: string; reason?: string }) => {
    if (!isMountedRef.current) return;
    setIsLoading(false);

    if (data.rideId && queuedOfferDataRef.current && data.rideId === queuedOfferDataRef.current.rideId) {
      setQueuedOfferData(null);
      return;
    }

    const currentShared = sharedGroupRef.current;
    if (
      data.rideId &&
      currentShared &&
      currentShared.rides.some((r) => r.rideId === data.rideId) &&
      currentShared.rides.length > 1
    ) {
      Vibration.vibrate([0, 200, 100, 200]);
      const cancelledPax = currentShared.rides.find((r) => r.rideId === data.rideId);
      lastActiveRideSyncRef.current = 0;
      await syncActiveRideWithServer();
      Alert.alert(
        'Passageiro Cancelou',
        `${cancelledPax?.passengerFirstName || 'Um passageiro'} cancelou a parte dele na corrida partilhada. Os demais passageiros continuam ativos.`,
        [{ text: 'OK', style: 'default' }]
      );
      return;
    }

    if (!data.rideId || data.rideId === activeRideIdRef.current) {
      Vibration.vibrate([0, 300, 100, 300]);
      await resetDriverState();

      if (data.cancelledBy === 'PASSENGER') {
        const cancelledId = String(data.rideId || '');
        if (cancelledId) {
          AsyncStorage.setItem('@nobai245:last_notified_terminal_ride', cancelledId).catch(() => {});
        }
        Alert.alert(
          'Corrida Cancelada ⚠️',
          data.reason || 'O passageiro cancelou a corrida.',
          [{ text: 'OK', style: 'default' }]
        );
      }
    }
  }, [resetDriverState, syncActiveRideWithServer]);

  const fetchTodayEarnings = useCallback(async () => {
    try {
      if (!api || typeof api.get !== 'function') return;
      const response = await api.get('/drivers/finance');
      if (response?.data && isMountedRef.current) {
        setTodayEarnings(Number(response.data.todayEarned ?? response.data.totalEarned ?? 0));
      }
    } catch (err) {}
  }, []);

  useEffect(() => { fetchTodayEarnings(); }, [fetchTodayEarnings, rideState]);

  useEffect(() => {
    if (!isOnline) return;
    const t1 = setTimeout(() => { carAnnotationRef.current?.refresh(); }, 150);
    const t2 = setTimeout(() => { carAnnotationRef.current?.refresh(); }, 600);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isOnline, (driver as any)?.vehicleType, (driver as any)?.carColor, (driver as any)?.vehicleColor]);

  useEffect(() => {
    if (driver?.id && typeof registerForPushNotifications === 'function') registerForPushNotifications(driver.id);
  }, [driver?.id]);

  useEffect(() => {
    let sub: any = null;
    async function checkBattery() {
      try {
        if (typeof Battery?.getBatteryLevelAsync === 'function') {
          const level = await Battery.getBatteryLevelAsync();
          if (level !== null && level >= 0 && isMountedRef.current) {
            setBatteryLevel(level);
            setIsLowBattery(level > 0 && level <= 0.15);
          }
        }
        if (typeof Battery?.addBatteryLevelListener === 'function') {
          sub = Battery.addBatteryLevelListener(({ batteryLevel: lvl }) => {
            if (isMountedRef.current) {
              setBatteryLevel(lvl);
              setIsLowBattery(lvl > 0 && lvl <= 0.15);
            }
          });
        }
      } catch (e) {}
    }
    checkBattery();
    return () => { if (sub?.remove) sub.remove(); };
  }, []);

  useEffect(() => {
    isChatVisibleRef.current = isChatVisible;
    if (isChatVisible) setUnreadCount(0);
  }, [isChatVisible]);

  const seenChatMsgIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!socket) return;
    const handleChatMessage = (data: any) => {
      if (!data) return;
      if (data?.sender === 'driver' || data?.senderRole === 'driver' || data?.senderType === 'DRIVER') return;
      const msgKey = String(data?.id || data?.clientTempId || ((data?.rideId || '') + '-' + (data?.text || data?.message || '') + '-' + (data?.audioDuration || '')));
      if (seenChatMsgIdsRef.current.has(msgKey)) return;
      seenChatMsgIdsRef.current.add(msgKey);
      if (seenChatMsgIdsRef.current.size > 100) {
        const first = seenChatMsgIdsRef.current.values().next().value;
        if (first) seenChatMsgIdsRef.current.delete(first);
      }

      if (!isChatVisibleRef.current) {
        setUnreadCount((prev) => prev + 1);
        try { Vibration.vibrate(200); } catch (e) {}
        if (isVoiceAssistEnabled) {
          speakText(data?.audioUrl || data?.audio ? 'Nova mensagem de áudio do passageiro.' : 'Nova mensagem do passageiro.', false);
        }
      }
    };
    socket.on('chat:receive_message', handleChatMessage);
    const handleIncomingVoiceCall = (data: any) => {
      if (!data?.rideId) return;
      setIsCallVisible((prevOpen) => {
        if (prevOpen) return prevOpen;
        setCallRideId(String(data.rideId));
        setCallDirection('incoming');
        setActiveCallLogId(data.callLogId || null);
        return true;
      });
    };
    socket.on('call:incoming', handleIncomingVoiceCall);
    return () => {
      socket.off('chat:receive_message', handleChatMessage);
      socket.off('call:incoming', handleIncomingVoiceCall);
    };
  }, [socket, isVoiceAssistEnabled]);

  useEffect(() => {
    let heartbeatInterval: ReturnType<typeof setInterval>;
    if (isOnline) {
      heartbeatInterval = setInterval(async () => {
        if (!socket || !socket.connected) {
          await connectDriverSocket();
        }

        if (socket && socket.connected && driver?.id && isOnlineRef.current) {
          const curLat = lastDriverCoordsRef.current?.latitude ?? location?.coords?.latitude;
          const curLng = lastDriverCoordsRef.current?.longitude ?? location?.coords?.longitude;
          const curHeading = lastDriverCoordsRef.current?.heading ?? location?.coords?.heading ?? 0;

          if (typeof curLat === 'number' && typeof curLng === 'number' && curLat !== 0 && curLng !== 0) {
            AsyncStorage.setItem(
              '@nobai245:lastDriverCoords',
              JSON.stringify({ latitude: curLat, longitude: curLng, heading: curHeading, speed: 0, updatedAt: Date.now() })
            ).catch(() => {});

            socket.emit('driver:online', {
              driverId: driver.id,
              latitude: curLat,
              longitude: curLng,
              lat: curLat,
              lng: curLng,
              heading: curHeading,
              speed: 0,
            });
            socket.emit('driver:location_update', {
              driverId: driver.id,
              rideId: activeRideIdRef.current || undefined,
              latitude: curLat,
              longitude: curLng,
              heading: curHeading,
              speed: 0,
            });
          } else {
            socket.emit('driver:online', { driverId: driver.id });
          }
        }

        if (activeRideIdRef.current) {
          try {
            const res = await api.get('/drivers/active-ride').catch(() => null);
            if (res?.data?.ride && isMountedRef.current) {
              const serverStatus = res.data.ride.status;
              if (serverStatus === 'CANCELLED' || serverStatus === 'COMPLETED') {
                syncActiveRideWithServer();
              }
            }
          } catch (e) {}
        }
      }, 8000);
    }
    return () => { if (heartbeatInterval) clearInterval(heartbeatInterval); };
  }, [isOnline, driver?.id, syncActiveRideWithServer]);

  useEffect(() => {
    AsyncStorage.getItem('@nobai245:driver_voice_assist')
      .then((val) => {
        if (val !== null) setIsVoiceAssistEnabled(val === 'true');
      })
      .catch(() => {});
  }, []);

  const toggleVoiceAssist = async () => {
    const nextState = !isVoiceAssistEnabled;
    setIsVoiceAssistEnabled(nextState);
    await AsyncStorage.setItem('@nobai245:driver_voice_assist', String(nextState)).catch(() => {});
    if (nextState) speakText('Assistência de voz do motorista ativada');
  };

  const announcedDriverStateKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (rideState === 'idle') {
      announcedDriverStateKeyRef.current = null;
      return;
    }
    if (!isVoiceAssistEnabled) return;

    const rideKey = activeRideId || incomingRide?.rideId || 'active';
    const stateDedupKey = `${rideKey}:${rideState}`;
    if (announcedDriverStateKeyRef.current === stateDedupKey) return;
    announcedDriverStateKeyRef.current = stateDedupKey;

    const rawCategory = String((incomingRide as any)?.vehicleType || (driver as any)?.vehicleType || '').toUpperCase();
    const rawService = String((incomingRide as any)?.serviceType || '').toUpperCase();
    const isMotoRide = rawCategory.includes('MOTO');
    const isDeliveryRide = rawService.includes('ENTREGA') || rawService.includes('DELIVERY') || rawCategory.includes('ENTREGA');

    if (rideState === 'accepted') {
      const passengerName = incomingRide?.passengerName ? `de ${incomingRide.passengerName} ` : '';
      const label = isDeliveryRide ? 'Entrega aceita. Siga para a coleta' : 'Corrida aceita. Siga para o ponto de embarque';
      speakText(
        `${label} ${passengerName}em ${incomingRide?.originAddress || 'local indicado'}.`,
        true
      );
      triggerHapticFeedback('NEW_OFFER');
    } else if (rideState === 'arrived') {
      const arrivalPrompt = isDeliveryRide
        ? 'Você chegou ao local de coleta. Retire a encomenda e confirme o código PIN.'
        : isMotoRide
        ? 'Você chegou ao local de embarque. Aguarde o passageiro, confirme o código PIN e entregue o capacete.'
        : 'Você chegou ao local de embarque. Aguarde o passageiro, confirme o código PIN e lembre-o de utilizar o cinto de segurança.';
      speakText(arrivalPrompt);
      triggerHapticFeedback('ARRIVED');
    } else if (rideState === 'in_progress') {
      const startLabel = isDeliveryRide ? 'Entrega iniciada com destino a' : 'Viagem iniciada com destino a';
      speakText(
        `${startLabel} ${incomingRide?.destinationAddress || 'destino final'}. Boa viagem e conduza com segurança.`
      );
      triggerHapticFeedback('BUTTON_PRESS');
    }
  }, [
    rideState,
    activeRideId,
    incomingRide?.rideId,
    incomingRide?.passengerName,
    incomingRide?.originAddress,
    incomingRide?.destinationAddress,
    isVoiceAssistEnabled,
  ]);

  useEffect(() => {
  async function setupBissauOfflineMap() {
    try {
      const packs = await Mapbox.offlineManager.getPacks();
      const exists = packs.some(p => p.name === 'bissau_city_map');
      if (!exists) {
        const netState = await NetInfo.fetch().catch(() => null);
        if (netState?.type !== 'wifi') return;
        await Mapbox.offlineManager.createPack(
          {
            name: 'bissau_city_map',
            styleURL: Mapbox.StyleURL.Street,
            minZoom: 11,
            maxZoom: 15,
            bounds: [[-15.65, 11.80], [-15.50, 11.92]],
          },
          (pack, status) => {
            if (status?.state === 'complete') {
              console.log('✅ [OFFLINE_MAP] Mapa de Bissau salvo offline (Wi-Fi).');
            }
          },
          (pack, error) => {
            console.warn('⚠️ [OFFLINE_MAP] Erro ao baixar mapa offline:', error);
          }
        );
      }
    } catch (error) {}
  }
  setupBissauOfflineMap();
}, []);
  useEffect(() => {
    if (!socket) return;

    const handleOnlineFailed = (data: { reason?: string; message?: string }) => {
      AsyncStorage.setItem(STORAGE_DRIVER_ONLINE_INTENT, 'false').catch(() => {});
      setIsOnline(false);
      refreshDriverProfile().catch(() => {});
      Alert.alert('Carteira com Saldo Insuficiente 💳', data.message || 'Você precisa de no mínimo 1.000 XOF na carteira para ficar online.', [
        { text: 'Agora Não', style: 'cancel' },
        { text: 'Recarregar Carteira', onPress: () => navigation.navigate('Wallet') }
      ]);
    };

    const handleForcedOffline = (data: { message?: string }) => {
      AsyncStorage.setItem(STORAGE_DRIVER_ONLINE_INTENT, 'false').catch(() => {});
      setIsOnline(false);
      refreshDriverProfile().catch(() => {});
      Alert.alert('Modo Offline Ativado ⚠️', data.message || 'Seu saldo ficou abaixo de 1.000 XOF. Recarregue sua carteira para continuar trabalhando.', [
        { text: 'Entendi', style: 'default' },
        { text: 'Ir para Carteira', onPress: () => navigation.navigate('Wallet') }
      ]);
    };

    socket.on('driver:online_failed', handleOnlineFailed);
    socket.on('driver:forced_offline', handleForcedOffline);

    return () => {
      socket.off('driver:online_failed', handleOnlineFailed);
      socket.off('driver:forced_offline', handleForcedOffline);
    };
  }, [socket, navigation]);

  useEffect(() => {
    let activePlayer: any = null;
    const hasActiveOffer = rideState === 'idle' && !!incomingRide;

    if (hasActiveOffer) {
      Vibration.vibrate([0, 800, 300, 800], false);
      try { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); } catch (e) {}

      (async () => {
        try {
          if (typeof (AudioModule as any)?.setAudioModeAsync === 'function') {
            await (AudioModule as any).setAudioModeAsync({
              playsInSilentMode: true,
              allowsRecording: false,
            });
          }
          if (alertPlayerRef.current) {
            try { alertPlayerRef.current.pause(); } catch {}
            try { alertPlayerRef.current.remove?.(); } catch {}
            alertPlayerRef.current = null;
          }
          const soundAsset = require('../../assets/sounds/alert.mp3');
          const player = createAudioPlayer(soundAsset);
          player.loop = true;
          player.volume = 1.0;
          player.play();
          alertPlayerRef.current = player;
          activePlayer = player;
        } catch (audioErr) {
          console.warn('⚠️ [ALERT AUDIO] Erro ao reproduzir alerta:', audioErr);
        }
        if (isVoiceAssistEnabled) {
          setTimeout(() => {
            playBilingualVoice('new_ride', 'Nova viagem encontrada');
          }, 900);
        }
      })();
    } else {
      Vibration.cancel();
      if (alertPlayerRef.current) {
        try { alertPlayerRef.current.pause(); } catch (e) {}
        alertPlayerRef.current = null;
      }
    }

    return () => {
      Vibration.cancel();
      if (activePlayer) { try { activePlayer.pause(); } catch (e) {} }
    };
  }, [incomingRide, rideState, playBilingualVoice, isVoiceAssistEnabled]);

  useEffect(() => { if (route.params?.openChat) setIsChatVisible(true); }, [route.params]);

  useEffect(() => {
    async function loadInitialPosition() {
      try {
        const foreground = await Location.requestForegroundPermissionsAsync();
        if (foreground.status === 'granted') {
          const currentLoc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });

          if (currentLoc?.coords && isMountedRef.current) {
            setLocation(currentLoc);
            lastDriverCoordsRef.current = {
              latitude: currentLoc.coords.latitude,
              longitude: currentLoc.coords.longitude,
              heading: currentLoc.coords.heading || 0,
            };

            if (cameraRef.current) {
              cameraRef.current.setCamera({
                centerCoordinate: [currentLoc.coords.longitude, currentLoc.coords.latitude],
                zoomLevel: 16,
              });
            }
          }
        }
      } catch (err) {}
    }
    loadInitialPosition();
  }, []);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (rideState === 'arrived') {
      interval = setInterval(() => {
        if (!isMountedRef.current) return;
        setWaitTimeLeft((prev) => {
          if (prev <= 1) {
            setCanCancelNoShow(true);
            clearInterval(interval);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      setWaitTimeLeft(300);
      setCanCancelNoShow(false);
    }
    return () => clearInterval(interval);
  }, [rideState]);

  useEffect(() => {
    let syncInterval: ReturnType<typeof setInterval>;
    if (isRideActive && activeRideId) {
      syncInterval = setInterval(() => {
        if (socket && socket.connected) {
          socket.timeout(5000).emit('driver:request_state', (err: any) => {});
        } else if (socket) socket.connect();
      }, 25000);
    }
    return () => clearInterval(syncInterval);
  }, [isRideActive, activeRideId]);

  const updateCameraThrottled = useCallback((lng: number, lat: number) => {
    if (!isMapReady || !cameraRef.current) return;
    const now = Date.now();
    if (now - lastCameraUpdateRef.current > 2000) {
      lastCameraUpdateRef.current = now;
      try {
        cameraRef.current.setCamera({
          centerCoordinate: [lng, lat],
          heading: lastDriverCoordsRef.current?.heading || 0,
          zoomLevel: 17,
          animationDuration: 1000
        });
      } catch (e) {}
    }
  }, [isMapReady]);

  useEffect(() => {
    if (!socket) return;
    const handleRideFinishedConfirm = (data: any) => {
      if (data) {
        setFinishedRideSummary((prev: any) => ({
          rideId: data.rideId || prev?.rideId,
          passengerName: prev?.passengerName || 'Passageiro',
          totalAmount: Number(data.fareXOF ?? data.priceXof ?? data.totalAmount ?? data.amount ?? prev?.totalAmount ?? 0),
          distanceKm: Number(data.distanceKm ?? prev?.distanceKm ?? 0),
          paymentMethod: data.paymentMethod || prev?.paymentMethod || 'CASH',
          transactionId: data.transactionId || data.paymentId || prev?.transactionId || `TRX-${Date.now().toString().slice(-6)}`,
        }));
      }
    };
    socket.on('ride:finished', handleRideFinishedConfirm);
    socket.on('driver:ride_finished_confirm', handleRideFinishedConfirm);

    return () => {
      socket.off('ride:finished', handleRideFinishedConfirm);
      socket.off('driver:ride_finished_confirm', handleRideFinishedConfirm);
    };
  }, [socket]);

  const fetchMapboxRoute = async (
    startLng: number,
    startLat: number,
    endLng: number,
    endLat: number,
    waypoints: Array<any> = []
  ) => {
    try {
      const validWaypoints = (waypoints || [])
        .map(w => {
          const lat = Number(w?.lat ?? w?.latitude);
          const lng = Number(w?.lng ?? w?.longitude);
          return (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) ? `${lng},${lat}` : null;
        })
        .filter((wp): wp is string => wp !== null);

      const waypointsString = validWaypoints.length > 0 ? `${validWaypoints.join(';')};` : '';
      const token = MAPBOX_TOKEN || process.env.EXPO_PUBLIC_MAPBOX_TOKEN || '';
      const coordsPath = `${startLng},${startLat};${waypointsString}${endLng},${endLat}`;
      const primaryUrl = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordsPath}?geometries=geojson&overview=simplified&steps=true&voice_instructions=true&banner_instructions=true&language=pt&access_token=${token}`;
      const simpleMapboxUrl = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordsPath}?geometries=geojson&overview=simplified&steps=true&access_token=${token}`;
      const osrmFallbackUrl = `https://router.project-osrm.org/route/v1/driving/${coordsPath}?overview=simplified&geometries=geojson&steps=true`;

      let data: any = null;
      for (const candidateUrl of [primaryUrl, simpleMapboxUrl, osrmFallbackUrl]) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 10000);
          const response = await fetch(candidateUrl, { signal: controller.signal });
          clearTimeout(timer);
          if (!response.ok) continue;
          const parsed = await response.json();
          if (parsed?.routes && parsed.routes.length > 0 && Array.isArray(parsed.routes[0]?.geometry?.coordinates) && parsed.routes[0].geometry.coordinates.length >= 2) {
            data = parsed;
            break;
          }
        } catch {
          // Tenta o proximo provedor de ruas
        }
      }

      if (!data || !data.routes || data.routes.length === 0) {
        throw new Error('Nenhuma rota de ruas retornada pelos provedores');
      }

      if (data.routes && data.routes.length > 0 && isMountedRef.current) {
        if (rideStateRef.current === 'idle' && !incomingRideRef.current) return;
        const route = data.routes[0];
        const coordsList = route.geometry.coordinates;
        setRouteCoordinates(coordsList);
        routeCoordinatesRef.current = coordsList;

        const eta = Math.max(1, Math.ceil(route.duration / 60));
        const km = Number(Math.max(0.1, (route.distance || 0) / 1000).toFixed(2));

        routeTotalDurationSecRef.current = Number(route.duration || 0);
        routeTotalDistanceMetersRef.current = Number(route.distance || 0);
        driverEtaRef.current = eta;
        remainingDistanceKmRef.current = km;

        setDriverEta(eta);
        setRemainingDistanceKm(km);

        if (route.distance && !activeRideIdRef.current && incomingRideRef.current && !incomingRideRef.current.distanceKm) {
          setIncomingRide((prev: any) => prev ? { ...prev, distanceKm: km, durationMin: eta } : prev);
        }

        const currentRideId = activeRideIdRef.current || activeRideId || incomingRide?.rideId;
        if (currentRideId) {
          if (driver?.id && socket?.connected && Array.isArray(coordsList) && coordsList.length >= 2) {
            lastRoutePolylineBroadcastAtRef.current = Date.now();
            const emitLat = Number(snappedCarPos?.latitude || location?.coords?.latitude || coordsList[0][1]);
            const emitLng = Number(snappedCarPos?.longitude || location?.coords?.longitude || coordsList[0][0]);
            const emitHeading = Number(snappedCarPos?.heading ?? location?.coords?.heading ?? 0);
            socket.emit('driver:location_update', {
              driverId: driver.id,
              rideId: currentRideId,
              latitude: emitLat,
              longitude: emitLng,
              speed: Math.max(0, Number(location?.coords?.speed || 0)),
              heading: Number.isFinite(emitHeading) ? emitHeading : 0,
              durationMinutes: eta,
              distanceKm: km,
              tripDistanceKm: Number(incomingRideRef.current?.distanceKm || 0) > 0
                ? Number(Number(incomingRideRef.current?.distanceKm || 0).toFixed(2))
                : undefined,
              phase: rideStateRef.current,
              routeCoordinates: coordsList,
            });
          }
          AsyncStorage.setItem(
            '@nobai245:activeRouteMetrics',
            JSON.stringify({
              rideId: currentRideId,
              durationMinutes: eta,
              distanceKm: km,
              phase: rideStateRef.current,
              targetLat: endLat,
              targetLng: endLng,
              updatedAt: Date.now(),
            })
          ).catch(() => {});
        }

        if (route.legs && route.legs.length > 0) {
          const steps = route.legs.flatMap((leg: any) => leg.steps || []);
          setRouteSteps(steps);
          setCurrentStepIndex(0);
        }

        if (currentRideId && driver?.id && location?.coords && socket?.connected) {
          lastSocketLocationEmitAt = Date.now();
          lastRoutePolylineBroadcastAtRef.current = Date.now();
          socket.emit('driver:location_update', {
            rideId: currentRideId,
            driverId: driver.id,
            latitude: location.coords.latitude,
            longitude: location.coords.longitude,
            speed: location.coords.speed || 0,
            heading: lastDriverCoordsRef.current?.heading ?? location.coords.heading ?? 0,
            durationMinutes: eta,
            distanceKm: km,
            phase: rideStateRef.current,
            routeCoordinates: coordsList,
          });
        }
      }
    } catch (err) {
      if (isMountedRef.current && !(rideStateRef.current === 'idle' && !incomingRideRef.current)) {
        const hasValidStreetRoute = Array.isArray(routeCoordinatesRef.current) && routeCoordinatesRef.current.length > 2;
        if (!hasValidStreetRoute) {
          setRouteCoordinates([[startLng, startLat], [endLng, endLat]]);
        }
        const distKm = calculateDirectDistance(startLat, startLng, endLat, endLng);
        setDriverEta(Math.max(1, Math.ceil((distKm / 30) * 60)));
      }
    }
  };

  const spokenManeuverKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    spokenManeuverKeysRef.current.clear();
    resetVoiceHistory();
    if (!isVoiceAssistEnabled || rideState === 'idle') {
      stopVoice();
    }
  }, [rideState, activeRideId, isVoiceAssistEnabled, resetVoiceHistory, stopVoice]);

  useEffect(() => {
    if (!isVoiceAssistEnabled) return;
    if (!location?.coords || routeSteps.length === 0 || currentStepIndex >= routeSteps.length) return;
    if (!['accepted', 'in_progress'].includes(rideState)) return;

    const buildAccurateManeuverVoice = (step: any): { actionKey: string; ptPhrase: string } | null => {
      if (!step?.maneuver) return null;
      const mType = String(step.maneuver.type || '').toLowerCase();
      const modifier = String(step.maneuver.modifier || '').toLowerCase();
      const roadName = String(step.name || '').trim();
      const ontoRoad = roadName && roadName !== '-' ? ` pela ${roadName}` : '';

      if (mType === 'arrive') {
        return {
          actionKey: rideState === 'accepted' ? 'arrived_pickup' : 'arrived_dest',
          ptPhrase: rideState === 'accepted'
            ? 'chegue ao ponto de embarque do passageiro'
            : 'chegue ao destino final',
        };
      }

      if (mType === 'roundabout' || mType === 'rotary') {
        const exitNum = Number(step.maneuver.exit || 0);
        const exitText = exitNum > 0 ? ` e saia na ${exitNum}ª saída` : '';
        return { actionKey: 'go_straight', ptPhrase: `entre na rotunda${exitText}${ontoRoad}` };
      }

      if (modifier.includes('uturn') || mType === 'uturn') {
        return { actionKey: 'turn_left', ptPhrase: `faça o retorno com segurança${ontoRoad}` };
      }

      if (modifier === 'sharp left') {
        return { actionKey: 'turn_left', ptPhrase: `faça uma curva fechada à esquerda${ontoRoad}` };
      }
      if (modifier === 'left') {
        return { actionKey: 'turn_left', ptPhrase: `vire à esquerda${ontoRoad}` };
      }
      if (modifier === 'slight left') {
        return { actionKey: 'turn_left', ptPhrase: `mantenha-se à esquerda${ontoRoad}` };
      }

      if (modifier === 'sharp right') {
        return { actionKey: 'turn_right', ptPhrase: `faça uma curva fechada à direita${ontoRoad}` };
      }
      if (modifier === 'right') {
        return { actionKey: 'turn_right', ptPhrase: `vire à direita${ontoRoad}` };
      }
      if (modifier === 'slight right') {
        return { actionKey: 'turn_right', ptPhrase: `mantenha-se à direita${ontoRoad}` };
      }

      if (modifier === 'straight' || mType === 'depart' || mType === 'continue' || mType === 'new name') {
        return { actionKey: 'go_straight', ptPhrase: `siga em frente${ontoRoad}` };
      }

      const rawInstr = String(step.maneuver.instruction || '').trim();
      if (!rawInstr) return null;
      const cleaned = rawInstr
        .replace(/dobra para direito/gi, 'vire à direita')
        .replace(/dobra para esquerdo/gi, 'vire à esquerda')
        .replace(/vire para direito/gi, 'vire à direita')
        .replace(/vire para esquerdo/gi, 'vire à esquerda');
      const inferredKey = cleaned.toLowerCase().includes('esquerda')
        ? 'turn_left'
        : cleaned.toLowerCase().includes('direita')
          ? 'turn_right'
          : 'go_straight';
      return { actionKey: inferredKey, ptPhrase: cleaned.charAt(0).toLowerCase() + cleaned.slice(1) };
    };

    const rideKey = activeRideId || incomingRide?.rideId || 'active';
    const phasePrefix = `${rideKey}_${rideState}`;
    const driverLat = location.coords.latitude;
    const driverLng = location.coords.longitude;

    // 1. Anuncio inicial unico ao iniciar cada fase (ida ao embarque ou viagem em andamento)
    const startAnnouncementKey = `${phasePrefix}_depart_once`;
    if (!spokenManeuverKeysRef.current.has(startAnnouncementKey)) {
      spokenManeuverKeysRef.current.add(startAnnouncementKey);
      const firstGuidance = buildAccurateManeuverVoice(routeSteps[1] || routeSteps[0]);
      const introPrefix = rideState === 'accepted'
        ? 'A caminho do ponto de embarque.'
        : 'Viagem iniciada.';
      if (firstGuidance) {
        const cap = firstGuidance.ptPhrase.charAt(0).toUpperCase() + firstGuidance.ptPhrase.slice(1);
        playBilingualVoice(
          firstGuidance.actionKey,
          `${introPrefix} ${cap}.`,
          undefined,
          startAnnouncementKey
        );
      } else {
        playBilingualVoice('go_straight', `${introPrefix} Siga a rota no mapa.`, undefined, startAnnouncementKey);
      }
      return;
    }

    // 2. Varredura dinamica pelos trechos da rota (independente de recalculo de rota):
    //    Encontra a proxima manobra relevante entre 20m e 140m e fala EXATAMENTE 1 VEZ.
    for (let i = 1; i < routeSteps.length; i++) {
      const step = routeSteps[i];
      if (!step?.maneuver?.location) continue;
      const mType = String(step.maneuver.type || '').toLowerCase();
      if (mType === 'new name' || mType === 'notification') continue;

      const [stepLng, stepLat] = step.maneuver.location;
      const distMeters = calculateDirectDistance(driverLat, driverLng, stepLat, stepLng) * 1000;

      if (distMeters > 140 || distMeters < 15) continue;

      const modifier = String(step.maneuver.modifier || mType || 'step').toLowerCase();
      const geoSignature = `${phasePrefix}_${stepLat.toFixed(4)}_${stepLng.toFixed(4)}_${modifier}`;
      if (spokenManeuverKeysRef.current.has(geoSignature)) {
        continue;
      }

      const guided = buildAccurateManeuverVoice(step);
      if (!guided) continue;

      spokenManeuverKeysRef.current.add(geoSignature);

      if (mType === 'arrive') {
        const payMethod = String(incomingRide?.paymentMethod || 'CASH').toUpperCase();
        const isCorporatePay = payMethod === 'CORPORATE' || payMethod === 'CORPORATE_B2B';
        const priceVal = Math.round(Number(incomingRide?.priceXof || 0));
        const paymentGuidance = isCorporatePay
          ? 'Viagem corporativa já faturada para a empresa. Não cobre dinheiro do passageiro.'
          : payMethod === 'CASH'
            ? (priceVal > 0 ? `Receba ${priceVal} francos CFA em dinheiro.` : 'Receba o valor da corrida em dinheiro.')
            : 'Pagamento digital já confirmado pelo aplicativo.';

        const arrivalMsg = rideState === 'accepted'
          ? 'Você está chegando ao ponto de embarque do passageiro.'
          : `Você está chegando ao destino final. Estacione em local seguro, lembre o passageiro de conferir seus pertences e ${paymentGuidance}`;

        playBilingualVoice(guided.actionKey, arrivalMsg, undefined, geoSignature);
      } else {
        const distPrefix = distMeters > 55 ? 'Em 100 metros, ' : 'Agora, ';
        playBilingualVoice(
          guided.actionKey,
          `${distPrefix}${guided.ptPhrase}.`,
          undefined,
          geoSignature
        );
      }
      break;
    }
  }, [
    location?.coords?.latitude,
    location?.coords?.longitude,
    routeSteps,
    rideState,
    activeRideId,
    incomingRide?.rideId,
    incomingRide?.paymentMethod,
    incomingRide?.priceXof,
    isVoiceAssistEnabled,
    playBilingualVoice,
  ]);

  useEffect(() => {
    if (!location?.coords || !incomingRide) return;

    const driverLat = location.coords.latitude;
    const driverLng = location.coords.longitude;
    const pLat = Number(incomingRide.pickupLat);
    const pLng = Number(incomingRide.pickupLng);
    const dLat = Number(incomingRide.destinationLat);
    const dLng = Number(incomingRide.destinationLng);

    const currentRideKey = activeRideId || incomingRide.rideId || null;
    const now = Date.now();
    const prevFetch = lastRouteFetchRef.current;

    const stateOrRideChanged =
      prevFetch.state !== rideState ||
      prevFetch.rideId !== currentRideKey ||
      prevFetch.stopIdx !== currentStopIndex;

    let isOffRoute = false;
    const currentRoute = routeCoordinatesRef.current;
    if (currentRoute && currentRoute.length >= 2) {
      const check = getRouteAlignedPosition(driverLat, driverLng, 0, currentRoute);
      isOffRoute = !check.isOnRoute;
    }

    const canRefetchOffRoute = isOffRoute && (now - prevFetch.time > 5000);

    if (!stateOrRideChanged && !canRefetchOffRoute && currentRoute && currentRoute.length > 0) {
      persistActiveRideState(incomingRide, rideState, activeRideId);
      return;
    }

    lastRouteFetchRef.current = {
      time: now,
      state: rideState,
      rideId: currentRideKey,
      stopIdx: currentStopIndex,
    };

    if (stateOrRideChanged) {
      lastRoutePolylineBroadcastAtRef.current = 0;
    }

    if (rideState === 'accepted' || rideState === 'arrived') {
      if (!isNaN(pLat) && !isNaN(pLng) && pLat !== 0 && pLng !== 0) {
        fetchMapboxRoute(driverLng, driverLat, pLng, pLat);
        if (stateOrRideChanged) fitMapBounds(driverLng, driverLat, pLng, pLat);
      }
    } else if (rideState === 'in_progress') {
      if (!isNaN(dLat) && !isNaN(dLng) && dLat !== 0 && dLng !== 0) {
        let rawStops = incomingRide.stops;
        if (typeof rawStops === 'string') {
          try { rawStops = JSON.parse(rawStops); } catch (e) { rawStops = []; }
        }

        let pendingStops: any[] = [];
        if (Array.isArray(rawStops) && rawStops.length > 0) {
          pendingStops = rawStops.filter((s: any) => {
            const lat = Number(s.lat ?? s.latitude);
            const lng = Number(s.lng ?? s.longitude);
            return s.status !== 'COMPLETED' && !isNaN(lat) && !isNaN(lng) && lat !== 0;
          });
        }
        fetchMapboxRoute(driverLng, driverLat, dLng, dLat, pendingStops);
        if (stateOrRideChanged) fitMapBounds(driverLng, driverLat, dLng, dLat);
      }
    } else if (rideState === 'idle' && incomingRide) {
      if (!isNaN(pLat) && !isNaN(pLng) && !isNaN(dLat) && !isNaN(dLng)) {
        fetchMapboxRoute(pLng, pLat, dLng, dLat);
      }
    } else {
      setRouteCoordinates(null);
    }

    persistActiveRideState(incomingRide, rideState, activeRideId);
  }, [
    rideState,
    activeRideId,
    currentStopIndex,
    location?.coords?.latitude,
    location?.coords?.longitude,
    incomingRide,
    fitMapBounds,
  ]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active' && activeRideIdRef.current && incomingRideRef.current) {
        lastRouteFetchRef.current = {
          time: 0,
          state: '',
          rideId: null,
          stopIdx: -1,
        };
        const curLoc = location?.coords;
        const rState = rideStateRef.current;
        const rideData = incomingRideRef.current;
        if (curLoc && rideData) {
          const isTrip = rState === 'in_progress';
          const tLat = Number(isTrip ? rideData.destinationLat : rideData.pickupLat);
          const tLng = Number(isTrip ? rideData.destinationLng : rideData.pickupLng);
          if (!isNaN(tLat) && !isNaN(tLng) && tLat !== 0 && tLng !== 0) {
            fetchMapboxRoute(curLoc.longitude, curLoc.latitude, tLng, tLat);
          }
        }
      }
    });
    return () => sub.remove();
  }, [location?.coords?.latitude, location?.coords?.longitude]);

  // 🛡️ MANTÉM A TELA DO MOTORISTA ACESA ENQUANTO ESTIVER ONLINE OU EM CORRIDA ATIVA
  useEffect(() => {
    const keepScreenTag = 'nobai-driver-active-session';
    const shouldStayAwake = isOnline || (rideState !== 'idle' && rideState !== 'completed');

    const syncKeepAwake = () => {
      if (shouldStayAwake) {
        activateKeepAwakeAsync(keepScreenTag).catch(() => {});
      } else {
        deactivateKeepAwake(keepScreenTag).catch(() => {});
      }
    };

    syncKeepAwake();
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncKeepAwake();
      }
    });

    return () => {
      appStateSub.remove();
      deactivateKeepAwake(keepScreenTag).catch(() => {});
    };
  }, [isOnline, rideState]);

  const handleNewRideRequest = (data: IncomingRideData & { isQueuedOffer?: boolean; rideId?: string }) => {
    if (!isMountedRef.current) return;

    const currentRideId = activeRideIdRef.current || activeRideId;
    const currentRideState = rideStateRef.current || rideState;
    const newRideId = data.rideId || (data as any).id;

    const isCurrentlyInRide = ['accepted', 'arrived', 'in_progress'].includes(currentRideState) || !!currentRideId;
    const isIncomingSharedAdd = Boolean((data as any)?.isShared && (data as any)?.sharedInfo?.isAddingToGroup);
    if (isCurrentlyInRide && !isIncomingSharedAdd) return;
    if (!newRideId) return;
    if (isOfferDismissed(newRideId)) return;
    if (activeOfferRideIdRef.current === String(newRideId) && offerExpiresAtRef.current && offerExpiresAtRef.current > Date.now()) {
      return;
    }
    if (incomingRideRef.current?.rideId === newRideId) {
      if (currentRideState !== 'idle') return;
      if (offerExpiresAtRef.current && offerExpiresAtRef.current > Date.now()) return;
    }

    setShowReceiptModal(false);
    setShowRatingModal(false);

    const rawType = (data.serviceType || 'RIDE').toString().toUpperCase();
    let normalizedService: 'RIDE' | 'DELIVERY' | 'RENTAL' = 'RIDE';
    if (['ENTREGA', 'DELIVERY'].includes(rawType)) normalizedService = 'DELIVERY';
    if (['ALUGUEL', 'RENTAL'].includes(rawType)) normalizedService = 'RENTAL';

    if (serviceFiltersRef.current && serviceFiltersRef.current[normalizedService] === false) return;

    const rawPrice = (data as any).fareXOF ?? data.priceXof ?? data.estimatedPrice ?? 0;
    const rawDistance = Number((data as any).distanceKm ?? (data as any).distance ?? 0);
    const rawDuration = Number((data as any).durationMin ?? 0);
    let rawStops = data.stops;
    if (typeof rawStops === 'string') {
      try { rawStops = JSON.parse(rawStops); } catch { rawStops = []; }
    }

    let stopsArray: any[] = [];
    if (Array.isArray(rawStops) && rawStops.length > 0) {
      stopsArray = rawStops.map((s: any, index: number) => ({
        ...s,
        id: s.id || `stop_${index}`,
        lat: Number(s.lat ?? s.latitude),
        lng: Number(s.lng ?? s.longitude),
        address: s.address || s.name || `Parada ${index + 1}`,
        status: s.status || 'PENDING'
      }));
    }
    const formattedOffer = {
      ...data,
      rideId: newRideId,
      pickupReferencePoint: (data as any).pickupReferencePoint || (data as any).referencePoint || '',
      dropoffReferencePoint: (data as any).dropoffReferencePoint || '',
      referencePoint: (data as any).referencePoint || '',
      isQueuedOffer: false,
      passengerName: data.passengerName || 'Passageiro',
      passengerRating: data.passengerRating || 5.0,
      serviceType: normalizedService,
      paymentMethod: data.paymentMethod || 'CASH',
      priceXof: typeof rawPrice === 'string' ? parseFloat(rawPrice) : Number(rawPrice),
      distanceKm: rawDistance > 0 ? rawDistance : undefined,
      durationMin: rawDuration > 0 ? rawDuration : undefined,
      pickupLat: Number(data.pickupLat ?? (data as any).originLat),
      pickupLng: Number(data.pickupLng ?? (data as any).originLng),
      destinationLat: Number(data.destinationLat),
      destinationLng: Number(data.destinationLng),
      hasStartPin: (data as any).hasStartPin !== undefined ? Boolean((data as any).hasStartPin) : true,
      hasFinishPin: normalizedService === 'DELIVERY' ? ((data as any).hasFinishPin !== undefined ? Boolean((data as any).hasFinishPin) : true) : false,
      stops: stopsArray,
    };

    const serverExpiresAt = Number((data as any)?.expiresAt || 0);
    const nowOffer = Date.now();
    const resolvedExpiresAt = (serverExpiresAt > nowOffer + 2000 && serverExpiresAt <= nowOffer + OFFER_DURATION_MS + 2000)
      ? Math.min(serverExpiresAt, nowOffer + OFFER_DURATION_MS)
      : nowOffer + OFFER_DURATION_MS;
    activeOfferRideIdRef.current = String(newRideId);
    offerExpiresAtRef.current = resolvedExpiresAt;
    setTimeLeft(Math.max(1, Math.min(OFFER_DURATION_SEC, Math.ceil((resolvedExpiresAt - nowOffer) / 1000))));
    if (isCurrentlyInRide && isIncomingSharedAdd) {
      setQueuedOfferData(formattedOffer);
    } else {
      incomingRideRef.current = formattedOffer;
      setQueuedOfferData(null);
      setIncomingRide(formattedOffer);
      snapToState(true);
    }
    Vibration.vibrate([0, 500, 200, 500], false);
  };

  const isAcceptingRideRef = useRef(false);

  const handleRideAccepted = async (data: any) => {
    isAcceptingRideRef.current = false;
    Vibration.cancel();
    if (acceptTimeoutRef.current) clearTimeout(acceptTimeoutRef.current);
    if (!isMountedRef.current) return;
    setIsLoading(false);

    const currentRideState = rideStateRef.current || rideState;
    const isCurrentlyInRide = ['accepted', 'arrived', 'in_progress'].includes(currentRideState);

    if (data.driverId === driver?.id || data.rideId) {
      if (!isCurrentlyInRide || activeRideIdRef.current === data.rideId) {
        activeRideIdRef.current = data.rideId;
        rideStateRef.current = 'accepted';

        setActiveRideId(data.rideId);
        setRideState('accepted');
        setIncomingRide((prev) => {
          const updated = {
            ...prev,
            ...data,
            rideId: data.rideId,
            passengerName: data.passengerName || prev?.passengerName || 'Passageiro',
            pickupLat: Number(data.pickupLat || prev?.pickupLat || 0),
            pickupLng: Number(data.pickupLng || prev?.pickupLng || 0),
            destinationLat: Number(data.destinationLat || prev?.destinationLat || 0),
            destinationLng: Number(data.destinationLng || prev?.destinationLng || 0),
            priceXof: Number(data.priceXof ?? data.fareXOF ?? data.estimatedPrice ?? prev?.priceXof ?? 0),
            distanceKm: Number(data.distanceKm ?? data.distance ?? prev?.distanceKm ?? 0),
            durationMin: Number(data.durationMin ?? prev?.durationMin ?? 0),
          };
          persistActiveRideState(updated as any, 'accepted', data.rideId);
          return updated as any;
        });
        snapToState(true);
      } else if (data?.isShared || data?.sharedGroupId) {
        setQueuedOfferData(null);
        lastActiveRideSyncRef.current = 0;
        await syncActiveRideWithServer();
      }
    } else {
      setQueuedOfferData(null);
      setIncomingRide(null);
    }
  };

  const handleRideStarted = (data?: any) => {
    if (!isMountedRef.current) return;
    setIsLoading(false);
    setShowOtpModal(false);
    setShowFinishOtpModal(false);
    setSharedModalRideId(null);

    if (data?.rideId && sharedGroupRef.current && sharedGroupRef.current.rides.length > 1) {
      lastActiveRideSyncRef.current = 0;
      syncActiveRideWithServer();
      if (data.rideId !== activeRideIdRef.current) {
        return;
      }
    }

    rideStateRef.current = 'in_progress';
    setRideState('in_progress');
    snapToState(true);
    if (incomingRideRef.current && activeRideIdRef.current) {
      persistActiveRideState(incomingRideRef.current, 'in_progress', activeRideIdRef.current);
    }
  };

  const handleRideFinished = async (data: any) => {
    if (!isMountedRef.current) return;
    setIsLoading(false);

    const finalFare = Number(data?.fareXOF ?? data?.priceXof ?? data?.totalAmount ?? incomingRideRef.current?.priceXof ?? 0);
    const finalDist = Number(data?.distanceKm ?? incomingRideRef.current?.distanceKm ?? 0);

    setCompletedInfo({ fareXOF: finalFare, distanceKm: finalDist, transactionId: data?.transactionId });
    setFinishedRideSummary((prev: any) => ({
      ...prev,
      rideId: data?.rideId || prev?.rideId,
      totalAmount: finalFare > 0 ? finalFare : (prev?.totalAmount || 0),
      distanceKm: finalDist > 0 ? finalDist : (prev?.distanceKm || 0),
      transactionId: data?.transactionId || prev?.transactionId,
    }));

    const finishedRideIdCheck = data?.rideId;
    const remainingShared = sharedGroupRef.current
      ? sharedGroupRef.current.rides.filter(
          (r) => r.rideId !== finishedRideIdCheck && ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'].includes(r.status)
        )
      : [];

    if (data?.hasRemainingSharedRides || remainingShared.length > 0) {
      const nextShared = remainingShared[0];
      if (nextShared) {
        const nextSt: RideState =
          nextShared.status === 'IN_PROGRESS' ? 'in_progress' :
          nextShared.status === 'ARRIVED' ? 'arrived' : 'accepted';
        activeRideIdRef.current = nextShared.rideId;
        rideStateRef.current = nextSt;
        setActiveRideId(nextShared.rideId);
        setRideState(nextSt);
      }
      setShowReceiptModal(true);
      fetchTodayEarnings();
      lastActiveRideSyncRef.current = 0;
      await syncActiveRideWithServer();
    } else if (data?.hasQueuedRide && data?.nextRideId) {
      setActiveRideId(data.nextRideId);
      setRideState('accepted');
      setShowReceiptModal(false);
      fetchTodayEarnings();
      await syncActiveRideWithServer();
    } else {
      setActiveRideId(null);
      setIncomingRide(null);
      setQueuedOfferData(null);
      setRideState('idle');
      setShowReceiptModal(true);
      setShowNavSheet(false);
      persistActiveRideState(null, 'idle', null);
      fetchTodayEarnings();

      if (isOnlineRef.current && driver?.id && socket?.connected) {
        const curLat = lastDriverCoordsRef.current?.latitude ?? location?.coords?.latitude;
        const curLng = lastDriverCoordsRef.current?.longitude ?? location?.coords?.longitude;
        lastDriverOnlineEmitAt = Date.now();
        socket.emit('driver:online', {
          driverId: driver.id,
          ...(curLat && curLng ? { lat: curLat, lng: curLng, latitude: curLat, longitude: curLng } : {}),
        });
      }
    }
  };
  const handleQueuedNowActive = async (data: { rideId: string; status: string }) => {
    if (!isMountedRef.current) return;
    setActiveRideId(data.rideId);
    setRideState('accepted');
    snapToState(true);
    await syncActiveRideWithServer();
  };

  useEffect(() => {
    const handleConnect = async () => {
      if (driver?.id) {
        await processOfflineQueue(socket);
        socket.emit('driver:request_state');

        if (activeRideIdRef.current) {
          socket.emit('ride:join', { rideId: activeRideIdRef.current });
        }

        if (isOnlineRef.current && location?.coords) {
          const nowOnline = Date.now();
          if (nowOnline - lastDriverOnlineEmitAt >= 3000) {
            lastDriverOnlineEmitAt = nowOnline;
            socket.emit('driver:online', {
              driverId: driver.id,
              lat: location.coords.latitude,
              lng: location.coords.longitude
            });
          }
        }
      }
    };

    const handleStateRecovered = (data: any) => {
      if (data?.hasActiveRide && data?.ride) {
        syncActiveRideWithServer();
      }
    };

    const handleRideTaken = (data: any) => {
      const takenRideId = data?.rideId;
      if (!takenRideId || !isMountedRef.current) return;
      if (data?.winnerDriverId && data.winnerDriverId === driver?.id) return;

      if (incomingRideRef.current?.rideId === takenRideId && rideStateRef.current === 'idle') {
        Vibration.cancel();
        isAcceptingRideRef.current = false;
        incomingRideRef.current = null;
        routeCoordinatesRef.current = null;
        setIncomingRide(null);
        setRouteCoordinates(null);
        setDriverEta(null);
        setRemainingDistanceKm(null);
        setIsLoading(false);
        Alert.alert(
          'Corrida Já Aceita',
          data?.message || 'Outro motorista aceitou esta corrida primeiro.'
        );
      }

      if (queuedOfferDataRef.current?.rideId === takenRideId) {
        Vibration.cancel();
        isAcceptingRideRef.current = false;
        queuedOfferDataRef.current = null;
        setQueuedOfferData(null);
        Alert.alert(
          'Corrida Já Aceita',
          data?.message || 'Outro motorista aceitou esta corrida primeiro.'
        );
      }
    };

    if (socket && !socket.connected) socket.connect();

    socket.on('connect', handleConnect);
    socket.on('driver:state_recovered', handleStateRecovered);
    socket.on('ride:new_request', handleNewRideRequest);
    socket.on('ride:taken', handleRideTaken);
    socket.on('ride:accepted', handleRideAccepted);
    socket.on('driver:accept_ride_success', handleRideAccepted);
    socket.on('ride:started', handleRideStarted);
    socket.on('ride:finished', handleRideFinished);
    socket.on('ride:completed', handleRideFinished);
    socket.on('ride:queued_now_active', handleQueuedNowActive);
    const handleSharedGroupUpdated = (payload: SharedGroupPayload | null) => {
      if (!isMountedRef.current) return;
      if (payload && Array.isArray(payload.rides) && payload.rides.length > 0) {
        sharedGroupRef.current = payload;
        setSharedGroup(payload);
        const curId = activeRideIdRef.current;
        if (!curId || !payload.rides.some((r) => r.rideId === curId)) {
          const first = payload.rides[0];
          const nextSt: RideState =
            first.status === 'IN_PROGRESS' ? 'in_progress' :
            first.status === 'ARRIVED' ? 'arrived' : 'accepted';
          activeRideIdRef.current = first.rideId;
          rideStateRef.current = nextSt;
          setActiveRideId(first.rideId);
          setRideState(nextSt);
        }
      } else {
        sharedGroupRef.current = null;
        setSharedGroup(null);
      }
    };

    socket.on('shared_group:updated', handleSharedGroupUpdated);
    socket.on('ride:cancelled', handleRideCancelled);
    socket.on('ride:cancelled_by_passenger', handleRideCancelled);

    return () => {
      Vibration.cancel();
      socket.off('connect', handleConnect);
      socket.off('driver:state_recovered', handleStateRecovered);
      socket.off('ride:new_request', handleNewRideRequest);
      socket.off('ride:taken', handleRideTaken);
      socket.off('ride:accepted', handleRideAccepted);
      socket.off('driver:accept_ride_success', handleRideAccepted);
      socket.off('ride:started', handleRideStarted);
      socket.off('ride:finished', handleRideFinished);
      socket.off('ride:completed', handleRideFinished);
      socket.off('ride:queued_now_active', handleQueuedNowActive);
      socket.off('shared_group:updated', handleSharedGroupUpdated);
      socket.off('ride:cancelled', handleRideCancelled);
      socket.off('ride:cancelled_by_passenger', handleRideCancelled);
    };
  }, [driver?.id, resetDriverState, snapToState, syncActiveRideWithServer, handleRideCancelled]);

  useEffect(() => {
    const currentOffer = queuedOfferData || (rideState === 'idle' ? incomingRide : null);
    if (!currentOffer) {
      offerExpiresAtRef.current = null;
      activeOfferRideIdRef.current = null;
      return;
    }

    const currentOfferId = String((currentOffer as any)?.rideId || (currentOffer as any)?.id || '');
    if (currentOfferId && isOfferDismissed(currentOfferId)) {
      offerExpiresAtRef.current = null;
      activeOfferRideIdRef.current = null;
      setQueuedOfferData(null);
      if (rideStateRef.current === 'idle') {
        incomingRideRef.current = null;
        setIncomingRide(null);
      }
      return;
    }

    if (currentOfferId && activeOfferRideIdRef.current !== currentOfferId) {
      activeOfferRideIdRef.current = currentOfferId;
      offerExpiresAtRef.current = null;
    }

    if (!offerExpiresAtRef.current) {
      const serverExpiresAt = Number((currentOffer as any)?.expiresAt || 0);
      const now = Date.now();
      offerExpiresAtRef.current = (serverExpiresAt > now + 2000 && serverExpiresAt <= now + OFFER_DURATION_MS + 2000)
        ? Math.min(serverExpiresAt, now + OFFER_DURATION_MS)
        : now + OFFER_DURATION_MS;
    }

    const tickOfferTimer = () => {
      if (!isMountedRef.current || !offerExpiresAtRef.current) return;
      const remaining = Math.ceil((offerExpiresAtRef.current - Date.now()) / 1000);
      if (remaining <= 0) {
        markOfferDismissed(activeOfferRideIdRef.current || currentOfferId);
        offerExpiresAtRef.current = null;
        activeOfferRideIdRef.current = null;
        Vibration.cancel();
        setQueuedOfferData(null);
        if (rideStateRef.current === 'idle') {
          incomingRideRef.current = null;
          setIncomingRide(null);
        }
        setTimeLeft(OFFER_DURATION_SEC);
      } else {
        setTimeLeft(Math.min(OFFER_DURATION_SEC, remaining));
      }
    };

    tickOfferTimer();
    const timer = setInterval(tickOfferTimer, 500);
    return () => clearInterval(timer);
  }, [queuedOfferData, incomingRide, rideState]);

  // 🛡️ RECONEXÃO ROBUSTA AO VOLTAR DE SEGUNDO PLANO
  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextAppState: AppStateStatus) => {
      if (appStateRef.current.match(/inactive|background/) && nextAppState === 'active') {
        if (socket && !socket.connected) {
          await connectDriverSocket();
        }

        if (isOnlineRef.current && driver?.id && location?.coords) {
          const nowOnline = Date.now();
          if (nowOnline - lastDriverOnlineEmitAt >= 3000) {
            lastDriverOnlineEmitAt = nowOnline;
            socket.emit('driver:online', {
              driverId: driver.id,
              lat: location.coords.latitude,
              lng: location.coords.longitude
            });
          }
        }

        await syncActiveRideWithServer();
      }
      appStateRef.current = nextAppState;
    });

    return () => { subscription.remove(); };
  }, [syncActiveRideWithServer, driver?.id, location?.coords]);

  async function stopBackgroundLocation() {
    const hasTask = await TaskManager.isTaskRegisteredAsync(BACKGROUND_LOCATION_TASK);
    if (hasTask) await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  }

  const startTrackingForState = async (currentState: RideState) => {
    if (locationWatcherRef.current) {
      locationWatcherRef.current.remove();
      locationWatcherRef.current = null;
    }

    const isActive = ['accepted', 'arrived', 'in_progress'].includes(currentState);

    let timeInterval = isActive ? 3000 : 12000;
    let distanceInterval = isActive ? 5 : 25;

    if (isLowBattery) {
      timeInterval = isActive ? 6000 : 20000;
      distanceInterval = isActive ? 10 : 40;
    }

    try {
      const hasStartedBg = await TaskManager.isTaskRegisteredAsync(BACKGROUND_LOCATION_TASK);
      if (!hasStartedBg) {
        await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
          accuracy: isActive ? Location.Accuracy.BestForNavigation : Location.Accuracy.Balanced,
          timeInterval,
          distanceInterval,
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: 'Nô Bai 245 Motorista',
            notificationBody: isActive ? 'Navegação de corrida ativa' : 'Você está online e visível',
            notificationColor: '#0E243C',
          },
        }).catch(() => {});
      }

      if (locationWatcherRef.current) {
        try { (locationWatcherRef.current as any)?.remove(); } catch (_) {}
        locationWatcherRef.current = null;
      }

      locationWatcherRef.current = await Location.watchPositionAsync(
        {
          accuracy: isActive ? Location.Accuracy.BestForNavigation : Location.Accuracy.Balanced,
          timeInterval,
          distanceInterval
        },
        (newLocation) => {
          if (!isMountedRef.current) return;
          setLocation(newLocation);

          const { latitude, longitude, speed } = newLocation.coords;
          const prevCoords = lastDriverCoordsRef.current;
          let rawHeading = newLocation.coords.heading;

          if (rawHeading == null || rawHeading < 0 || (speed != null && speed < 1.2)) {
            if (prevCoords) {
              const distMeters = calculateDirectDistance(
                prevCoords.latitude,
                prevCoords.longitude,
                latitude,
                longitude
              ) * 1000;

              if (distMeters > 3) {
                rawHeading = calculateBearing(
                  prevCoords.latitude,
                  prevCoords.longitude,
                  latitude,
                  longitude
                );
              } else {
                rawHeading = prevCoords.heading || 0;
              }
            } else {
              rawHeading = 0;
            }
          }

          const aligned = getRouteAlignedPosition(
            latitude,
            longitude,
            rawHeading,
            routeCoordinatesRef.current
          );

          let smoothLat = aligned.latitude;
          let smoothLng = aligned.longitude;
          let smoothHeading = aligned.bearing;

          if (prevCoords) {
            smoothLat = lerp(prevCoords.latitude, aligned.latitude, 0.45);
            smoothLng = lerp(prevCoords.longitude, aligned.longitude, 0.45);
            smoothHeading = lerpAngle(prevCoords.heading, aligned.bearing, 0.88);
            if (aligned.isOnRoute && routeCoordinatesRef.current) {
              const reSnapped = getRouteAlignedPosition(
                smoothLat,
                smoothLng,
                smoothHeading,
                routeCoordinatesRef.current
              );
              if (reSnapped.isOnRoute) {
                smoothLat = reSnapped.latitude;
                smoothLng = reSnapped.longitude;
              }
            }
          }

          lastDriverCoordsRef.current = {
            latitude: smoothLat,
            longitude: smoothLng,
            heading: smoothHeading,
          };

          setSnappedCarPos({
            latitude: smoothLat,
            longitude: smoothLng,
            heading: smoothHeading,
          });

          if (isRideActive) {
            setMapCameraHeading(Math.round(smoothHeading));
          }
          updateCameraThrottled(smoothLng, smoothLat);

          let liveDurationMin = driverEtaRef.current;
          let liveDistanceKm = remainingDistanceKmRef.current;
          if (activeRideIdRef.current && routeCoordinatesRef.current && routeCoordinatesRef.current.length >= 2) {
            const liveMetrics = computeRemainingRouteMetrics(
              routeCoordinatesRef.current,
              smoothLng,
              smoothLat,
              routeTotalDurationSecRef.current,
              routeTotalDistanceMetersRef.current
            );
            if (liveMetrics) {
              liveDurationMin = liveMetrics.remainingMin;
              liveDistanceKm = liveMetrics.remainingKm;
              driverEtaRef.current = liveMetrics.remainingMin;
              remainingDistanceKmRef.current = liveMetrics.remainingKm;
              setDriverEta((prev) => (prev !== liveMetrics.remainingMin ? liveMetrics.remainingMin : prev));
              setRemainingDistanceKm((prev) => (prev !== liveMetrics.remainingKm ? liveMetrics.remainingKm : prev));
            }
          }

          if (driver?.id && socket?.connected) {
            const nowGps = Date.now();
            const hasRide = Boolean(activeRideIdRef.current);
            const movedMeters = prevCoords
              ? calculateDirectDistance(prevCoords.latitude, prevCoords.longitude, smoothLat, smoothLng) * 1000
              : 999;
            const minEmitInterval = hasRide
              ? (movedMeters >= 12 ? 2800 : 5000)
              : (movedMeters >= 20 ? 15000 : 35000);

            if (nowGps - lastSocketLocationEmitAt >= minEmitInterval) {
              lastSocketLocationEmitAt = nowGps;
              const shouldIncludePolyline =
                hasRide &&
                Array.isArray(routeCoordinatesRef.current) &&
                routeCoordinatesRef.current.length >= 2 &&
                nowGps - lastRoutePolylineBroadcastAtRef.current >= 30000;
              if (shouldIncludePolyline) {
                lastRoutePolylineBroadcastAtRef.current = nowGps;
              }
              socket.emit('driver:location_update', {
                driverId: driver.id,
                rideId: activeRideIdRef.current || undefined,
                latitude: Number(smoothLat.toFixed(6)),
                longitude: Number(smoothLng.toFixed(6)),
                speed: Number(Math.max(0, newLocation.coords.speed || 0).toFixed(1)),
                heading: Math.round(smoothHeading),
                durationMinutes: liveDurationMin ?? undefined,
                distanceKm: liveDistanceKm ?? undefined,
                tripDistanceKm: Number(incomingRideRef.current?.distanceKm || 0) > 0
                  ? Number(Number(incomingRideRef.current?.distanceKm || 0).toFixed(2))
                  : undefined,
                phase: rideStateRef.current,
                ...(shouldIncludePolyline ? { routeCoordinates: routeCoordinatesRef.current } : {}),
              });
            }
          }
        }
      );
    } catch (e) {}
  };

  async function startTracking() {
    if (driver?.status !== 'APPROVED') {
      return Alert.alert('Conta em Análise 📄', 'Aguarde a aprovação dos seus documentos para poder rodar.');
    }

    const currentWalletXof = Number(driver?.walletBalance ?? 0);
    if (!isLaunchPromoActive() && currentWalletXof <= 0) {
      isOnlineRef.current = false;
      setIsOnline(false);
      refreshDriverProfile().catch(() => {});
      return Alert.alert(
        'Saldo Necessário 💳',
        `Seu saldo atual é de ${currentWalletXof.toLocaleString('pt-GW')} XOF. Adicione saldo à sua carteira para ficar online e cobrir comissões de corridas em dinheiro.`,
        [
          { text: 'Agora Não', style: 'cancel' },
          { text: 'Recarregar Carteira', onPress: () => navigation.navigate('Wallet') }
        ]
      );
    }

    const resetOnlineStateWithAlert = (title?: string, message?: string) => {
      AsyncStorage.setItem(STORAGE_DRIVER_ONLINE_INTENT, 'false').catch(() => {});
      AsyncStorage.setItem('@nobai245:isOnline', 'false').catch(() => {});
      isOnlineRef.current = false;
      if (isMountedRef.current) setIsOnline(false);
      if (title && message) {
        Alert.alert(title, message);
      }
    };

    try {
      const gpsEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
      if (!gpsEnabled) {
        return resetOnlineStateWithAlert(
          'GPS Desativado 📍',
          'Ative a localização (GPS) do seu aparelho para ficar online e receber chamadas.'
        );
      }

      let fgStatus = (await Location.getForegroundPermissionsAsync()).status;
      if (fgStatus !== 'granted') {
        fgStatus = (await Location.requestForegroundPermissionsAsync()).status;
      }
      if (fgStatus !== 'granted') {
        return resetOnlineStateWithAlert(
          'Permissão Necessária 📍',
          'Permita o acesso à localização para ficar online.'
        );
      }

      // Persiste intenção em ambas as chaves antes de conectar o socket
      await Promise.all([
        AsyncStorage.setItem(STORAGE_DRIVER_ONLINE_INTENT, 'true').catch(() => {}),
        AsyncStorage.setItem('@nobai245:isOnline', 'true').catch(() => {}),
      ]);
      isOnlineRef.current = true;
      setIsOnline(true);
      try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); } catch (e) {}

      // Inicia conexão do socket em paralelo sem bloquear o GPS
      const socketConnectPromise = (async () => {
        await connectDriverSocket();
        if (socket.connected) return true;
        return new Promise<boolean>((resolve) => {
          let done = false;
          const finish = (ok: boolean) => {
            if (done) return;
            done = true;
            clearTimeout(t);
            socket.off('connect', onConn);
            resolve(ok);
          };
          const onConn = () => finish(true);
          const t = setTimeout(() => finish(socket.connected), 4500);
          socket.once('connect', onConn);
        });
      })();

      // Busca localização rápida com timeout máximo de 4s para nunca travar o botão
      let currentLoc = await Location.getLastKnownPositionAsync({ maxAge: 120000 }).catch(() => null);
      if (!currentLoc) {
        currentLoc = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
        ]);
      }
      if (!currentLoc && location) {
        currentLoc = location;
      }

      const resolvedLat = currentLoc?.coords?.latitude ?? lastDriverCoordsRef.current?.latitude ?? 11.8636;
      const resolvedLng = currentLoc?.coords?.longitude ?? lastDriverCoordsRef.current?.longitude ?? -15.5977;
      const isMocked = Boolean(currentLoc?.mocked || (currentLoc?.coords as any)?.mocked);

      if (isMocked && !__DEV__ && !ALLOW_MOCK_GPS_FOR_TESTING) {
        return resetOnlineStateWithAlert(
          'GPS Simulado Detectado 🚨',
          'Desative o aplicativo de GPS Falso para continuar.'
        );
      }

      const initialHeading =
        currentLoc?.coords?.heading != null && currentLoc.coords.heading >= 0
          ? currentLoc.coords.heading
          : 0;

      lastDriverCoordsRef.current = {
        latitude: resolvedLat,
        longitude: resolvedLng,
        heading: initialHeading,
      };
      AsyncStorage.setItem(
        '@nobai245:lastDriverCoords',
        JSON.stringify({
          latitude: resolvedLat,
          longitude: resolvedLng,
          heading: initialHeading,
          speed: currentLoc?.coords?.speed || 0,
          updatedAt: Date.now(),
        })
      ).catch(() => {});

      setSnappedCarPos({
        latitude: resolvedLat,
        longitude: resolvedLng,
        heading: initialHeading,
      });

      if (isMountedRef.current) {
        if (currentLoc) setLocation(currentLoc);
        if (cameraRef.current) {
          cameraRef.current.setCamera({
            centerCoordinate: [resolvedLng, resolvedLat],
            zoomLevel: 16
          });
        }
      }

      // Aguarda handshake do socket antes de emitir presença online
      await socketConnectPromise;

      if (isOnlineRef.current && driver?.id) {
        const payload = {
          driverId: driver.id,
          latitude: resolvedLat,
          longitude: resolvedLng,
          lat: resolvedLat,
          lng: resolvedLng,
          heading: initialHeading,
          speed: currentLoc?.coords?.speed || 0,
        };

        lastDriverOnlineEmitAt = Date.now();
        lastSocketLocationEmitAt = Date.now();
        if (socket && socket.connected) {
          socket.emit('driver:online', payload);
          socket.emit('driver:location_update', {
            driverId: driver.id,
            latitude: resolvedLat,
            longitude: resolvedLng,
            heading: initialHeading,
            speed: currentLoc?.coords?.speed || 0,
          });
        }
      }

      await startTrackingForState(rideState);
    } catch (e: any) {
      resetOnlineStateWithAlert(
        'Falha ao Ficar Online ⚠️',
        'Verifique sua conexão com a internet e o sinal de GPS e tente novamente.'
      );
    }
  }

  function stopTracking() {
    AsyncStorage.setItem(STORAGE_DRIVER_ONLINE_INTENT, 'false').catch(() => {});
    AsyncStorage.setItem('@nobai245:isOnline', 'false').catch(() => {});
    isOnlineRef.current = false;
    if (driver?.id && socket && socket.connected) {
      socket.timeout(2000).emit('driver:offline', { driverId: driver.id });
    }
    setIsOnline(false);
    if (locationWatcherRef.current) {
      try { (locationWatcherRef.current as any)?.remove(); } catch (_) {}
      locationWatcherRef.current = null;
    }
    stopBackgroundLocation();
  }

  useEffect(() => { if (isOnline) startTrackingForState(rideState); }, [rideState, isOnline, isLowBattery]);

  // 🛡️ ACEITAR CORRIDA BLINDADO (SEM ALERTA FALSO DE SINAL FRACO E COM ROLLBACK LIMPO)
  function acceptRide(rideId: string, driverId: string, currentLat: number, currentLng: number) {
    if (isAcceptingRideRef.current) return;
    isAcceptingRideRef.current = true;
    Vibration.cancel();
    setIsLoading(true);

    const prevActiveRideId = activeRideIdRef.current;
    const prevRideState = rideStateRef.current;

    const rollbackFailedAccept = () => {
      if (!prevActiveRideId || prevActiveRideId === rideId) {
        activeRideIdRef.current = null;
        rideStateRef.current = 'idle';
        incomingRideRef.current = null;
        setActiveRideId(null);
        setRideState('idle');
        setIncomingRide(null);
      } else {
        activeRideIdRef.current = prevActiveRideId;
        rideStateRef.current = prevRideState;
      }
      setQueuedOfferData(null);
    };

    const hasOngoingRide = Boolean(prevActiveRideId && prevActiveRideId !== rideId && ['accepted', 'arrived', 'in_progress'].includes(prevRideState));
    const wasSharedGroupAdd = Boolean(
      hasOngoingRide &&
      queuedOfferDataRef.current?.rideId === rideId &&
      queuedOfferDataRef.current?.isShared &&
      queuedOfferDataRef.current?.sharedInfo?.isAddingToGroup
    );
    if (!hasOngoingRide) {
      activeRideIdRef.current = rideId;
      rideStateRef.current = 'accepted';
    }
    setQueuedOfferData(null);

    if (!socket || !socket.connected) {
      isAcceptingRideRef.current = false;
      setIsLoading(false);
      rollbackFailedAccept();
      return Alert.alert('Sem Conexão', 'Sinal de internet insuficiente.');
    }

    socket.timeout(8000).emit('driver:accept_ride', {
      rideId, driverId, driverLat: currentLat, driverLng: currentLng
    }, async (err: any, response: any) => {
      if (!isMountedRef.current) return;

      if (err) {
        const activeRes = await api.get('/drivers/active-ride').catch(() => null);
        const serverRide = activeRes?.data?.ride;

        if (serverRide && serverRide.id === rideId && ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'].includes(serverRide.status)) {
          handleRideAccepted(serverRide);
          return;
        }

        isAcceptingRideRef.current = false;
        setIsLoading(false);
        rollbackFailedAccept();
        return Alert.alert('Sinal Fraco 📡', 'Não foi possível confirmar a tempo.');
      }

      isAcceptingRideRef.current = false;
      setIsLoading(false);

      if (response?.error) {
        rollbackFailedAccept();
        return Alert.alert('Aviso', response.message);
      }

      if (wasSharedGroupAdd) {
        setQueuedOfferData(null);
        lastActiveRideSyncRef.current = 0;
        syncActiveRideWithServer();
        snapToState(true);
        return;
      }

      setActiveRideId(rideId);
      setRideState('accepted');
      if (queuedOfferDataRef.current) {
        setIncomingRide(queuedOfferDataRef.current);
        persistActiveRideState(queuedOfferDataRef.current, 'accepted', rideId);
      } else if (incomingRideRef.current) {
        persistActiveRideState(incomingRideRef.current, 'accepted', rideId);
      }
      setQueuedOfferData(null);
      snapToState(true);
    });
  }


  const handleSelectSharedRide = (item: SharedRidePassengerItem) => {
    const mappedState: RideState =
      item.status === 'IN_PROGRESS' ? 'in_progress' :
      item.status === 'ARRIVED' ? 'arrived' : 'accepted';

    const mappedData: IncomingRideData = {
      rideId: item.rideId,
      passengerId: item.passengerId,
      passengerName: item.passengerName,
      passengerPhone: item.passengerPhone || undefined,
      passengerPhoto: item.passengerPhoto || undefined,
      passengerRating: item.passengerRating,
      pickupLat: item.originLat,
      pickupLng: item.originLng,
      originAddress: item.originAddress,
      destinationLat: item.destinationLat,
      destinationLng: item.destinationLng,
      destinationAddress: item.destinationAddress,
      referencePoint: item.referencePoint || '',
      hasStartPin: item.hasStartPin,
      hasFinishPin: false,
      serviceType: 'RIDE',
      paymentMethod: item.paymentMethod,
      priceXof: item.priceXof,
      isShared: true,
      seatsRequested: item.seatsRequested,
      sharedDiscountPercent: item.sharedDiscountPercent,
      sharedGroupId: sharedGroupRef.current?.id || null,
      sharedGroup: sharedGroupRef.current,
    };

    activeRideIdRef.current = item.rideId;
    rideStateRef.current = mappedState;
    incomingRideRef.current = mappedData;
    setActiveRideId(item.rideId);
    setRideState(mappedState);
    setIncomingRide(mappedData);
    persistActiveRideState(mappedData, mappedState, item.rideId);
  };

  const handleToggleSharedAccepting = async () => {
    if (!sharedGroupRef.current || isTogglingShared) return;
    setIsTogglingShared(true);
    try {
      const nextVal = !sharedGroupRef.current.acceptingMore;
      const res = await api.patch('/rides/shared/group/toggle', { acceptingMore: nextVal });
      if (res?.data?.group && isMountedRef.current) {
        sharedGroupRef.current = res.data.group;
        setSharedGroup(res.data.group);
      }
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Não foi possível alterar novos embarques agora.');
    } finally {
      if (isMountedRef.current) setIsTogglingShared(false);
    }
  };

  async function handleArrived(targetRideId?: any) {
    const rideToMark = (typeof targetRideId === 'string' && targetRideId.length > 0) ? targetRideId : activeRideId;
    if (!rideToMark) return;
    setIsLoading(true);
    const payload = { rideId: rideToMark };

    const afterArrived = () => {
      if (rideToMark === activeRideIdRef.current) {
        setRideState('arrived');
        if (incomingRide) persistActiveRideState(incomingRide, 'arrived', rideToMark);
        setDriverEta(null);
      }
      if (sharedGroupRef.current) {
        lastActiveRideSyncRef.current = 0;
        syncActiveRideWithServer();
      }
      setIsLoading(false);
    };

    const processOffline = async () => {
      await saveActionToQueue('driver:arrived', payload);
      if (isMountedRef.current) afterArrived();
    };

    if (socket && socket.connected) {
      socket.timeout(4000).emit('driver:arrived', payload, async (err: any) => {
        if (!isMountedRef.current) return;
        if (err) {
          await processOffline();
        } else {
          afterArrived();
        }
      });
    } else {
      await processOffline();
    }
  }



  async function handleConfirmCancel(reason: string) {
    const rideToCancel = sharedModalRideId || activeRideIdRef.current || activeRideId;
    if (!rideToCancel) return;
    setShowCancelModal(false);
    setIsChatVisible(false);
    setIsLoading(true);

    // 🛡️ Garantia dupla idêntica ao passageiro: HTTP direto + Socket + Fila offline
    const httpCancelPromise = api.post('/drivers/rides/cancel', { rideId: rideToCancel, reason })
      .catch(() => api.post('/rides/cancel', { rideId: rideToCancel, reason }));

    if (socket && socket.connected) {
      socket.timeout(4000).emit('ride:cancel', {
        rideId: rideToCancel,
        userId: driver?.id,
        userType: 'DRIVER',
        reason
      }, async (err: any) => {
        try {
          await httpCancelPromise;
        } catch (httpErr) {
          if (err) {
            await saveActionToQueue('ride:cancel', { rideId: rideToCancel, userId: driver?.id, userType: 'DRIVER', reason });
          }
        }
        const hasOtherSharedRides = Boolean(
          sharedGroupRef.current &&
          sharedGroupRef.current.rides.some((r) => r.rideId !== rideToCancel)
        );
        setSharedModalRideId(null);
        if (hasOtherSharedRides) {
          lastActiveRideSyncRef.current = 0;
          await syncActiveRideWithServer();
          setIsLoading(false);
        } else {
          await resetDriverState();
        }
      });
    } else {
      try {
        await httpCancelPromise;
      } catch (httpErr) {
        await saveActionToQueue('ride:cancel', { rideId: rideToCancel, userId: driver?.id, userType: 'DRIVER', reason });
      }
      const hasOtherSharedRides = Boolean(
        sharedGroupRef.current &&
        sharedGroupRef.current.rides.some((r) => r.rideId !== rideToCancel)
      );
      setSharedModalRideId(null);
      if (hasOtherSharedRides) {
        lastActiveRideSyncRef.current = 0;
        await syncActiveRideWithServer();
        setIsLoading(false);
      } else {
        await resetDriverState();
      }
    }
  }

  async function handleStartRideWithOtp(otp: string, targetRideId?: string) {
    const rideToStart = (typeof targetRideId === 'string' && targetRideId.length > 0)
      ? targetRideId
      : (sharedModalRideId || activeRideId);
    if (!rideToStart) return;
    setIsLoading(true);
    const payload = { rideId: rideToStart, otp };

    const afterStart = () => {
      if (rideToStart === activeRideIdRef.current) {
        setRideState('in_progress');
        if (incomingRide) persistActiveRideState(incomingRide, 'in_progress', rideToStart);
      }
      setShowOtpModal(false);
      setShowFinishOtpModal(false);
      setSharedModalRideId(null);
      if (sharedGroupRef.current) {
        lastActiveRideSyncRef.current = 0;
        syncActiveRideWithServer();
      }
      setIsLoading(false);
    };

    const processOfflineStart = async () => {
      await saveActionToQueue('driver:start_ride', payload);
      if (isMountedRef.current) afterStart();
    };

    if (socket && socket.connected) {
      socket.timeout(5000).emit('driver:start_ride', payload, async (err: any, response: any) => {
        if (!isMountedRef.current) return;
        if (err) {
          await processOfflineStart();
        } else if (response?.error) {
          Alert.alert('Erro no PIN', response.message || 'PIN incorreto. Tente novamente.');
          setIsLoading(false);
        } else {
          afterStart();
        }
      });
    } else {
      await processOfflineStart();
    }
  }

  async function handleFinishRide(finishOtpCode?: string, targetRideId?: string, rideOverride?: SharedRidePassengerItem | null) {
    const rideToFinish = (typeof targetRideId === 'string' && targetRideId.length > 0)
      ? targetRideId
      : activeRideId;
    if (!rideToFinish) return;

    if (!rideOverride && incomingRide?.serviceType === 'DELIVERY' && incomingRide?.hasFinishPin !== false && !finishOtpCode) {
      setShowFinishOtpModal(true);
      return;
    }

    setIsLoading(true);

    const fallbackLat = Number(location?.coords?.latitude || rideOverride?.destinationLat || incomingRide?.destinationLat || BISSAU_CENTER_LAT);
    const fallbackLng = Number(location?.coords?.longitude || rideOverride?.destinationLng || incomingRide?.destinationLng || BISSAU_CENTER_LNG);
    const payload = {
      rideId: rideToFinish,
      dropoffLat: fallbackLat,
      dropoffLng: fallbackLng,
      ...(finishOtpCode ? { finishOtp: finishOtpCode } : {}),
    };

    const targetName = rideOverride?.passengerName || displayPassengerName;
    const finalPrice = Number(rideOverride?.priceXof ?? incomingRide?.priceXof ?? incomingRide?.estimatedPrice ?? 0);
    const paymentMethod = rideOverride?.paymentMethod || incomingRide?.paymentMethod || 'CASH';
    const fallbackTxId = incomingRide?.transactionId || `TRX-${rideToFinish.slice(0, 6).toUpperCase()}`;

    const openReceipt = (serverData?: any) => {
      setFinishedRideSummary({
        rideId: rideToFinish,
        passengerName: targetName,
        totalAmount: Number(serverData?.fareXOF ?? finalPrice),
        distanceKm: Number(serverData?.distanceKm ?? incomingRide?.distanceKm ?? 0),
        paymentMethod: paymentMethod,
        transactionId: serverData?.transactionId || fallbackTxId,
      });
      setFinishedRideId(rideToFinish);
      setFinishedTargetName(targetName);
      setIsLoading(false);
      setShowReceiptModal(true);
      if (sharedGroupRef.current && sharedGroupRef.current.rides.some((r) => r.rideId !== rideToFinish)) {
        lastActiveRideSyncRef.current = 0;
        syncActiveRideWithServer();
      }
    };

    // 🛡️ FINALIZAÇÃO ENTERPRISE INSTANTÂNEA: Dispara HTTP e Socket em paralelo para o passageiro receber na hora
    const httpFinishPromise = api.post(`/drivers/rides/${rideToFinish}/finish`, {
      finalLat: fallbackLat,
      finalLng: fallbackLng,
      ...(finishOtpCode ? { finishOtp: finishOtpCode } : {}),
    }).catch(() =>
      api.post(`/rides/${rideToFinish}/finish`, {
        finalLat: fallbackLat,
        finalLng: fallbackLng,
        ...(finishOtpCode ? { finishOtp: finishOtpCode } : {}),
      })
    );

    if (socket && socket.connected) {
      socket.timeout(5000).emit('driver:finish_ride', payload, async (err: any, response: any) => {
        if (!isMountedRef.current) return;
        if (response?.error && !String(response?.message || '').includes('RIDE_FINISHED')) {
          try {
            const httpRes = await httpFinishPromise;
            if (httpRes?.data?.success) {
              openReceipt(httpRes.data.data);
              return;
            }
          } catch {}
          setIsLoading(false);
          const errMsg = String(response.message || 'Não foi possível concluir a corrida.');
          if (errMsg.includes('OTP') || errMsg.includes('PIN')) {
            setShowFinishOtpModal(true);
          }
          Alert.alert('PIN de Entrega / Chegada', errMsg.replace(/^(FINISH_OTP_REQUIRED|INVALID_OTP):\s*/i, ''));
          return;
        }
        if (err) {
          try {
            const httpRes = await httpFinishPromise;
            if (httpRes?.data?.success) {
              openReceipt(httpRes.data.data);
              return;
            }
          } catch {}
          await saveActionToQueue('driver:finish_ride', payload);
          openReceipt();
          return;
        }
        openReceipt(response);
      });
    } else {
      try {
        const httpRes = await httpFinishPromise;
        if (httpRes?.data?.success) {
          openReceipt(httpRes.data.data);
          return;
        }
      } catch {}
      await saveActionToQueue('driver:finish_ride', payload);
      openReceipt();
    }
  }


  function handleNoShowCancel() {
    Alert.alert(
      'Cancelar por Ausência?',
      'O tempo limite de espera expirou. Deseja cancelar esta corrida e receber a taxa de cancelamento?',
      [
        { text: 'Aguardar mais um pouco', style: 'cancel' },
        { text: 'Confirmar No-Show', style: 'destructive', onPress: () => handleConfirmCancel('PASSENGER_NO_SHOW') }
      ]
    );
  }

  const {
    rideCheckVisible,
    rideCheckReason,
    rideCheckSecondsLeft,
    confirmAllGood,
    requestImmediateHelp,
  } = useRideCheckGuard({
    role: 'DRIVER',
    isActive: false,
    rideId: activeRideId,
    currentCoords: location?.coords || null,
    routeCoords: routeCoordinates,
    onAutoEscalated: () => setShowSosModal(true),
  });

  function handleSubmitRating(stars: number, tags: string[], comment: string, blockUser?: boolean) {
    const rideToRate = finishedRideId || activeRideId;
    const passengerTargetId = incomingRide?.passengerId || (incomingRide as any)?.passenger?.id;
    if (rideToRate && passengerTargetId && driver?.id) {
      const ratingPayload = {
        rideId: rideToRate,
        reviewerId: driver.id,
        reviewerType: 'DRIVER',
        receiverId: passengerTargetId,
        stars,
        tags,
        comment,
        blockUser: false
      };
      if (socket && socket.connected) {
        socket.timeout(4000).emit('ride:rate', ratingPayload, (err: any, res: any) => {
          if (err || res?.error) {
            api.post('/drivers/rides/rate', ratingPayload)
              .catch(() => api.post('/rides/rate', ratingPayload).catch(() => {}));
          }
        });
      } else {
        api.post('/drivers/rides/rate', ratingPayload)
          .catch(() => api.post('/rides/rate', ratingPayload).catch(() => {}));
      }
    }
    setShowRatingModal(false);
    setFinishedRideId(null);
    resetDriverState();
  }

  function handleCallPassenger() {
    const targetRideId = activeRideId || incomingRide?.rideId;
    if (!targetRideId) return;
    setCallRideId(String(targetRideId));
    setCallDirection('outgoing');
    setActiveCallLogId(null);
    setIsCallVisible(true);
  }

  const handleRecenterMap = () => {
    if (location?.coords && cameraRef.current) {
      cameraRef.current.setCamera({
        centerCoordinate: [location.coords.longitude, location.coords.latitude],
        zoomLevel: 16,
        animationDuration: 1000,
      });
    }
  };

  const toggleAudioRecording = async () => {
    try {
      if ((audioRecorder as any)?.isRecording) {
        if (typeof (audioRecorder as any)?.stopRecording === 'function') {
          await (audioRecorder as any).stopRecording();
        }
        Alert.alert('Gravação Encerrada', 'O áudio de segurança foi gravado localmente.');
      } else {
        if (typeof (audioRecorder as any)?.startRecording === 'function') {
          await (audioRecorder as any).startRecording();
        }
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
    } catch (err) {}
  };

  const topHeaderInset = Math.max((insets?.top || 0) + 12, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 12 : 16);
  const bottomInset = Math.max((insets?.bottom || 0) + 16, Platform.OS === 'android' ? 48 : 20);
  const collapsedSheetHeight = 96 + collapsedBottomPadding;
  const floatingButtonsBottom = isSheetExpanded
    ? Math.min(Math.max(220, (sheetHeight || 220) + 14), 380)
    : collapsedSheetHeight + 14;

  const activeOffer = (queuedOfferData && queuedOfferData.rideId !== activeRideId)
    ? queuedOfferData
    : (rideState === 'idle' ? incomingRide : null);

  const formattedStops = useMemo(() => {
    const stopsSource = activeOffer?.stops || incomingRide?.stops;
    if (!stopsSource) return [];
    let raw = stopsSource;
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw); } catch { raw = []; }
    }
    if (!Array.isArray(raw)) return [];
    return raw.map((s: any, idx: number) => ({
      id: s.id || `stop_${idx}`,
      address: s.address || s.name || s.extraStopAddress || `Parada ${idx + 1}`,
      referencePoint: s.referencePoint || s.extraStopReferencePoint || activeOffer?.extraStopReferencePoint || incomingRide?.extraStopReferencePoint || '',
      lat: Number(s.lat ?? s.latitude ?? 0),
      lng: Number(s.lng ?? s.longitude ?? 0),
      status: s.status || 'PENDING'
    }));
  }, [activeOffer?.stops, activeOffer?.extraStopReferencePoint, incomingRide?.stops, incomingRide?.extraStopReferencePoint]);

  const displayedRouteCoordinates = useMemo(() => {
    if (!routeCoordinates || routeCoordinates.length < 2) return routeCoordinates;
    const carLat = Number(snappedCarPos?.latitude ?? location?.coords?.latitude);
    const carLng = Number(snappedCarPos?.longitude ?? location?.coords?.longitude);
    const carHeading = Number(snappedCarPos?.heading ?? location?.coords?.heading);
    return trimRouteFromPosition(routeCoordinates, carLng, carLat, carHeading);
  }, [
    routeCoordinates,
    snappedCarPos?.latitude,
    snappedCarPos?.longitude,
    snappedCarPos?.heading,
    location?.coords?.latitude,
    location?.coords?.longitude,
    location?.coords?.heading,
  ]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* 🗺️ MAPA DE NAVEGAÇÃO MAPBOX */}
      <Mapbox.MapView
        style={StyleSheet.absoluteFill}
        styleURL={mapStyle}
        logoEnabled={false}
        compassEnabled={false}
        scaleBarEnabled={false}
        attributionEnabled={false}
        onDidFinishLoadingMap={() => setIsMapReady(true)}
        onCameraChanged={(state: any) => {
          const camHeading = Number(state?.properties?.heading);
          if (!isNaN(camHeading)) {
            const rounded = Math.round((camHeading + 360) % 360);
            setMapCameraHeading((prev) => (Math.abs(prev - rounded) >= 2 ? rounded : prev));
          }
        }}
      >
        <Mapbox.Camera
          ref={cameraRef}
          defaultSettings={{
            centerCoordinate: [
              Number(location?.coords.longitude || BISSAU_CENTER_LNG),
              Number(location?.coords.latitude || BISSAU_CENTER_LAT)
            ],
            zoomLevel: 16,
          }}
          animationMode="flyTo"
          animationDuration={1000}
        />

        {/* 🔴 ZONAS DE ALTA DEMANDA */}
        {isOnline && !isRideActive && (
          <Mapbox.ShapeSource id="demandZonesSource" shape={demandZonesData as any}>
            <Mapbox.CircleLayer
              id="demandZonesLayer"
              style={{
                circleRadius: 40,
                circleColor: '#FF3300',
                circleOpacity: 0.2,
                circleBlur: 0.6
              }}
            />
          </Mapbox.ShapeSource>
        )}

        {/* 🏎️ MARCADOR VEICULAR 3D ALINHADO COM A ROTA */}
        {isOnline && (snappedCarPos || location?.coords) && (() => {
          const carLat = Number(snappedCarPos?.latitude ?? location?.coords.latitude ?? 0);
          const carLng = Number(snappedCarPos?.longitude ?? location?.coords.longitude ?? 0);
          const worldHeading = Number(snappedCarPos?.heading ?? lastDriverCoordsRef.current?.heading ?? location?.coords.heading ?? 0);
          const screenRelativeRotation = Math.round((worldHeading - mapCameraHeading + 360) % 360);

          return (
            <Mapbox.MarkerView
              key={`driver-car-${driver?.id || 'active'}`}
              coordinate={[carLng, carLat]}
              anchor={{ x: 0.5, y: 0.5 }}
              allowOverlap={true}
            >
              <View pointerEvents="none" style={styles.vehicle3DContainer}>
                <View
                  style={[
                    styles.vehicle3DRotator,
                    {
                      transform: [
                        { rotate: `${screenRelativeRotation}deg` }
                      ]
                    }
                  ]}
                >
                  <Image
                    source={getVehicleTopDownIconAsset(
                      (driver as any)?.vehicleType || incomingRide?.vehicleType || 'PARTICULAR',
                      (driver as any)?.carColor || (driver as any)?.vehicleColor || 'BRANCO'
                    )}
                    style={styles.vehicle3DImage}
                    fadeDuration={0}
                    resizeMode="contain"
                  />
                </View>
              </View>
            </Mapbox.MarkerView>
          );
        })()}

        {/* 🛣️ LINHA DA ROTA COM BORDA DE ALTO CONTRASTE */}
        {displayedRouteCoordinates && displayedRouteCoordinates.length >= 2 && (
          <Mapbox.ShapeSource
            id="routeSource"
            shape={{
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: displayedRouteCoordinates }
            }}
          >
            <Mapbox.LineLayer
              id="routeLineCasing"
              style={{
                lineColor: '#0F172A',
                lineWidth: 9,
                lineOpacity: 0.85,
                lineCap: 'round',
                lineJoin: 'round'
              }}
            />
            <Mapbox.LineLayer
              id="routeLine"
              aboveLayerID="routeLineCasing"
              style={{
                lineColor: rideState === 'in_progress' ? '#3B82F6' : '#EAB308',
                lineWidth: 5.5,
                lineCap: 'round',
                lineJoin: 'round'
              }}
            />
          </Mapbox.ShapeSource>
        )}

        {/* 📍 PARADAS INTERMEDIÁRIAS */}
        {formattedStops.length > 0 && formattedStops.map((stop: any, index: number) => {
          if (!stop.lng || !stop.lat) return null;
          const isPassed = index < currentStopIndex;
          return (
            <Mapbox.PointAnnotation key={`stop-${stop.id || index}`} id={`stop-${stop.id || index}`} coordinate={[stop.lng, stop.lat]}>
              <View style={[styles.carMarkerContainer, { backgroundColor: isPassed ? '#64748B' : '#3B82F6' }]}>
                <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>P{index + 1}</Text>
              </View>
            </Mapbox.PointAnnotation>
          );
        })}

        {/* 🏁 PONTO DE DESEMBARQUE */}
        {incomingRide?.destinationLng != null && incomingRide?.destinationLat != null && !isNaN(Number(incomingRide.destinationLng)) && !isNaN(Number(incomingRide.destinationLat)) && (
          <Mapbox.PointAnnotation id="dropoffMarker" coordinate={[Number(incomingRide.destinationLng), Number(incomingRide.destinationLat)]}>
            <View style={styles.markerDestination}>
              <Ionicons name="flag" size={18} color="#FFFFFF" />
            </View>
          </Mapbox.PointAnnotation>
        )}
      </Mapbox.MapView>

      {/* 📊 HEADER SUPERIOR FLUTUANTE */}
      <View style={[styles.headerContainer, { top: topHeaderInset }]} pointerEvents="box-none">
        <View style={styles.headerRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
            <TouchableOpacity
              style={[styles.statusPill, isOnline ? styles.pillOnline : styles.pillOffline]}
              onPress={isOnline ? stopTracking : startTracking}
              disabled={rideState !== 'idle' || isLoading}
              activeOpacity={0.85}
            >
              <View style={[styles.statusDot, isOnline ? styles.dotGreen : styles.dotRed]} />
              <Text
                numberOfLines={1}
                style={[styles.statusPillText, { color: isOnline ? '#0F172A' : '#FFFFFF' }]}
              >
                {isOnline ? t('online', 'Online') : t('offline', 'Offline')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.earningsPill, { flexShrink: 1 }]}
              onPress={() => navigation.navigate('Earnings')}
              activeOpacity={0.85}
            >
              <Ionicons name="wallet-outline" size={15} color="#10B981" />
              <Text numberOfLines={1} style={styles.earningsPillText}>
                {formatCurrency(todayEarnings)} XOF
              </Text>
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              style={[
                styles.voiceToggleHeaderBtn,
                { backgroundColor: isVoiceAssistEnabled ? '#EAB308' : '#1E293B' }
              ]}
              onPress={toggleVoiceAssist}
              activeOpacity={0.85}
            >
              <Ionicons
                name={isVoiceAssistEnabled ? 'volume-high' : 'volume-mute'}
                size={18}
                color={isVoiceAssistEnabled ? '#0F172A' : '#94A3B8'}
              />
            </TouchableOpacity>

            <TouchableOpacity
                onPress={() => navigation.navigate('RentalsDriver')}
                activeOpacity={0.85}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: '#0F2537',
                  borderWidth: 1,
                  borderColor: '#EAB308',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: 6,
                }}
              >
                <Ionicons name="key-outline" size={18} color="#EAB308" />
              </TouchableOpacity>
              <NotificationBellButton onPress={() => navigation.navigate('Notifications')} style={{ marginRight: 6 }} />

            <TouchableOpacity style={styles.filterPill} onPress={() => setShowFilterModal(true)} activeOpacity={0.85}>
              <Ionicons name="options-outline" size={18} color="#EAB308" />
            </TouchableOpacity>

            <TouchableOpacity style={styles.profilePill} onPress={() => navigation.navigate('Profile')} activeOpacity={0.85}>
              {profileImageUrl ? (
                <Image source={{ uri: profileImageUrl }} style={styles.headerProfileImage} />
              ) : (
                <Ionicons name="person-circle-outline" size={24} color="#EAB308" />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {isLowBattery && !isRideActive && (
          <View style={styles.lowBatteryBanner}>
            <Ionicons name="battery-dead" size={13} color="#FFFFFF" />
            <Text style={styles.lowBatteryText}>
              Bateria Fraca ({Math.round((batteryLevel || 0) * 100)}%) - Modo Economia Ativo
            </Text>
          </View>
        )}
      </View>

      {/* 🎛️ BOTÕES FLUTUANTES */}
      <View style={[styles.floatingButtonsWrapper, { bottom: floatingButtonsBottom }]} pointerEvents="box-none">
        <TouchableOpacity style={styles.recenterButton} onPress={handleRecenterMap} activeOpacity={0.85}>
          <Ionicons name="locate" size={20} color="#EAB308" />
        </TouchableOpacity>

        {isOnline && (
          <TouchableOpacity style={styles.sosButton} onPress={() => setShowSosModal(true)} activeOpacity={0.85}>
            <Text style={styles.sosText}>🚨 SOS</Text>
          </TouchableOpacity>
        )}

        {rideState === 'in_progress' && (
          <TouchableOpacity
            style={[styles.audioRecordButton, audioRecorder.isRecording && styles.audioRecordButtonActive]}
            onPress={toggleAudioRecording}
            activeOpacity={0.85}
          >
            <Ionicons name={audioRecorder.isRecording ? 'mic' : 'mic-outline'} size={16} color="#FFFFFF" />
            <Text style={styles.audioRecordText}>{audioRecorder.isRecording ? 'Gravando...' : 'Gravar Áudio'}</Text>
          </TouchableOpacity>
        )}
      </View>

      <RideCheckAlertModal
        visible={false}
        reason={rideCheckReason}
        secondsLeft={rideCheckSecondsLeft}
        onConfirmOk={confirmAllGood}
        onNeedHelp={() => {
          requestImmediateHelp();
          setShowSosModal(true);
        }}
      />
      <DriverSOSModal visible={showSosModal} onClose={() => setShowSosModal(false)} currentRideId={activeRideId} />
      <RatingModal visible={showRatingModal} targetName={finishedTargetName} isDriverEvaluating={true} onClose={() => setShowRatingModal(false)} onSubmit={handleSubmitRating} />

      {/* 📋 PAINEL INFERIOR (BOTTOM SHEET) */}
      <KeyboardAvoidingView
        style={styles.bottomSheetWrapper}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        pointerEvents="box-none"
      >
        <Animated.View
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && Math.abs(h - sheetHeight) > 5) {
              setSheetHeight(h);
            }
          }}
          style={[
            styles.bottomSheet,
            {
              maxHeight: Math.max(260, Dimensions.get('window').height - topHeaderInset - 66),
              paddingBottom: bottomInset,
              transform: [{ translateY: panY }]
            }
          ]}
        >
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => snapToState(!isExpandedRef.current)}
            style={styles.dragHandleArea}
            {...panResponder.panHandlers}
          >
            <View style={styles.dragHandle} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
                <View style={{ width: 16, height: 3, borderRadius: 2, backgroundColor: '#CE1126' }} />
                <View style={{ width: 22, height: 3, borderRadius: 2, backgroundColor: '#FCD116' }} />
                <View style={{ width: 16, height: 3, borderRadius: 2, backgroundColor: '#009E49' }} />
              </View>
            <Text style={styles.dragHintText}>
              {isSheetExpanded ? '▼ Arraste para recolher' : '▲ Toque para expandir'}
            </Text>
          </TouchableOpacity>

          <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingBottom: 10 }}>
            {rideState === 'idle' && (
              <View style={styles.idleContainer}>
                <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  backgroundColor: isOnline ? 'rgba(16, 185, 129, 0.14)' : 'rgba(148, 163, 184, 0.12)',
                  borderWidth: 1,
                  borderColor: isOnline ? 'rgba(16, 185, 129, 0.45)' : 'rgba(148, 163, 184, 0.25)',
                  paddingHorizontal: 14,
                  paddingVertical: 6,
                  borderRadius: 20,
                  marginBottom: 10,
                }}>
                  <Ionicons
                    name={isOnline ? 'radio' : 'moon-outline'}
                    size={15}
                    color={isOnline ? '#34D399' : '#94A3B8'}
                  />
                  <Text style={{
                    color: isOnline ? '#34D399' : '#CBD5E1',
                    fontSize: 11,
                    fontWeight: '900',
                    letterSpacing: 0.6,
                  }}>
                    {isOnline ? 'RADAR ATIVO • RECEBENDO CHAMADAS' : 'MODO ESPERA • TURNO PAUSADO'}
                  </Text>
                </View>

                <Text style={styles.idleTitle}>{isOnline ? t('searching_requests', 'Buscando solicitações...') : t('ready_to_drive', 'Pronto para dirigir?')}</Text>
                <Text style={styles.idleSub}>
                  {isOnline ? t('searching_requests_sub', 'Mantenha o aplicativo aberto para receber chamados na sua região.') : t('ready_to_drive_sub', 'Fique online para começar a receber corridas.')}
                </Text>
                {!isOnline && (
                  <TouchableOpacity style={styles.goOnlineBtn} onPress={startTracking} activeOpacity={0.85}>
                    <Text style={styles.goOnlineText}>{t('go_online', 'Ficar Online')}</Text>
                  </TouchableOpacity>
                )}

                                {/* 🧭 TELEMETRIA & ATALHOS 3D DO TURNO (GRADE 2x2) */}
                <View style={{ width: '100%', gap: 10, marginTop: 14 }}>
                  <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
                    <TouchableOpacity
                      onPress={() => navigation.navigate('StoreDeliveries')}
                      activeOpacity={0.86}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#111C2E',
                        borderRadius: 16,
                        paddingVertical: 12,
                        paddingHorizontal: 10,
                        gap: 8,
                        borderWidth: 1,
                        borderTopColor: 'rgba(245, 158, 11, 0.55)',
                        borderColor: 'rgba(245, 158, 11, 0.28)',
                        shadowColor: '#020617',
                        shadowOffset: { width: 0, height: 6 },
                        shadowOpacity: 0.32,
                        shadowRadius: 10,
                        elevation: 5,
                      }}
                    >
                      <Illustration3D type="parcel" size={30} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ color: '#FBBF24', fontSize: 12.5, fontWeight: '800' }}>
                          Entregas
                        </Text>
                        <Text numberOfLines={1} style={{ color: '#94A3B8', fontSize: 10, fontWeight: '600', marginTop: 1 }}>
                          Food & Lojas
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => navigation.navigate('Wallet')}
                      activeOpacity={0.86}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#111C2E',
                        borderRadius: 16,
                        paddingVertical: 12,
                        paddingHorizontal: 10,
                        gap: 8,
                        borderWidth: 1,
                        borderTopColor: 'rgba(250, 204, 21, 0.45)',
                        borderColor: 'rgba(148, 163, 184, 0.22)',
                        shadowColor: '#020617',
                        shadowOffset: { width: 0, height: 6 },
                        shadowOpacity: 0.32,
                        shadowRadius: 10,
                        elevation: 5,
                      }}
                    >
                      <Illustration3D type="wallet" size={30} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ color: '#FDE047', fontSize: 12.5, fontWeight: '800' }}>
                          Carteira
                        </Text>
                        <Text numberOfLines={1} style={{ color: '#94A3B8', fontSize: 10, fontWeight: '600', marginTop: 1 }}>
                          Saldo & Conta
                        </Text>
                      </View>
                    </TouchableOpacity>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
                    <TouchableOpacity
                      onPress={() => navigation.navigate('Earnings')}
                      activeOpacity={0.86}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#111C2E',
                        borderRadius: 16,
                        paddingVertical: 12,
                        paddingHorizontal: 10,
                        gap: 8,
                        borderWidth: 1,
                        borderTopColor: 'rgba(16, 185, 129, 0.55)',
                        borderColor: 'rgba(16, 185, 129, 0.28)',
                        shadowColor: '#020617',
                        shadowOffset: { width: 0, height: 6 },
                        shadowOpacity: 0.32,
                        shadowRadius: 10,
                        elevation: 5,
                      }}
                    >
                      <Illustration3D type="chart" size={30} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ color: '#34D399', fontSize: 12.5, fontWeight: '800' }}>
                          Ganhos 7d
                        </Text>
                        <Text numberOfLines={1} style={{ color: '#94A3B8', fontSize: 10, fontWeight: '600', marginTop: 1 }}>
                          Resumo 7 dias
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => navigation.navigate('SafetyCenter')}
                      activeOpacity={0.86}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#111C2E',
                        borderRadius: 16,
                        paddingVertical: 12,
                        paddingHorizontal: 10,
                        gap: 8,
                        borderWidth: 1,
                        borderTopColor: 'rgba(56, 189, 248, 0.5)',
                        borderColor: 'rgba(56, 189, 248, 0.26)',
                        shadowColor: '#020617',
                        shadowOffset: { width: 0, height: 6 },
                        shadowOpacity: 0.32,
                        shadowRadius: 10,
                        elevation: 5,
                      }}
                    >
                      <Illustration3D type="shield" size={30} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ color: '#7DD3FC', fontSize: 12.5, fontWeight: '800' }}>
                          Segurança
                        </Text>
                        <Text numberOfLines={1} style={{ color: '#94A3B8', fontSize: 10, fontWeight: '600', marginTop: 1 }}>
                          Central SOS
                        </Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            )}

            {isRideActive && !incomingRide && (
              <View style={styles.idleContainer}>
                <Text style={styles.idleTitle}>{t('syncing_active_ride', 'Sincronizando corrida ativa...')}</Text>
                <Text style={styles.idleSub}>
                  Recuperando os detalhes da viagem com o servidor.
                </Text>
                <TouchableOpacity style={styles.goOnlineBtn} onPress={() => syncActiveRideWithServer()} activeOpacity={0.85}>
                  <Text style={styles.goOnlineText}>{t('update_now', 'Atualizar Agora')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {isRideActive && incomingRide && (
              <View style={styles.activeRideContainer}>
                <View style={styles.compactHeaderRow}>
                  <View style={styles.serviceBadgeRow}>
                    {incomingRide.serviceType === 'DELIVERY' ? (
                      <View style={[styles.serviceTypeBadge, { backgroundColor: '#3B82F6' }]}>
                        <Ionicons name="cube" size={12} color="#FFFFFF" />
                        <Text style={styles.serviceTypeBadgeText}>{t('parcel_delivery_upper', 'ENTREGA DE ENCOMENDA')}</Text>
                      </View>
                    ) : incomingRide.serviceType === 'RENTAL' ? (
                      <View style={[styles.serviceTypeBadge, { backgroundColor: '#7C3AED' }]}>
                        <Ionicons name="time" size={12} color="#FFFFFF" />
                        <Text style={styles.serviceTypeBadgeText}>{t('rental_upper', 'ALUGUEL')}</Text>
                      </View>
                    ) : (
                      <View style={[styles.serviceTypeBadge, { backgroundColor: '#EAB308' }]}>
                        <Ionicons name="car-sport" size={12} color="#0F172A" />
                        <Text style={[styles.serviceTypeBadgeText, { color: '#0F172A' }]}>{t('passenger_ride_upper', 'CORRIDA DE PASSAGEIRO')}</Text>
                      </View>
                    )}
                  </View>

                  {incomingRide?.priceXof ? (
                    <View style={styles.priceBadgeContainer}>
                      <Text style={styles.priceBadgeText}>{formatCurrency(incomingRide?.priceXof)} XOF</Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.etaHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <Text style={[styles.rideStateTitle, { flex: 1 }]}>
                      {rideState === 'accepted'
                        ? (driverEta ? `Chegando em ${driverEta} min` : 'Indo ao local de embarque')
                        : rideState === 'arrived'
                        ? 'Aguardando Cliente'
                        : (driverEta ? `Chegando ao destino em ${driverEta} min` : 'Viagem em Andamento')}
                    </Text>
                    {((rideState === 'in_progress' && incomingRide?.destinationLat) || (rideState !== 'in_progress' && incomingRide?.pickupLat)) ? (
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => setShowNavSheet(true)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: '#00A87E',
                          paddingHorizontal: 11,
                          paddingVertical: 7,
                          borderRadius: 12,
                          gap: 5,
                          marginLeft: 8,
                          borderWidth: 1,
                          borderTopColor: 'rgba(255,255,255,0.34)',
                          borderBottomColor: '#007E5E',
                          shadowColor: '#00A87E',
                          shadowOffset: { width: 0, height: 5 },
                          shadowOpacity: 0.34,
                          shadowRadius: 10,
                          elevation: 6,
                        }}
                      >
                        <Ionicons name="navigate" size={13} color="#05221B" />
                        <Text style={{ color: '#05221B', fontSize: 11.5, fontWeight: '900' }}>Maps / Waze</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {incomingRide?.pickupLat && incomingRide?.destinationLat ? (
                    <View style={styles.distanceBadge}>
                      <Text style={styles.distanceBadgeText}>
                        📏 {(
                          Number(incomingRide.distanceKm) > 0
                            ? Number(incomingRide.distanceKm)
                            : remainingDistanceKm != null && remainingDistanceKm > 0
                            ? remainingDistanceKm
                            : calculateDirectDistance(
                                incomingRide.pickupLat,
                                incomingRide.pickupLng,
                                incomingRide.destinationLat,
                                incomingRide.destinationLng ?? 0
                              )
                        ).toFixed(1)} km{rideState === 'accepted' && remainingDistanceKm != null && remainingDistanceKm > 0 ? ` (${remainingDistanceKm.toFixed(1)} km até embarque)` : ''} {driverEta ? `• ~${driverEta} min` : ''}
                      </Text>
                    </View>
                  ) : null}

                  {rideState === 'arrived' && (
                    <View style={styles.waitTimerBox}>
                      <Ionicons name="timer-outline" size={14} color={canCancelNoShow ? '#EF4444' : '#EAB308'} />
                      <Text style={[styles.waitTimerText, canCancelNoShow && { color: '#EF4444' }]}>
                        {canCancelNoShow ? 'Tempo limite atingido!' : `Tempo grátis: ${formatWaitTime(waitTimeLeft)}`}
                      </Text>
                    </View>
                  )}
                </View>

                <View style={styles.passengerProfileCard}>
                  <View style={styles.passengerPhotoContainer}>
                    {incomingRide.passengerPhoto ? (
                      <Image source={{ uri: formatImageUrl(incomingRide.passengerPhoto) }} style={styles.passengerPhoto} />
                    ) : (
                      <Ionicons name="person" size={18} color="#94A3B8" />
                    )}
                  </View>
                  <View style={styles.passengerDetails}>
                    <Text style={styles.passengerName}>{displayPassengerName}</Text>
                    <View style={styles.ratingRow}>
                      <Ionicons name="star" size={12} color="#EAB308" />
                      <Text style={styles.ratingText}>{incomingRide.passengerRating?.toFixed(1) || '5.0'}</Text>
                    </View>
                  </View>
                  {Boolean(incomingRide?.rideId || activeRideId) && (
                    <TouchableOpacity style={styles.callIconBtn} onPress={handleCallPassenger} activeOpacity={0.85}>
                      <Ionicons name="call" size={15} color="#0F172A" />
                    </TouchableOpacity>
                  )}
                </View>

                {/* 📍 ROTA E PARADAS NA CORRIDA ATIVA */}
                <View style={styles.routeAddressesContainer}>
                  <View style={styles.addressItem}>
                    <Ionicons name="location" size={16} color="#10B981" />
                    <View style={styles.addressTextWrapper}>
                      <Text style={styles.addressLabel}>{t('origin_colon', 'Origem:')}</Text>
                      <Text style={styles.addressValue} numberOfLines={2}>
                        {incomingRide?.originAddress || 'Local de Embarque'}
                      </Text>

                      {Boolean((incomingRide as any)?.pickupReferencePoint || (incomingRide as any)?.referencePoint) && (
                        <View style={styles.referenceBadgeYellow}>
                          <Ionicons name="compass" size={14} color="#EAB308" style={{ marginRight: 4 }} />
                          <Text style={styles.referenceBadgeYellowText}>
                            Ref. Embarque: {(incomingRide as any).pickupReferencePoint || (incomingRide as any).referencePoint}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  {formattedStops.length > 0 ? (
                    formattedStops.map((stop: any, idx: number) => (
                      <View key={`active-stop-${idx}`} style={styles.intermediateStopBox}>
                        <Ionicons name="navigate-circle" size={16} color="#3B82F6" />
                        <View style={styles.addressTextWrapper}>
                          <Text style={styles.intermediateStopLabel}>
                            Parada {idx + 1} de {formattedStops.length}:
                          </Text>
                          <Text style={styles.addressValue} numberOfLines={2}>{stop.address}</Text>
                          {Boolean(stop.referencePoint || stop.extraStopReferencePoint) && (
                            <View style={styles.referenceBadgeBlue}>
                              <Ionicons name="compass-outline" size={14} color="#3B82F6" style={{ marginRight: 4 }} />
                              <Text style={styles.referenceBadgeBlueText}>
                                Ref. Parada: {stop.referencePoint || stop.extraStopReferencePoint}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>
                    ))
                  ) : (incomingRide?.extraStopAddress) ? (
                    <View style={styles.intermediateStopBox}>
                      <Ionicons name="navigate-circle" size={16} color="#3B82F6" />
                      <View style={styles.addressTextWrapper}>
                        <Text style={styles.intermediateStopLabel}>{t('intermediate_stop_colon', 'Parada Intermediária:')}</Text>
                        <Text style={styles.addressValue} numberOfLines={2}>{incomingRide.extraStopAddress}</Text>
                        {Boolean((incomingRide as any)?.extraStopReferencePoint) && (
                          <View style={styles.referenceBadgeBlue}>
                            <Ionicons name="compass-outline" size={14} color="#3B82F6" style={{ marginRight: 4 }} />
                            <Text style={styles.referenceBadgeBlueText}>
                              Ref. Parada: {(incomingRide as any).extraStopReferencePoint}
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                  ) : null}

                  <View style={styles.addressItem}>
                    <Ionicons name="flag" size={16} color="#EF4444" />
                    <View style={styles.addressTextWrapper}>
                      <Text style={[styles.addressLabel, { color: '#EF4444' }]}>{t('final_dest_colon', 'Destino Final:')}</Text>
                      <Text style={styles.addressValue} numberOfLines={2}>
                        {incomingRide?.destinationAddress || 'Local de Desembarque'}
                      </Text>

                      {Boolean(
                        (incomingRide as any)?.dropoffReferencePoint ||
                        (incomingRide as any)?.destinationReferencePoint ||
                        ((incomingRide as any)?.referencePoint && !((incomingRide as any)?.pickupReferencePoint))
                      ) && (
                        <View style={styles.referenceBadgeRed}>
                          <Ionicons name="flag" size={14} color="#EF4444" style={{ marginRight: 4 }} />
                          <Text style={styles.referenceBadgeRedText}>
                            Ref. Destino: {
                              (incomingRide as any).dropoffReferencePoint ||
                              (incomingRide as any).destinationReferencePoint ||
                              (incomingRide as any).referencePoint
                            }
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                </View>

                {incomingRide?.serviceType === 'DELIVERY' && (
                  <View style={styles.deliveryDetailsCard}>
                    <Text style={styles.deliveryDetailsTitle}>{t('parcel_instructions_title', '📦 Instruções da Encomenda:')}</Text>
                    <Text style={styles.deliveryDetailsText}>Destinatário: {incomingRide.recipientName || 'Não especificado'}</Text>
                    {incomingRide.deliveryNotes ? <Text style={styles.deliveryNotes}>Nota: {incomingRide.deliveryNotes}</Text> : null}
                  </View>
                )}

                {/* BOTÕES DE AÇÃO DA CORRIDA */}
                {sharedGroup && sharedGroup.rides.length > 0 ? (
                  <SharedRideGroupPanel
                    group={sharedGroup}
                    selectedRideId={activeRideId}
                    isLoading={isLoading}
                    isToggling={isTogglingShared}
                    onSelectRide={handleSelectSharedRide}
                    onToggleAccepting={handleToggleSharedAccepting}
                    onActionRide={(item, action) => {
                      handleSelectSharedRide(item);
                      if (action === 'ARRIVED') {
                        handleArrived(item.rideId);
                      } else if (action === 'START') {
                        if (!item.hasStartPin) {
                          handleStartRideWithOtp('', item.rideId);
                        } else {
                          setSharedModalRideId(item.rideId);
                          setShowOtpModal(true);
                        }
                      } else if (action === 'FINISH') {
                        handleFinishRide(undefined, item.rideId, item);
                      }
                    }}
                    onChatRide={(item) => {
                      handleSelectSharedRide(item);
                      setSharedModalRideId(item.rideId);
                      setUnreadCount(0);
                      setIsChatVisible(true);
                    }}
                    onCallRide={(item) => {
                      handleSelectSharedRide(item);
                      setSharedModalPassengerName(item.passengerName);
                      setSharedModalPassengerPhoto(item.passengerPhoto || null);
                      handleCallPassenger();
                    }}
                    onCancelRide={(item) => {
                      handleSelectSharedRide(item);
                      setSharedModalRideId(item.rideId);
                      setShowCancelModal(true);
                    }}
                  />
                ) : (
                <>
                {rideState !== 'in_progress' && (
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={styles.actionButtonSecondary}
                      onPress={() => {
                        setUnreadCount(0);
                        setIsChatVisible(true);
                      }}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="chatbubbles-outline" size={16} color="#EAB308" />
                      <Text style={styles.actionButtonSecondaryText}>Chat</Text>
                      {unreadCount > 0 && (
                        <View style={styles.chatBadgeContainer}>
                          <Text style={styles.chatBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                        </View>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity style={styles.actionButtonSecondary} onPress={handleCallPassenger}>
                      <Ionicons name="call-outline" size={16} color="#10B981" />
                      <Text style={[styles.actionButtonSecondaryText, { color: '#10B981' }]}>{t('call_btn', 'Ligar')}</Text>
                    </TouchableOpacity>

                    {canCancelNoShow ? (
                      <TouchableOpacity style={styles.noShowBtnDanger} onPress={handleNoShowCancel}>
                        <Ionicons name="alert-circle" size={16} color="#FFFFFF" />
                        <Text style={styles.noShowBtnText}>{t('no_show_btn', 'No-Show')}</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[
                          styles.cancelButtonDanger,
                          {
                            backgroundColor: '#26141A',
                            borderWidth: 1,
                            borderColor: 'rgba(248, 113, 113, 0.5)',
                            shadowColor: '#000',
                            shadowOffset: { width: 0, height: 3 },
                            shadowOpacity: 0.28,
                            shadowRadius: 6,
                            elevation: 4,
                          },
                        ]}
                        onPress={() => setShowCancelModal(true)}
                        activeOpacity={0.85}
                      >
                        <Ionicons name="close-circle-outline" size={16} color="#F87171" />
                        <Text style={[styles.cancelButtonText, { color: '#F87171' }]}>{t('cancel', 'Cancelar')}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {rideState === 'accepted' && (
                  <TouchableOpacity
                    style={[styles.actionBtnPrimary, { backgroundColor: '#00A87E', borderTopWidth: 1, borderTopColor: 'rgba(110, 231, 183, 0.45)', shadowColor: '#00A87E', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.36, shadowRadius: 12, elevation: 8 }, isLoading && { opacity: 0.75 }]}
                    onPress={handleArrived}
                    disabled={isLoading}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.actionBtnText, { color: '#05221B' }]}>{isLoading ? 'Enviando...' : 'CHEGUEI AO LOCAL'}</Text>
                  </TouchableOpacity>
                )}

                {rideState === 'arrived' && (
                  <TouchableOpacity
                    style={[styles.actionBtnPrimary, { backgroundColor: '#00A87E', borderTopWidth: 1, borderTopColor: 'rgba(110, 231, 183, 0.45)', shadowColor: '#00A87E', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.36, shadowRadius: 12, elevation: 8 }]}
                    onPress={() => {
                      if (incomingRide?.hasStartPin === false) {
                        handleStartRideWithOtp('');
                      } else {
                        setShowOtpModal(true);
                      }
                    }}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.actionBtnText, { color: '#05221B' }]}>
                      {incomingRide?.hasStartPin === false
                        ? (incomingRide?.serviceType === 'DELIVERY' ? 'INICIAR ENTREGA' : 'INICIAR VIAGEM')
                        : t('enter_pin_start_upper', 'INSERIR PIN / INICIAR')}
                    </Text>
                  </TouchableOpacity>
                )}

                {rideState === 'in_progress' && (
                  <TouchableOpacity
                    style={[styles.actionBtnPrimary, { backgroundColor: '#00A87E', borderTopWidth: 1, borderTopColor: 'rgba(110, 231, 183, 0.45)', shadowColor: '#00A87E', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.36, shadowRadius: 12, elevation: 8 }, isLoading && { opacity: 0.75 }]}
                    onPress={() => handleFinishRide()}
                    disabled={isLoading}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.actionBtnText, { color: '#05221B' }]}>{isLoading ? 'Processando...' : 'FINALIZAR E COBRAR'}</Text>
                  </TouchableOpacity>
                )}
                </>
                )}
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>

      {/* 🧾 MODAL UNIFICADO DE RECIBO */}
      <Modal
        visible={showReceiptModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setShowReceiptModal(false);
          resetDriverState();
        }}
      >
        <View style={styles.receiptOverlay}>
          <View style={styles.receiptContainer}>
            <View style={styles.receiptHeaderIcon}>
              <Ionicons name="checkmark-circle" size={60} color="#10B981" />
            </View>

            <Text style={styles.receiptTitle}>{t('service_completed_title', 'Serviço Concluído!')}</Text>
            <Text style={styles.receiptSubtitle}>{t('ride_completed_sub', 'Corrida finalizada com sucesso. Confira os detalhes abaixo:')}</Text>

            {finishedRideSummary?.paymentMethod === 'CORPORATE' || finishedRideSummary?.paymentMethod === 'CORPORATE_B2B' ? (
              <View style={styles.paidOnlineBox}>
                <Ionicons name="briefcase" size={22} color="#2563EB" />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.paidOnlineTitle}>
                    VIAGEM CORPORATIVA (B2B)
                  </Text>
                  <Text style={styles.paidOnlineSub}>
                    Faturado direto para a empresa. <Text style={{ fontWeight: 'bold', color: '#EF4444' }}>NÃO cobre dinheiro do passageiro!</Text>
                  </Text>
                </View>
              </View>
            ) : finishedRideSummary?.paymentMethod === 'ORANGE_MONEY' || finishedRideSummary?.paymentMethod === 'MTN_MOMO' ? (
              <View style={styles.paidOnlineBox}>
                <Ionicons name="shield-checkmark-sharp" size={22} color="#FF6600" />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.paidOnlineTitle}>
                    PAGO VIA {finishedRideSummary?.paymentMethod === 'ORANGE_MONEY' ? 'ORANGE MONEY' : 'TELECEL (MTN)'}
                  </Text>
                  <Text style={styles.paidOnlineSub}>
                    O valor foi debitado digitalmente. <Text style={{ fontWeight: 'bold', color: '#EF4444' }}>NÃO cobre dinheiro em espécie!</Text>
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.collectCashBox}>
                <Ionicons name="cash-outline" size={22} color="#10B981" />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.collectCashTitle}>{t('collect_cash_upper', 'COBRAR EM DINHEIRO 💵')}</Text>
                  <Text style={styles.collectCashSub}>{t('collect_cash_sub', 'Cobre o valor exato abaixo diretamente do passageiro.')}</Text>
                </View>
              </View>
            )}

            <View style={styles.receiptValueContainer}>
              <Text style={styles.receiptValueLabel}>{t('total_earned_colon', 'Total Ganho:')}</Text>
              <Text style={styles.receiptValueText}>
                {finishedRideSummary?.totalAmount
                  ? `${Number(finishedRideSummary.totalAmount).toLocaleString('pt-GW')} XOF`
                  : '0 XOF'}
              </Text>
              {Number(finishedRideSummary?.distanceKm) > 0 && (
                <Text style={{ color: '#94A3B8', fontSize: 13, fontWeight: '600', marginTop: 4 }}>
                  📍 Distância percorrida: {Number(finishedRideSummary.distanceKm).toFixed(1)} km
                </Text>
              )}
              <Text style={styles.receiptTrxId}>ID da Transação: {finishedRideSummary?.transactionId || 'N/A'}</Text>
            </View>

            <View style={styles.receiptActionButtons}>
              <TouchableOpacity
                style={styles.ratePassengerBtn}
                activeOpacity={0.85}
                onPress={() => {
                  setShowReceiptModal(false);
                  setShowRatingModal(true);
                }}
              >
                <Ionicons name="star" size={18} color="#0F172A" style={{ marginRight: 6 }} />
                <Text style={styles.ratePassengerBtnText}>{t('rate_client_btn', 'Avaliar Cliente')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.closeReceiptBtn}
                activeOpacity={0.8}
                onPress={() => {
                  setShowReceiptModal(false);
                  resetDriverState();
                }}
              >
                <Text style={styles.closeReceiptBtnText}>{t('finish_back_to_map', 'Concluir e Voltar ao Mapa')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ⚙️ MODAL DE FILTROS E PREFERÊNCIAS */}
      <Modal visible={showFilterModal} transparent animationType="slide">
        <View style={styles.filterModalOverlay}>
          <View style={[styles.filterModalCard, { paddingBottom: Math.max((insets?.bottom || 0) + 24, Platform.OS === 'android' ? 36 : 20) }]}>
            <Text style={styles.filterModalTitle}>{t('call_preferences_title', 'Preferências de Chamada')}</Text>
            <Text style={styles.filterModalSub}>{t('call_preferences_sub', 'Selecione os serviços que deseja receber e opcionalidades:')}</Text>

            <View style={styles.filterRow}>
              <View style={styles.filterLabelContainer}>
                <Ionicons name="volume-high" size={18} color="#EAB308" />
                <Text style={styles.filterLabelText}>{t('voice_assistance_label', 'Assistência por Voz')}</Text>
              </View>
              <Switch
                value={isVoiceAssistEnabled}
                onValueChange={toggleVoiceAssist}
                trackColor={{ false: '#334155', true: '#EAB308' }}
              />
            </View>

            <View style={styles.filterRow}>
              <View style={styles.filterLabelContainer}>
                <Ionicons name="car-sport" size={18} color="#EAB308" />
                <Text style={styles.filterLabelText}>{t('passenger_rides_label', 'Corridas de Passageiro')}</Text>
              </View>
              <Switch value={serviceFilters.RIDE} onValueChange={(val) => setServiceFilters(prev => ({ ...prev, RIDE: val }))} trackColor={{ false: '#334155', true: '#EAB308' }} />
            </View>

            <View style={styles.filterRow}>
              <View style={styles.filterLabelContainer}>
                <Ionicons name="cube" size={18} color="#3B82F6" />
                <Text style={styles.filterLabelText}>{t('parcel_deliveries_label', 'Entregas de Encomenda')}</Text>
              </View>
              <Switch value={serviceFilters.DELIVERY} onValueChange={(val) => setServiceFilters(prev => ({ ...prev, DELIVERY: val }))} trackColor={{ false: '#334155', true: '#3B82F6' }} />
            </View>

            <View style={styles.filterRow}>
              <View style={styles.filterLabelContainer}>
                <Ionicons name="time" size={18} color="#7C3AED" />
                <Text style={styles.filterLabelText}>{t('service_rental', 'Aluguel')}</Text>
              </View>
              <Switch value={serviceFilters.RENTAL} onValueChange={(val) => setServiceFilters(prev => ({ ...prev, RENTAL: val }))} trackColor={{ false: '#334155', true: '#7C3AED' }} />
            </View>

            <TouchableOpacity
              style={styles.closeFilterBtn}
              onPress={() => setShowFilterModal(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.closeFilterText}>{t('save_preferences_btn', 'Salvar Preferências')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 🧭 NAVEGAÇÃO TURBYTURN */}
      <TurnByTurnSheet
        visible={showNavSheet}
        onClose={() => setShowNavSheet(false)}
        destination={navDestination}
        isIntermediateStop={isNavigatingToStop}
        onConfirmStop={() => setCurrentStopIndex(prev => prev + 1)}
        onSelectExternalApp={() => {
          const rId = activeRideIdRef.current || activeRideId;
          if (rId && navDestination) {
            AsyncStorage.setItem(
              '@nobai245:activeRouteMetrics',
              JSON.stringify({
                rideId: rId,
                durationMinutes: driverEtaRef.current ?? driverEta ?? undefined,
                distanceKm: remainingDistanceKmRef.current ?? remainingDistanceKm ?? undefined,
                phase: rideStateRef.current,
                targetLat: navDestination.latitude,
                targetLng: navDestination.longitude,
                updatedAt: Date.now(),
              })
            ).catch(() => {});
          }
        }}
      />

      {/* 🔔 MODAL DE OFERTA DE CORRIDA */}
      <Modal visible={!!activeOffer} transparent animationType="fade">
        <View style={styles.newRequestOverlay}>
          <View style={styles.newRequestCard}>
            {isRideActive && (
              <View style={styles.queuedBadge}>
                <Ionicons name="layers-outline" size={16} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontWeight: 'bold', fontSize: 12 }}>
                  {activeOffer?.isShared && activeOffer?.sharedInfo?.isAddingToGroup
                    ? 'PASSAGEIRO EXTRA NA ROTA PARTILHADA'
                    : 'PRÓXIMA CORRIDA (ADICIONAR À FILA)'}
                </Text>
              </View>
            )}

            <View style={styles.newRequestHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name={activeOffer?.serviceType === 'DELIVERY' ? 'cube' : 'car-sport'} size={18} color="#EAB308" />
                <Text style={styles.newRequestTitle}>
                  {activeOffer?.isShared
                    ? (activeOffer?.sharedInfo?.isAddingToGroup ? 'Passageiro na Rota!' : 'Corrida Partilhada!')
                    : (isRideActive ? t('queued_ride_request', 'Nova Oferta em Fila!') : t('new_ride_request', 'Nova Corrida!'))}
                </Text>
              </View>
              <View style={styles.newRequestPriceBadge}>
                <Text style={styles.newRequestPriceText}>{formatCurrency(activeOffer?.priceXof)} XOF</Text>
              </View>
            </View>

            {activeOffer?.isShared && (
              <SharedOfferBadge
                sharedInfo={activeOffer?.sharedInfo}
                seatsRequested={activeOffer?.seatsRequested}
                discountPercent={activeOffer?.sharedDiscountPercent}
              />
            )}

            <View style={styles.progressBarContainer}>
              <View style={[styles.progressBarFill, { width: `${Math.max(0, Math.min(100, (timeLeft / OFFER_DURATION_SEC) * 100))}%` }]} />
            </View>
            <Text style={styles.timerText}>Tempo restante: {timeLeft}s</Text>

            {(() => {
              const pm = String(activeOffer?.paymentMethod || 'CASH').toUpperCase();
              const isCorp = pm === 'CORPORATE' || pm === 'CORPORATE_B2B';
              const isPrepaid = !isCorp && pm !== 'CASH';
              const providerLabel =
                pm === 'ORANGE_MONEY' ? 'ORANGE MONEY' :
                pm === 'MTN_MOMO' || pm === 'TELECEL' || pm === 'TELECEL_MOMO' ? 'TELECEL / MTN' :
                pm === 'WALLET' ? 'CARTEIRA DIGITAL' : 'PAGO ONLINE';

              if (isCorp) {
                return (
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#0C1A28', borderColor: 'rgba(56, 189, 248, 0.4)', borderWidth: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 10, gap: 8 }}>
                    <Ionicons name="briefcase" size={18} color="#38BDF8" />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#7DD3FC' }}>CORRIDA CORPORATIVA (B2B) • JÁ FATURADA</Text>
                      <Text style={{ fontSize: 11, fontWeight: '600', color: '#93C5FD' }}>NÃO cobrar dinheiro do passageiro.</Text>
                    </View>
                  </View>
                );
              }

              if (isPrepaid) {
                return (
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#0E2421', borderColor: 'rgba(0, 224, 164, 0.45)', borderWidth: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 10, gap: 8 }}>
                    <Ionicons name="checkmark-circle" size={18} color="#34D399" />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#34D399' }}>PAGO ANTECIPADAMENTE ({providerLabel})</Text>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#6EE7B7' }}>Valor já pago no app • NÃO cobrar dinheiro!</Text>
                    </View>
                  </View>
                );
              }

              return (
                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#241D0F', borderColor: 'rgba(250, 204, 21, 0.45)', borderWidth: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 10, gap: 8 }}>
                  <Ionicons name="cash" size={18} color="#FACC15" />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#FDE68A' }}>PAGAMENTO EM DINHEIRO</Text>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#FACC15' }}>Cobrar {formatCurrency(activeOffer?.priceXof)} XOF do passageiro ao final.</Text>
                  </View>
                </View>
              );
            })()}

            <View style={styles.modalPassengerRow}>
              <View style={styles.passengerPhotoContainerSm}>
                {activeOffer?.passengerPhoto ? (
                  <Image source={{ uri: formatImageUrl(activeOffer.passengerPhoto) }} style={{ width: '100%', height: '100%', borderRadius: 19 }} />
                ) : (
                  <Ionicons name="person" size={18} color="#94A3B8" />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
                <Text
                  style={styles.modalPassengerName}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {activeOffer?.guestName || activeOffer?.passengerName || 'Passageiro'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Ionicons name="star" size={12} color="#EAB308" />
                    <Text style={styles.modalPassengerRating}>{activeOffer?.passengerRating?.toFixed(1) || '5.0'}</Text>
                  </View>
                  {Number(activeOffer?.distanceKm) > 0 && (
                    <View style={styles.distanceBadge}>
                      <Text style={styles.distanceBadgeText}>
                        📏 {Number(activeOffer?.distanceKm).toFixed(1)} km
                        {Number(activeOffer?.durationMin) > 0 ? ` • ~${activeOffer?.durationMin} min` : ''}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </View>

            <View style={styles.routeTimelineContainer}>
              <View style={styles.timelineRow}>
                <Ionicons name="location" size={16} color="#10B981" />
                <View style={styles.timelineTextContainer}>
                  <Text style={styles.timelineLabel}>{t('pickup_at_upper', 'BUSCAR EM:')}</Text>
                  <Text style={styles.timelineAddress} numberOfLines={2}>
                    {activeOffer?.originAddress || 'Local de origem'}
                  </Text>
                  {Boolean((activeOffer as any)?.pickupReferencePoint || (activeOffer as any)?.referencePoint) && (
                    <View style={styles.referenceBadgeYellow}>
                      <Ionicons name="compass" size={14} color="#EAB308" style={{ marginRight: 4 }} />
                      <Text style={styles.referenceBadgeYellowText}>
                        Ref. Embarque: {(activeOffer as any)?.pickupReferencePoint || (activeOffer as any)?.referencePoint}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              {formattedStops.length > 0 ? (
                formattedStops.map((stop: any, idx: number) => (
                  <View key={`offer-stop-${idx}`} style={styles.intermediateStopBox}>
                    <Ionicons name="navigate-circle" size={16} color="#3B82F6" />
                    <View style={styles.timelineTextContainer}>
                      <Text style={styles.intermediateStopLabel}>PARADA {idx + 1} DE {formattedStops.length}:</Text>
                      <Text style={styles.timelineAddress} numberOfLines={2}>{stop.address}</Text>
                      {Boolean(stop.referencePoint) && (
                        <View style={styles.referenceBadgeBlue}>
                          <Ionicons name="compass-outline" size={14} color="#3B82F6" style={{ marginRight: 4 }} />
                          <Text style={styles.referenceBadgeBlueText}>Ref. Parada: {stop.referencePoint}</Text>
                        </View>
                      )}
                    </View>
                  </View>
                ))
              ) : (activeOffer?.extraStopAddress || incomingRide?.extraStopAddress) ? (
                <View style={styles.intermediateStopBox}>
                  <Ionicons name="navigate-circle" size={16} color="#3B82F6" />
                  <View style={styles.timelineTextContainer}>
                    <Text style={styles.intermediateStopLabel}>{t('intermediate_stop_upper', 'PARADA INTERMEDIÁRIA:')}</Text>
                    <Text style={styles.timelineAddress} numberOfLines={2}>
                      {activeOffer?.extraStopAddress || incomingRide?.extraStopAddress}
                    </Text>
                    {Boolean((activeOffer as any)?.extraStopReferencePoint) && (
                      <View style={styles.referenceBadgeBlue}>
                        <Ionicons name="compass-outline" size={14} color="#3B82F6" style={{ marginRight: 4 }} />
                        <Text style={styles.referenceBadgeBlueText}>
                          Ref. Parada: {(activeOffer as any)?.extraStopReferencePoint}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              ) : null}

              <View style={styles.timelineRow}>
                <Ionicons name="flag" size={16} color="#EF4444" />
                <View style={styles.timelineTextContainer}>
                  <Text style={styles.timelineLabel}>{t('take_to_upper', 'LEVAR PARA:')}</Text>
                  <Text style={styles.timelineAddress} numberOfLines={2}>
                    {activeOffer?.destinationAddress || 'Local de destino'}
                  </Text>
                  {Boolean(
                    (activeOffer as any)?.dropoffReferencePoint ||
                    (activeOffer as any)?.destinationReferencePoint ||
                    ((activeOffer as any)?.referencePoint && !((activeOffer as any)?.pickupReferencePoint))
                  ) && (
                    <View style={styles.referenceBadgeRed}>
                      <Ionicons name="flag" size={14} color="#EF4444" style={{ marginRight: 4 }} />
                      <Text style={styles.referenceBadgeRedText}>
                        Ref. Destino: {
                          (activeOffer as any).dropoffReferencePoint ||
                          (activeOffer as any).destinationReferencePoint ||
                          (activeOffer as any).referencePoint
                        }
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </View>

            {/* Botões de Ação */}
            <View style={styles.newRequestActions}>
              <TouchableOpacity
                style={styles.rejectBtn}
                onPress={() => {
                  Vibration.cancel();
                  markOfferDismissed(activeOffer?.rideId || activeOfferRideIdRef.current);
                  offerExpiresAtRef.current = null;
                  activeOfferRideIdRef.current = null;
                  setQueuedOfferData(null);
                  if (rideStateRef.current === 'idle') {
                    incomingRideRef.current = null;
                    setIncomingRide(null);
                  }
                  setTimeLeft(OFFER_DURATION_SEC);
                }}
                disabled={isLoading}
                activeOpacity={0.8}
              >
                <Text style={styles.rejectText}>{t('decline_ride', 'Recusar')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.acceptBtn, isLoading && { opacity: 0.7 }]}
                activeOpacity={0.85}
                disabled={isLoading}
                onPress={() => {
                  if (isLoading) return;
                  if (activeOffer?.rideId && driver?.id) {
                    const lat = Number(location?.coords?.latitude || BISSAU_CENTER_LAT);
                    const lng = Number(location?.coords?.longitude || BISSAU_CENTER_LNG);
                    acceptRide(activeOffer.rideId, driver.id, lat, lng);
                  }
                }}
              >
                <Text style={styles.acceptText}>
                  {isLoading ? 'Aceitando...' : (activeOffer?.isShared && activeOffer?.sharedInfo?.isAddingToGroup ? 'Aceitar Passageiro' : (isRideActive ? 'Adicionar à Fila 🔄' : 'Aceitar Chamada'))}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <ChatModal
        visible={isChatVisible}
        onClose={() => {
          setIsChatVisible(false);
          setSharedModalRideId(null);
          setUnreadCount(0);
        }}
        socket={socket}
        rideId={sharedModalRideId || activeRideId || incomingRide?.rideId || ''}
        currentRole="driver"
        currentUserPhoto={profileImageUrl}
        otherUserName={sharedModalPassengerName || displayPassengerName}
        otherUserPhoto={formatImageUrl(sharedModalPassengerPhoto || incomingRide?.passengerPhoto)}
      />

      <InAppCallModal
        visible={isCallVisible}
        onClose={() => setIsCallVisible(false)}
        socket={socket}
        rideId={callRideId || activeRideId || incomingRide?.rideId || ''}
        currentRole="driver"
        otherUserName={sharedModalPassengerName || displayPassengerName}
        otherUserPhoto={formatImageUrl(sharedModalPassengerPhoto || incomingRide?.passengerPhoto)}
        initialDirection={callDirection}
        callLogId={activeCallLogId}
      />

      <StartRideOtpModal
        visible={showOtpModal}
        title={incomingRide?.serviceType === 'DELIVERY' ? 'Digite o PIN de Coleta' : 'Digite o PIN de Embarque'}
        subtitle={
          incomingRide?.serviceType === 'DELIVERY'
            ? 'Solicite o código de 4 dígitos de coleta antes de iniciar a entrega.'
            : 'Solicite o código de 4 dígitos ao passageiro para iniciar a viagem com segurança.'
        }
        onCancel={() => { setShowOtpModal(false); setSharedModalRideId(null); }}
        onSubmitOtp={handleStartRideWithOtp}
      />

      <StartRideOtpModal
        visible={showFinishOtpModal && incomingRide?.serviceType === 'DELIVERY'}
        title={incomingRide?.serviceType === 'DELIVERY' ? 'Digite o PIN de Entrega' : 'Digite o PIN de Chegada'}
        subtitle={
          incomingRide?.serviceType === 'DELIVERY'
            ? 'Solicite o código de 4 dígitos ao destinatário para confirmar a entrega com segurança.'
            : 'Solicite o código de 4 dígitos de chegada ao passageiro para finalizar a viagem.'
        }
        confirmLabel="Confirmar e Finalizar"
        onCancel={() => setShowFinishOtpModal(false)}
        onSubmitOtp={(pin) => {
          setShowFinishOtpModal(false);
          handleFinishRide(pin);
        }}
      />

      <CancelModal
        visible={showCancelModal}
        userType="DRIVER"
        isPenaltyApplicable={false}
        onClose={() => { setShowCancelModal(false); setSharedModalRideId(null); }}
        onConfirm={handleConfirmCancel}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// ESTILOS UNIFICADOS DO MOTORISTA
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  voiceToggleHeaderBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 8,
    elevation: 8,
  },
  vehicle3DContainer: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  vehicle3DRotator: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  vehicle3DImage: {
    width: 36,
    height: 36,
  },
  carMarkerContainer: {
    backgroundColor: '#EAB308',
    padding: 8,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#0F172A',
    elevation: 5,
  },
  markerDestination: {
    backgroundColor: '#EF4444',
    padding: 8,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    elevation: 5,
  },
  headerContainer: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 15,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 22,
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.34,
    shadowRadius: 8,
    elevation: 8,
    borderWidth: 1,
  },
  pillOnline: {
    backgroundColor: '#EAB308',
    borderColor: '#CA8A04',
  },
  pillOffline: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  dotGreen: {
    backgroundColor: '#0F172A',
  },
  dotRed: {
    backgroundColor: '#EF4444',
  },
  statusPillText: {
    fontSize: 13,
    fontWeight: '800',
  },
  earningsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0B1220',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.34,
    shadowRadius: 8,
    elevation: 8,
    gap: 6,
    flexShrink: 1,
  },
  earningsPillText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '800',
  },
  filterPill: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#0B1220',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 8,
    elevation: 8,
  },
  profilePill: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#0B1220',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(234, 179, 8, 0.5)',
    overflow: 'hidden',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 8,
    elevation: 8,
  },
  headerProfileImage: {
    width: '100%',
    height: '100%',
  },
  lowBatteryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EF4444',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginTop: 8,
    gap: 6,
  },
  lowBatteryText: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: '700',
  },
  floatingButtonsWrapper: {
    position: 'absolute',
    right: 14,
    bottom: 220,
    alignItems: 'flex-end',
    gap: 10,
    zIndex: 12,
  },
  recenterButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 6,
  },
  sosButton: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F87171',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 6,
  },
  sosText: {
    color: '#FFF',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.3,
  },
  audioRecordButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#334155',
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 6,
  },
  audioRecordButtonActive: {
    backgroundColor: '#EF4444',
    borderColor: '#DC2626',
  },
  audioRecordText: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: '800',
  },
  chatBadgeContainer: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: '#EF4444',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: '#0F172A',
  },
  chatBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
    textAlign: 'center',
  },
  bottomSheetWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  bottomSheet: {
    backgroundColor: '#0B1220',
    ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(26px) saturate(170%)', WebkitBackdropFilter: 'blur(26px) saturate(170%)' } as any) : {}),
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 20,
    paddingTop: 8,
    borderTopWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -10 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 26,
    minHeight: 185,
  },
  dragHandleArea: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 8,
  },
  dragHandle: {
    width: 40,
    height: 5,
    backgroundColor: '#475569',
    borderRadius: 3,
  },
  dragHintText: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
  },
  idleContainer: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  idleTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 6,
  },
  idleSub: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16,
  },
  goOnlineBtn: {
    backgroundColor: '#EAB308',
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 18,
    width: '100%',
    alignItems: 'center',
    borderBottomWidth: 3,
    borderBottomColor: '#CA8A04',
    shadowColor: '#EAB308',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.38,
    shadowRadius: 12,
    elevation: 10,
  },
  goOnlineText: {
    color: '#0F172A',
    fontWeight: '900',
    fontSize: 15,
  },
  activeRideContainer: {
    paddingTop: 4,
  },
  compactHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  serviceBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  serviceTypeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    gap: 6,
  },
  serviceTypeBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  priceBadgeContainer: {
    backgroundColor: 'rgba(234, 179, 8, 0.15)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EAB308',
  },
  priceBadgeText: {
    color: '#EAB308',
    fontSize: 14,
    fontWeight: '900',
  },
  etaHeader: {
    marginBottom: 12,
  },
  rideStateTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  distanceBadge: {
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#3B82F6',
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  distanceBadgeText: {
    color: '#60A5FA',
    fontSize: 13,
    fontWeight: '700',
  },
  waitTimerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  waitTimerText: {
    color: '#EAB308',
    fontSize: 12,
    fontWeight: '700',
  },
  passengerProfileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.25)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.32,
    shadowRadius: 10,
    elevation: 6,
    marginBottom: 12,
  },
  passengerPhotoContainer: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0F172A',
    borderWidth: 1.5,
    borderColor: 'rgba(234, 179, 8, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginRight: 12,
  },
  passengerPhoto: {
    width: '100%',
    height: '100%',
  },
  passengerDetails: {
    flex: 1,
  },
  passengerName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  ratingText: {
    color: '#EAB308',
    fontSize: 12,
    fontWeight: '700',
  },
  callIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EAB308',
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeAddressesContainer: {
    backgroundColor: '#0F172A',
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 4,
    gap: 12,
    marginBottom: 14,
  },
  addressItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  addressTextWrapper: {
    flex: 1,
  },
  addressLabel: {
    fontSize: 11,
    color: '#10B981',
    fontWeight: '700',
  },
  addressValue: {
    fontSize: 13,
    color: '#CBD5E1',
    fontWeight: '600',
  },
  referenceBadgeYellow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(234, 179, 8, 0.15)',
    borderWidth: 1,
    borderColor: '#EAB308',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 4,
  },
  referenceBadgeYellowText: {
    color: '#EAB308',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  intermediateStopBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
    padding: 8,
    borderRadius: 8,
    marginVertical: 3,
    gap: 8,
  },
  intermediateStopLabel: {
    fontSize: 11,
    color: '#3B82F6',
    fontWeight: '700',
  },
  referenceBadgeBlue: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderWidth: 1,
    borderColor: '#3B82F6',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 4,
  },
  referenceBadgeBlueText: {
    color: '#3B82F6',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  referenceBadgeRed: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: '#EF4444',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 4,
  },
  referenceBadgeRedText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  deliveryDetailsCard: {
    backgroundColor: '#0F172A',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#3B82F6',
    marginBottom: 12,
  },
  deliveryDetailsTitle: {
    color: '#3B82F6',
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 4,
  },
  deliveryDetailsText: {
    color: '#F8FAFC',
    fontSize: 12,
  },
  deliveryNotes: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  actionButtonSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#162238',
    paddingVertical: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 4,
  },
  actionButtonSecondaryText: {
    color: '#EAB308',
    fontSize: 13,
    fontWeight: '700',
  },
  noShowBtnDanger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#DC2626',
    paddingVertical: 10,
    borderRadius: 12,
    gap: 4,
  },
  noShowBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  cancelButtonDanger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EF4444',
    gap: 6,
  },
  cancelButtonText: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '700',
  },
  actionBtnPrimary: {
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  receiptOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  receiptContainer: {
    backgroundColor: '#0F172A',
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 16,
  },
  receiptHeaderIcon: {
    marginBottom: 12,
  },
  receiptTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 4,
  },
  receiptSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 16,
  },
  paidOnlineBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 102, 0, 0.1)',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FF6600',
    marginBottom: 16,
  },
  paidOnlineTitle: {
    color: '#FF6600',
    fontSize: 12,
    fontWeight: '900',
  },
  paidOnlineSub: {
    color: '#CBD5E1',
    fontSize: 11,
    marginTop: 2,
  },
  collectCashBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#10B981',
    marginBottom: 16,
  },
  collectCashTitle: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '900',
  },
  collectCashSub: {
    color: '#CBD5E1',
    fontSize: 11,
    marginTop: 2,
  },
  receiptValueContainer: {
    alignItems: 'center',
    backgroundColor: '#0F172A',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 16,
    width: '100%',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#334155',
  },
  receiptValueLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  receiptValueText: {
    color: '#10B981',
    fontSize: 26,
    fontWeight: '900',
    marginVertical: 4,
  },
  receiptTrxId: {
    color: '#64748B',
    fontSize: 10,
  },
  receiptActionButtons: {
    width: '100%',
    gap: 10,
  },
  ratePassengerBtn: {
    flexDirection: 'row',
    backgroundColor: '#EAB308',
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratePassengerBtnText: {
    color: '#0F172A',
    fontSize: 14,
    fontWeight: '800',
  },
  closeReceiptBtn: {
    backgroundColor: '#334155',
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeReceiptBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  filterModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  filterModalCard: {
    backgroundColor: '#0F172A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  filterModalTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 4,
  },
  filterModalSub: {
    color: '#94A3B8',
    fontSize: 12,
    marginBottom: 16,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  filterLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  filterLabelText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  closeFilterBtn: {
    backgroundColor: '#EAB308',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 20,
  },
  closeFilterText: {
    color: '#0F172A',
    fontWeight: '900',
    fontSize: 14,
  },
  newRequestOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.88)',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  newRequestCard: {
    backgroundColor: '#0F172A',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1.5,
    borderColor: 'rgba(234, 179, 8, 0.7)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.55,
    shadowRadius: 24,
    elevation: 24,
  },
  queuedBadge: {
    backgroundColor: '#3B82F6',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  newRequestHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  newRequestTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  newRequestPriceBadge: {
    backgroundColor: 'rgba(234, 179, 8, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAB308',
  },
  newRequestPriceText: {
    color: '#EAB308',
    fontWeight: '900',
    fontSize: 14,
  },
  progressBarContainer: {
    height: 6,
    backgroundColor: '#334155',
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#EAB308',
  },
  timerText: {
    color: '#94A3B8',
    fontSize: 11,
    textAlign: 'right',
    marginBottom: 12,
  },
  modalPassengerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    padding: 10,
    borderRadius: 14,
    marginBottom: 12,
  },
  passengerPhotoContainerSm: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalPassengerName: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  modalPassengerRating: {
    color: '#EAB308',
    fontSize: 11,
    marginLeft: 4,
    fontWeight: '600',
  },
  routeTimelineContainer: {
    gap: 8,
    marginBottom: 16,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  timelineTextContainer: {
    flex: 1,
  },
  timelineLabel: {
    fontSize: 10,
    color: '#10B981',
    fontWeight: '800',
  },
  timelineAddress: {
    fontSize: 12,
    color: '#CBD5E1',
    fontWeight: '600',
  },
  newRequestActions: {
    flexDirection: 'row',
    gap: 12,
  },
  rejectBtn: {
    flex: 1,
    backgroundColor: '#334155',
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
  },
  rejectText: {
    color: '#94A3B8',
    fontWeight: '800',
    fontSize: 13,
  },
  acceptBtn: {
    flex: 2,
    backgroundColor: '#059669',
    paddingVertical: 15,
    borderRadius: 16,
    alignItems: 'center',
    borderBottomWidth: 3,
    borderBottomColor: '#047857',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
  acceptText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 15,
  },
});

export default Home;




