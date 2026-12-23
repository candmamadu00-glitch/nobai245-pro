import { isLaunchPromoActive } from '../utils/promoLaunch';
import { NotificationBellButton } from '../components/NotificationBellButton';
import { getVehicle3DIconAsset as resolveVehicleIcon, getVehicleTopDownIconAsset, getVehicleColorHex, resolveVehicleColorKey, VEHICLE_COLOR_OPTIONS } from '../utils/vehicleAssets';
import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Alert,
  Platform, StatusBar, BackHandler, Linking, Vibration,
  Share, AppState, KeyboardAvoidingView, Modal, TextInput,
  ActivityIndicator, Image, Animated, PanResponder, Dimensions,
  ScrollView, TouchableWithoutFeedback, Keyboard, Easing, Pressable
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Mapbox from '@rnmapbox/maps';
import * as Location from 'expo-location';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Notifications from 'expo-notifications';

import { useAuth } from '../contexts/AuthContext';
import {
  socket,
  connectPassengerSocket,
  requestRide as emitRequestRide,
  cancelRideByPassenger,
  rateDriver
} from '../services/passengerSocket';
import { CancelModal } from '../components/CancelModal';
import { RatingModal } from '../components/RatingModal';
import { RideCheckAlertModal } from '../components/RideCheckAlertModal';
import { useRideCheckGuard } from '../hooks/useRideCheckGuard';
import { ChatModal } from '../components/ChatModal';
import { InAppCallModal, CallDirection } from '../components/InAppCallModal';
import { SOSModal } from '../components/SOSModal';
import { api } from '../services/api';
import {
  SharedRideSelector,
  SharedRideActiveCard,
  SharedRidePolicy,
  PassengerSharedSummary,
  computeClientSharedPreview,
  normalizeCategoryForShared,
} from '../components/SharedRideSection';
import { Illustration3D } from '../components/Illustration3D';
import { registerAndSendPushToken } from '../services/notifications';
import { updateOngoingRideNotification, dismissOngoingRideNotification } from '../services/ongoingNotification';
import { speakRideStatusUpdate, speakText, triggerHapticFeedback, getVoiceRecordingLock } from '../utils/accessibility';
import { updatePassengerLiveRidePill, clearPassengerLiveRidePill, ensureOverlayPermissionOnce } from '../services/rideLiveActivity';

// Token Mapbox
function computeSegmentBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLon = toRad(lng2 - lng1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function alignPassengerVehicleToRoute(
  lng: number,
  lat: number,
  heading: number,
  routeCoords?: number[][] | null
): {
  lng: number;
  lat: number;
  bearing: number;
  isOnRoute: boolean;
  trimmedCoords: number[][] | null;
} {
  if (!Array.isArray(routeCoords) || routeCoords.length < 2 || !Number.isFinite(lng) || !Number.isFinite(lat)) {
    return { lng, lat, bearing: heading, isOnRoute: false, trimmedCoords: routeCoords || null };
  }

  const cosLat = Math.cos((lat * Math.PI) / 180);
  let bestScore = Infinity;
  let bestDistSq = Infinity;
  let bestIdx = 0;
  let bestProjLng = lng;
  let bestProjLat = lat;
  let bestBearing = heading;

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

    let score = distSq;
    if (typeof heading === 'number' && Number.isFinite(heading)) {
      const segBearing = computeSegmentBearing(y1, x1, y2, x2);
      const angleDiff = Math.abs(((segBearing - heading + 540) % 360) - 180);
      if (angleDiff > 110) {
        const penaltyDeg = 35 / 111320;
        score += penaltyDeg * penaltyDeg;
      }
    }

    if (score < bestScore) {
      bestScore = score;
      bestDistSq = distSq;
      bestIdx = i;
      bestProjLng = projLng;
      bestProjLat = projLat;
      bestBearing = computeSegmentBearing(y1, x1, y2, x2);
    }
  }

  const distMeters = Math.sqrt(bestDistSq) * 111320;
  if (distMeters > 45) {
    return { lng, lat, bearing: heading, isOnRoute: false, trimmedCoords: routeCoords };
  }

  const remaining = routeCoords.slice(bestIdx + 1);
  const trimmed =
    remaining.length === 0
      ? [[bestProjLng, bestProjLat], routeCoords[routeCoords.length - 1]]
      : [[bestProjLng, bestProjLat], ...remaining];

  return {
    lng: bestProjLng,
    lat: bestProjLat,
    bearing: bestBearing,
    isOnRoute: true,
    trimmedCoords: trimmed,
  };
}

const MAPBOX_ACCESS_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN || process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || process.env.EXPO_PUBLIC_MAPBOX_KEY || 'pk.eyJ1IjoibWFtYWR1Y2FuZGUiLCJhIjoiY211ZGpkMnVtMDMzdDJ4c2U0NHd3dHBtZiJ9.mT0BfmoFsPTgWFzNnblCZg';
if (MAPBOX_ACCESS_TOKEN) {
  Mapbox.setAccessToken(MAPBOX_ACCESS_TOKEN);
}

const STORAGE_RIDE_KEY = '@bai245:active_ride_state';
const STORAGE_FAVORITES_KEY = '@bai245:favorite_places';
const STORAGE_RECENT_SEARCHES_KEY = '@bai245:recent_searches';
const STORAGE_GLOW_BORDER_KEY = '@bai245:border_glow_enabled';
const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com').replace(/\/api\/?$/, '');

const BISSAU_CENTER = { latitude: 11.8636, longitude: -15.5977 };

export type RideStatus = 'idle' | 'awaiting_payment' | 'searching' | 'queued' | 'accepted' | 'arrived' | 'in_progress' | 'completed';
export type BookingStep = 'ADDRESS' | 'SERVICE_AND_PRICE' | 'PAYMENT' | 'SEARCHING';
export type VehicleType = 'moto' | 'taxi' | 'moto-carro' | 'particular';
export type ServiceType = 'viagem' | 'entrega' | 'aluguel';
export type PaymentMethod = 'CASH' | 'ORANGE_MONEY' | 'MTN_MOMO';
export type RegionType = 'BISSAU' | 'PRABIS' | 'QUINHAMEL' | 'SURU' | 'BAFATA' | 'GABU';

export interface RideStop {
  address: string;
  latitude: number;
  longitude: number;
  status?: string;
}

interface FavoritePlace {
  address: string;
  neighborhood?: string;
  referencePoint?: string;
  latitude: number;
  longitude: number;
}

interface ChatMessage {
  id: string;
  sender: 'passenger' | 'driver';
  text?: string;
  audioUrl?: string | null;
  audioDuration?: number;
  senderPhoto?: string;
}

interface DriverInfo {
  id: string;
  name: string;
  photoUrl?: string;
  profilePicture?: string;
  carModel?: string;
  carColor?: string;
  vehicleType?: string;
  licensePlate?: string;
  rating?: number;
  phone?: string;
  startOtp?: string;
}

interface MapboxGeocodingFeature {
  id: string;
  description: string;
  latitude: number;
  longitude: number;
  isLocalBairro?: boolean;
}

// Catálogo ampliado de Bairros e Pontos de Referência de Guiné-Bissau
const GUINEA_BISSAU_BAIRROS: MapboxGeocodingFeature[] = [
  { id: 'b_bandim_1', description: 'Bandim 1, Bissau', latitude: 11.8580, longitude: -15.5800, isLocalBairro: true },
  { id: 'b_bandim_2', description: 'Bandim 2, Bissau', latitude: 11.8595, longitude: -15.5785, isLocalBairro: true },
  { id: 'b_militar', description: 'Bairro Militar, Bissau', latitude: 11.8750, longitude: -15.6100, isLocalBairro: true },
  { id: 'b_cupelum_cima', description: 'Cupelum de Cima, Bissau', latitude: 11.8680, longitude: -15.6020, isLocalBairro: true },
  { id: 'b_cupelum_baixo', description: 'Cupelum de Baixo, Bissau', latitude: 11.8660, longitude: -15.6050, isLocalBairro: true },
  { id: 'b_pessaque', description: 'Pessaque, Bissau', latitude: 11.8620, longitude: -15.5900, isLocalBairro: true },
  { id: 'b_mindara', description: 'Mindará, Bissau', latitude: 11.8650, longitude: -15.5850, isLocalBairro: true },
  { id: 'b_sintra', description: 'Sintra, Bissau', latitude: 11.8590, longitude: -15.5920, isLocalBairro: true },
  { id: 'b_enterramentos', description: 'Enterramentos, Bissau', latitude: 11.8710, longitude: -15.5980, isLocalBairro: true },
  { id: 'b_cuntum_1', description: 'Cuntum 1, Bissau', latitude: 11.8690, longitude: -15.5780, isLocalBairro: true },
  { id: 'b_cuntum_2', description: 'Cuntum 2, Bissau', latitude: 11.8710, longitude: -15.5740, isLocalBairro: true },
  { id: 'b_santaluzia', description: 'Santa Luzia, Bissau', latitude: 11.8720, longitude: -15.5890, isLocalBairro: true },
  { id: 'b_quelele', description: 'Quelelé, Bissau', latitude: 11.8810, longitude: -15.6010, isLocalBairro: true },
  { id: 'b_plaquinte', description: 'Plaquinté, Bissau', latitude: 11.8760, longitude: -15.5880, isLocalBairro: true },
  { id: 'b_antula_bono', description: 'Antula Bono, Bissau', latitude: 11.8880, longitude: -15.5820, isLocalBairro: true },
  { id: 'b_antula_aberte', description: 'Antula Aberte, Bissau', latitude: 11.8910, longitude: -15.5790, isLocalBairro: true },
  { id: 'b_luanda', description: 'Bairro Luanda, Bissau', latitude: 11.8730, longitude: -15.6060, isLocalBairro: true },
  { id: 'b_bor', description: 'Bor, Bissau', latitude: 11.8950, longitude: -15.5910, isLocalBairro: true },
  { id: 'b_bra', description: 'Brá, Bissau', latitude: 11.8800, longitude: -15.5700, isLocalBairro: true },
  { id: 'b_chao_pepel', description: 'Chão de Pepel, Bissau', latitude: 11.8640, longitude: -15.6080, isLocalBairro: true },
  { id: 'b_praca_herois', description: 'Praça dos Heróis Nacionais (Império), Bissau', latitude: 11.8600, longitude: -15.5830, isLocalBairro: true },
  { id: 'b_ajuda', description: 'Bairro de Ajuda, Bissau', latitude: 11.8670, longitude: -15.6130, isLocalBairro: true },
  { id: 'b_belem', description: 'Bairro de Belém, Bissau', latitude: 11.8610, longitude: -15.6010, isLocalBairro: true },
  { id: 'b_penha', description: 'Penha, Bissau', latitude: 11.8780, longitude: -15.6170, isLocalBairro: true },
  { id: 'b_alto_bandim', description: 'Alto Bandim, Bissau', latitude: 11.8540, longitude: -15.5760, isLocalBairro: true },
  { id: 'b_gamboa', description: 'Gamboa, Bissau', latitude: 11.8520, longitude: -15.5870, isLocalBairro: true },
  { id: 'b_hafia', description: 'Hafia, Bissau', latitude: 11.8665, longitude: -15.5960, isLocalBairro: true },
  { id: 'b_cassaca', description: 'Cassaca, Bissau', latitude: 11.8630, longitude: -15.5880, isLocalBairro: true },
  { id: 'b_rossio', description: 'Rossio / Centro da Cidade, Bissau', latitude: 11.8585, longitude: -15.5840, isLocalBairro: true },
  { id: 'p_aeroporto', description: 'Aeroporto Internacional Osvaldo Vieira, Bissau', latitude: 11.8900, longitude: -15.6530, isLocalBairro: true },
  { id: 'p_hospital_simao', description: 'Hospital Nacional Simão Mendes, Bissau', latitude: 11.8615, longitude: -15.5865, isLocalBairro: true },
  { id: 'p_porto_bissau', description: 'Porto de Bissau (Pidjiguiti), Bissau', latitude: 11.8530, longitude: -15.5820, isLocalBairro: true },
  { id: 'p_mercado_caracol', description: 'Mercado de Caracol, Bissau', latitude: 11.8715, longitude: -15.6040, isLocalBairro: true },
  { id: 'p_mercado_bandim', description: 'Mercado de Bandim, Bissau', latitude: 11.8575, longitude: -15.5790, isLocalBairro: true },
  { id: 'r_safim', description: 'Safim', latitude: 11.9540, longitude: -15.6510, isLocalBairro: true },
  { id: 'r_prabis', description: 'Prabis', latitude: 11.8020, longitude: -15.7390, isLocalBairro: true },
  { id: 'r_quinhamel', description: 'Quinhamel', latitude: 11.8840, longitude: -15.8450, isLocalBairro: true },
  { id: 'r_cumura', description: 'Cumura', latitude: 11.8210, longitude: -15.6620, isLocalBairro: true },
];

const LANGUAGES = [
  { code: 'pt', label: 'Português 🇵🇹' },
  { code: 'cri', label: 'Crioulo (Guiné-Bissau) 🇬🇼' },
  { code: 'fr', label: 'Français 🇫🇷' },
  { code: 'en', label: 'English 🇺🇸' },
  { code: 'es', label: 'Español 🇪🇸' },
  { code: 'ru', label: 'Русский 🇷🇺' },
];

const RENTAL_PRICES: Record<RegionType, { label: string; description: string; price: number }> = {
  BISSAU: { label: 'Setor Autónomo de Bissau', description: 'Uso urbano em toda a capital', price: 25000 },
  PRABIS: { label: 'Prabis', description: 'Rota Bissau - Prabis', price: 35000 },
  QUINHAMEL: { label: 'Quinhamel', description: 'Rota Bissau - Quinhamel', price: 40000 },
  SURU: { label: 'Suru', description: 'Rota Bissau - Suru', price: 45000 },
  BAFATA: { label: 'Bafatá', description: 'Viagem interurbana Bissau - Bafatá', price: 75000 },
  GABU: { label: 'Gabú', description: 'Viagem interurbana Bissau - Gabú', price: 90000 },
};

const formatPhotoUrl = (path?: string) => {
  if (!path || typeof path !== 'string') return undefined;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const cleanBase = API_URL.replace(/\/$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const fullUrl = `${cleanBase}${cleanPath}`;
  return fullUrl;
};

const isNightTimeForPin = () => {
  const hour = new Date().getHours();
  return hour >= 18 || hour < 6;
};

function formatXof(value?: number | string | null): string {
  const num = Math.round(Number(value || 0));
  if (isNaN(num)) return '0';
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function calculateVehiclePrice(type: VehicleType, distanceKm: number | null): number | null {
  if (distanceKm === null || distanceKm <= 0 || isNaN(distanceKm) || !isFinite(distanceKm)) return null;

  const VEHICLE_RATES: Record<VehicleType, { base: number; perKm: number }> = {
    moto: { base: 300, perKm: 150 },
    'moto-carro': { base: 400, perKm: 180 },
    taxi: { base: 500, perKm: 220 },
    particular: { base: 600, perKm: 250 },
  };

  const rate = VEHICLE_RATES[type] || VEHICLE_RATES.particular;
  const calculatedPrice = rate.base + (distanceKm * rate.perKm);
  return Math.round(calculatedPrice / 50) * 50;
}

export const getVehicle3DIconAsset = (type?: string, colorName?: string) => {
  return resolveVehicleIcon(type, colorName);
};


const getHaversineDistance = (p1: any, p2: any) => {
  if (!p1?.latitude || !p1?.longitude || !p2?.latitude || !p2?.longitude) return 0;
  const R = 6371;
  const dLat = (p2.latitude - p1.latitude) * (Math.PI / 180);
  const dLon = (p2.longitude - p1.longitude) * (Math.PI / 180);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1.latitude * (Math.PI / 180)) * Math.cos(p2.latitude * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const safeA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(safeA), Math.sqrt(1 - safeA));
  const dist = R * c * 1.3;
  return isNaN(dist) ? 0 : dist;
};

const calculateGeoBearing = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x);
  return ((theta * 180) / Math.PI + 360) % 360;
};

const findNearestLocalBairro = (lat: number, lng: number) => {
  let minDistance = Infinity;
  let nearest: MapboxGeocodingFeature | null = null;
  for (const bairro of GUINEA_BISSAU_BAIRROS) {
    const dist = getHaversineDistance({ latitude: lat, longitude: lng }, { latitude: bairro.latitude, longitude: bairro.longitude });
    if (dist < minDistance) {
      minDistance = dist;
      nearest = bairro;
    }
  }
  if (nearest && minDistance <= 2.5) {
    return nearest.description;
  }
  return null;
};

// 🌟 COMPONENTE SKELETON LOADER PARA ANIMAÇÕES DE CARREGAMENTO SUAVES
const SkeletonLoader: React.FC<{ width?: any; height?: number; borderRadius?: number; style?: any }> = ({
  width = '100%',
  height = 20,
  borderRadius = 8,
  style,
}) => {
  const pulseAnim = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0.3, duration: 800, useNativeDriver: true }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [pulseAnim]);

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: '#334155',
          opacity: pulseAnim,
        },
        style,
      ]}
    />
  );
};

// ⚡ COMPONENTE DE BOTÃO COM EFEITO DE RAIO LUMINOSO CONTINUO E DESATIVÁVEL
interface GlowingButtonProps {
  onPress: () => void;
  style?: any;
  textStyle?: any;
  title: string;
  icon?: string;
  isGlowEnabled?: boolean;
  gradientColors?: string[];
  disabled?: boolean;
  activeOpacity?: number;
}

const GlowingButton: React.FC<GlowingButtonProps> = ({
  onPress,
  style,
  textStyle,
  title,
  icon,
  isGlowEnabled = true,
  gradientColors = ['#FACC15', '#EAB308', '#CA8A04'],
  disabled = false,
  activeOpacity = 0.85,
}) => {
  const glowAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isGlowEnabled) {
      const animation = Animated.loop(
        Animated.timing(glowAnim, {
          toValue: 1,
          duration: 2400,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      );
      animation.start();
      return () => animation.stop();
    } else {
      glowAnim.setValue(0);
    }
  }, [isGlowEnabled, glowAnim]);

  const borderOpacity = glowAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.3, 1, 0.3],
  });

  const borderScale = glowAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [1, 1.02, 1],
  });

  const handlePress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onPress();
  };

  return (
    <View style={[{ position: 'relative', borderRadius: 14 }, style]}>
      {isGlowEnabled && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: 16,
              borderWidth: 2,
              borderColor: '#FFFFFF',
              opacity: borderOpacity,
              transform: [{ scale: borderScale }],
              shadowColor: '#FFFFFF',
              shadowOffset: { width: 0, height: 0 },
              shadowOpacity: 0.9,
              shadowRadius: 8,
              elevation: 8,
            },
          ]}
        />
      )}
      <TouchableOpacity
        activeOpacity={activeOpacity}
        onPress={handlePress}
        disabled={disabled}
        style={{ width: '100%', height: '100%', borderRadius: 14, overflow: 'hidden' }}
      >
        <LinearGradient
          colors={gradientColors as [string, string, ...string[]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 16,
          }}
        >
          {icon ? <Ionicons name={icon as any} size={20} color="#0F172A" style={{ marginRight: 8 }} /> : null}
          <Text style={[styles.requestButtonText, { flexShrink: 1 }, textStyle]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{title}</Text>
        </LinearGradient>
      </TouchableOpacity>
    </View>
  );
};

export function Home() {
  const { user, signOut } = useAuth();
  const navigation = useNavigation<any>();
  const { t, i18n } = useTranslation();
  const isMountedRef = useRef(true);
  const notifiedLocalRideEventsRef = useRef<Set<string>>(new Set());
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<Mapbox.Camera>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRideIdRef = useRef<string | null>(null);
  const translateY = useRef(new Animated.Value(0)).current;
  const sheetHeightRef = useRef<number>(460);
  const sheetOffsetRef = useRef<number>(0);
  const [isSheetCollapsed, setIsSheetCollapsed] = useState(false);
  const isSheetCollapsedRef = useRef(false);
  const isInaccessibleAlertShowingRef = useRef(false);
  const isManualPickupRef = useRef(false);
  const isChatVisibleRef = useRef(false);
  const route = useRoute<any>();
  const radarAnim = useRef(new Animated.Value(0)).current;
  const appStateRef = useRef(AppState.currentState);
  const roadDistanceRef = useRef<number | null>(null);
  const roadDurationRef = useRef<number | null>(null);
  const [bookingStep, setBookingStep] = useState<BookingStep>('ADDRESS');
  const [rideStatus, setRideStatus] = useState<RideStatus>('idle');
  const [activeRideId, setActiveRideId] = useState<string | null>(null);
  const rideStatusRef = useRef<string>('idle');
  const [startOtp, setStartOtp] = useState<string>('');
  const [finishOtp, setFinishOtp] = useState<string>('');
  const [requireStartPin, setRequireStartPin] = useState<boolean>(true);
  const [requireFinishPin, setRequireFinishPin] = useState<boolean>(true);

  useEffect(() => {
    AsyncStorage.getItem('@nobai245:pin_security_prefs')
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed.requireStartPin === 'boolean') setRequireStartPin(parsed.requireStartPin);
        if (typeof parsed.requireFinishPin === 'boolean') setRequireFinishPin(parsed.requireFinishPin);
      })
      .catch(() => {});
  }, []);

  const togglePinPreference = (pinType: 'start' | 'finish') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (pinType === 'start') {
      const next = !requireStartPin;
      setRequireStartPin(next);
      AsyncStorage.setItem('@nobai245:pin_security_prefs', JSON.stringify({ requireStartPin: next, requireFinishPin })).catch(() => {});
    } else {
      const next = !requireFinishPin;
      setRequireFinishPin(next);
      AsyncStorage.setItem('@nobai245:pin_security_prefs', JSON.stringify({ requireStartPin, requireFinishPin: next })).catch(() => {});
    }
  };
  const [acceptedAt, setAcceptedAt] = useState<Date | null>(null);
  const [isMapMoving, setIsMapMoving] = useState(false);
  const [passengerLocation, setPassengerLocation] = useState<Location.LocationObject | null>(null);
  const [driverLocation, setDriverLocation] = useState<{ latitude: number; longitude: number; heading?: number } | null>(null);
  const [driverInfo, setDriverInfo] = useState<DriverInfo | null>(null);

  const [pickupCoords, setPickupCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [pickupAddress, setPickupAddress] = useState('');

  const [dropoffCoords, setDropoffCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [dropoffAddress, setDropoffAddress] = useState('');

  const [extraStopCoords, setExtraStopCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [extraStopAddress, setExtraStopAddress] = useState('');
  const [showExtraStop, setShowExtraStop] = useState(false);
  const [showReferenceFields, setShowReferenceFields] = useState(false);

  const [isForAnotherPerson, setIsForAnotherPerson] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [isGuestModalVisible, setIsGuestModalVisible] = useState(false);

  const [pickupReferencePoint, setPickupReferencePoint] = useState('');
  const [dropoffReferencePoint, setDropoffReferencePoint] = useState('');
  const [driverEta, setDriverEta] = useState<number | null>(null);
  const [mapCameraHeading, setMapCameraHeading] = useState<number>(0);
  const [extraStopReferencePoint, setExtraStopReferencePoint] = useState('');

  const [vehicleType, setVehicleType] = useState<VehicleType>('particular');
  const [serviceType, setServiceType] = useState<ServiceType>('viagem');
  const [selectedRegion] = useState<RegionType>('BISSAU');

  // 🟢 MÉTODOS DE PAGAMENTO SUPORTADOS (DINHEIRO, ORANGE MONEY, TELECEL/MTN)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [payerPhone, setPayerPhone] = useState<string>('');
  const [pendingPaymentInfo, setPendingPaymentInfo] = useState<any>(null);

  const [estimatedPrice, setEstimatedPrice] = useState<number | null>(null);
  const [backendEstimatesMap, setBackendEstimatesMap] = useState<Record<string, { priceXOF: number; appliedRuleLabel?: string | null; isOfficialDgvtt?: boolean }>>({});
  const [sharedPolicy, setSharedPolicy] = useState<SharedRidePolicy | null>(null);
  const [isSharedRide, setIsSharedRide] = useState<boolean>(false);
  const [seatsRequested, setSeatsRequested] = useState<number>(1);
  const [sharedSummary, setSharedSummary] = useState<PassengerSharedSummary | null>(null);

  const refreshSharedPolicy = useCallback(async () => {
    try {
      const res = await api.get('/rides/shared/policy');
      if (isMountedRef.current && res?.data?.policy) {
        setSharedPolicy(res.data.policy);
      }
    } catch {
      // Silencioso: mantem ultimo valor valido ou oculta seletor se offline/nao autenticado
    }
  }, []);

  useEffect(() => {
    refreshSharedPolicy();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') refreshSharedPolicy();
    });
    return () => sub.remove();
  }, [refreshSharedPolicy]);

  useEffect(() => {
    if (bookingStep === 'SERVICE_AND_PRICE') {
      refreshSharedPolicy();
    }
  }, [bookingStep, refreshSharedPolicy]);

  useEffect(() => {
    if (serviceType !== 'viagem' || normalizeCategoryForShared(vehicleType) === 'MOTO') {
      setIsSharedRide(false);
      setSeatsRequested(1);
    }
  }, [vehicleType, serviceType]);
  const [radarRadiusKm, setRadarRadiusKm] = useState<number>(3.0);
  const [tariffRuleBadge, setTariffRuleBadge] = useState<string | null>(null);
  const [couponCodeInput, setCouponCodeInput] = useState<string>('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountXof: number } | null>(null);
  const [isValidatingCoupon, setIsValidatingCoupon] = useState<boolean>(false);
  const [corporateInfo, setCorporateInfo] = useState<{ id: string; name: string; availableCreditXof: number } | null>(null);
  const [useCorporateAccount, setUseCorporateAccount] = useState<boolean>(false);
  const [estimatedDistance, setEstimatedDistance] = useState<number | null>(null);
  const [isCalculatingPrice, setIsCalculatingPrice] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    api.get('/passengers/corporate-status')
      .then((res) => {
        if (mounted && res.data?.hasCorporate && res.data?.corporate) {
          setCorporateInfo(res.data.corporate);
        }
      })
      .catch(() => {});
    return () => { mounted = false; };
  }, []);

  const handleApplyCoupon = useCallback(async () => {
    const clean = couponCodeInput.trim().toUpperCase();
    if (!clean) {
      showTopNotice('Cupom', 'Digite o código promocional.');
      return;
    }
    setIsValidatingCoupon(true);
    try {
      const res = await api.post('/passengers/coupons/validate', {
        code: clean,
        ridePriceXof: estimatedPrice || 0,
      });
      if (res.data?.success) {
        setAppliedCoupon({ code: clean, discountXof: Number(res.data.discountXof || 0) });
        showTopNotice('Cupom Aplicado!', `Desconto de ${res.data.discountXof} XOF aplicado na viagem.`);
      }
    } catch (err: any) {
      setAppliedCoupon(null);
      showTopNotice('Cupom Inválido', err?.response?.data?.error || 'Não foi possível validar este cupom.');
    } finally {
      setIsValidatingCoupon(false);
    }
  }, [couponCodeInput, estimatedPrice]);

  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [isSearchModalVisible, setIsSearchModalVisible] = useState(false);
  const [searchType, setSearchType] = useState<'pickup' | 'dropoff' | 'extraStop'>('dropoff');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MapboxGeocodingFeature[]>([]);
  const [isSearchingMapbox, setIsSearchingMapbox] = useState(false);
  const [isVoiceAssistEnabled, setIsVoiceAssistEnabled] = useState<boolean>(true);
  const [isBorderGlowEnabled, setIsBorderGlowEnabled] = useState<boolean>(true);

  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const handleCloseCancelModal = useCallback(() => setShowCancelModal(false), []);
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [showDriverProfileModal, setShowDriverProfileModal] = useState(false);
  const [isChatVisible, setIsChatVisible] = useState(false);
  const [isCallVisible, setIsCallVisible] = useState(false);
  const [callDirection, setCallDirection] = useState<CallDirection>('outgoing');
  const [activeCallLogId, setActiveCallLogId] = useState<string | null>(null);
  const [callRideId, setCallRideId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [homeLocation, setHomeLocation] = useState<FavoritePlace | null>(null);
  const [favoriteModalType, setFavoriteModalType] = useState<'home' | 'work' | null>(null);
  const [favSearchQuery, setFavSearchQuery] = useState('');
  const [favNeighborhood, setFavNeighborhood] = useState('');
  const [favReference, setFavReference] = useState('');
  const [favSelectedCoords, setFavSelectedCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const vehicleSheetPanY = useRef(new Animated.Value(0)).current;
  const isVehicleSheetMinimizedRef = useRef(false);
  const [isVehicleSheetMinimized, setIsVehicleSheetMinimized] = useState(false);

  const toggleVehicleSheet = useCallback((minimize?: boolean) => {
    const nextMin = typeof minimize === 'boolean' ? minimize : !isVehicleSheetMinimizedRef.current;
    isVehicleSheetMinimizedRef.current = nextMin;
    setIsVehicleSheetMinimized(nextMin);
    Animated.spring(vehicleSheetPanY, {
      toValue: nextMin ? 250 : 0,
      useNativeDriver: true,
      tension: 68,
      friction: 11,
    }).start();
  }, [vehicleSheetPanY]);

  const vehicleSheetPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => {
        const base = isVehicleSheetMinimizedRef.current ? 250 : 0;
        const clamped = Math.max(-20, Math.min(290, base + g.dy));
        vehicleSheetPanY.setValue(clamped);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy > 45 || g.vy > 0.45) {
          toggleVehicleSheet(true);
        } else if (g.dy < -45 || g.vy < -0.45) {
          toggleVehicleSheet(false);
        } else {
          toggleVehicleSheet(isVehicleSheetMinimizedRef.current);
        }
      },
    })
  ).current;
  const [workLocation, setWorkLocation] = useState<FavoritePlace | null>(null);
  const [recentSearches, setRecentSearches] = useState<MapboxGeocodingFeature[]>([]);

  const [, setIsConnected] = useState(true);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isLocationSettingsVisible, setIsLocationSettingsVisible] = useState(false);
  const [langModalVisible, setLangModalVisible] = useState(false);

  const [routeGeometry, setRouteGeometry] = useState<any>(null);
  const [nearbyDrivers, setNearbyDrivers] = useState<Array<{ id: string; lat: number; lng: number; heading?: number; vehicleType?: string; carColor?: string }>>([]);
  const [, setIsSearchingRide] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [topNotice, setTopNotice] = useState<{ title: string; message: string } | null>(null);
  const topNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showTopNotice = useCallback((title: string, message?: string, buttons?: any, _options?: any) => {
    const cleanTitle = String(title || '').trim();
    const cleanMsg = String(message || '').trim();
    if (!cleanTitle && !cleanMsg) return;
    setTopNotice({ title: cleanTitle, message: cleanMsg });
    if (topNoticeTimerRef.current) clearTimeout(topNoticeTimerRef.current);
    if (Array.isArray(buttons)) {
      const firstBtn = buttons[0];
      if (firstBtn && typeof firstBtn.onPress === 'function') {
        try { firstBtn.onPress(); } catch {}
      }
    }
    topNoticeTimerRef.current = setTimeout(() => {
      setTopNotice(null);
    }, 3800);
  }, []);

  const radarScale1 = radarAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 3.2] });
  const radarOpacity1 = radarAnim.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.6, 0.25, 0] });
  const radarScale2 = radarAnim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.8, 1.8, 3.2] });
  const radarOpacity2 = radarAnim.interpolate({ inputRange: [0, 0.4, 0.8, 1], outputRange: [0, 0.5, 0.2, 0] });

  const animatedLng = useRef(new Animated.Value(driverLocation?.longitude || BISSAU_CENTER.longitude)).current;
  const animatedLat = useRef(new Animated.Value(driverLocation?.latitude || BISSAU_CENTER.latitude)).current;

  const [interpolatedCoords, setInterpolatedCoords] = useState<[number, number]>([
    driverLocation?.longitude || BISSAU_CENTER.longitude,
    driverLocation?.latitude || BISSAU_CENTER.latitude,
  ]);
  const [smoothDriverHeading, setSmoothDriverHeading] = useState<number>(0);
  const lastDriverFixRef = useRef<{ lat: number; lng: number; time: number } | null>(null);
  const [adminLandmarks, setAdminLandmarks] = useState<MapboxGeocodingFeature[]>([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_GLOW_BORDER_KEY).then((val) => {
      if (val !== null) setIsBorderGlowEnabled(val === 'true');
    }).catch(() => {});
  }, []);
useEffect(() => {
    if (rideStatus !== 'idle') return;
    roadDistanceRef.current = null;
    roadDurationRef.current = null;
  }, [pickupCoords, dropoffCoords, extraStopCoords, rideStatus]);
  const toggleBorderGlow = async () => {
    const next = !isBorderGlowEnabled;
    setIsBorderGlowEnabled(next);
    triggerHapticFeedback('BUTTON_PRESS');
    try {
      await AsyncStorage.setItem(STORAGE_GLOW_BORDER_KEY, String(next));
    } catch (e) {}
  };

  const resetRideState = useCallback(() => {
    setActiveRideId(null);
    activeRideIdRef.current = null;
    setRideStatus('idle');
    setBookingStep('ADDRESS');
    setDriverInfo(null);
    setDriverLocation(null);
    setDriverEta(null);
    setStartOtp('');
  setFinishOtp('');
    setFinishOtp('');
    setRouteGeometry(null);
    setIsSearchingRide(false);

    setDropoffCoords(null);
    setDropoffAddress('');
    setPickupReferencePoint('');
    setDropoffReferencePoint('');
    setExtraStopCoords(null);
    setExtraStopAddress('');
    setExtraStopReferencePoint('');
    setShowExtraStop(false);
    setEstimatedPrice(null);
    setEstimatedDistance(null);
    setIsSharedRide(false);
    setSeatsRequested(1);
    setSharedSummary(null);

    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    AsyncStorage.removeItem(STORAGE_RIDE_KEY).catch(() => {});
  }, []);
  // 🧹 Reset Completo do Fluxo da Corrida (Retorna à tela inicial limpa "Para onde vamos?")
const handleFullCancelAndReset = useCallback(() => {
  // 1. Limpa locais de destino e paradas
  setDropoffCoords(null);
  setDropoffAddress('');
  setDropoffReferencePoint('');
  setPickupReferencePoint('');
  setExtraStopCoords(null);
  setExtraStopAddress('');
  setExtraStopReferencePoint('');
  setShowExtraStop(false);

  // 2. Limpa rota calculada e estimativa de valores
  setRouteGeometry(null);
  setEstimatedPrice(null);
  setEstimatedDistance(null);
  setIsSharedRide(false);
  setSeatsRequested(1);
  setSharedSummary(null);

  // 3. Reseta status de busca, corrida e etapas
  setActiveRideId(null);
  activeRideIdRef.current = null;
  setRideStatus('idle');
  setBookingStep('ADDRESS');
  setDriverInfo(null);
  setDriverLocation(null);
  setDriverEta(null);
  setStartOtp('');
  setFinishOtp('');
  setIsSearchingRide(false);

  // 4. Limpa temporizadores e armazenamento local
  if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
  AsyncStorage.removeItem(STORAGE_RIDE_KEY).catch(() => {});

  // 5. Centraliza a câmera no passageiro se a localização estiver disponível
  if (passengerLocation?.coords && cameraRef.current) {
    cameraRef.current.setCamera({
      centerCoordinate: [passengerLocation.coords.longitude, passengerLocation.coords.latitude],
      zoomLevel: 15,
      animationDuration: 800,
    });
  }
}, [passengerLocation]);
// 🟢 VEHICLE_OPTIONS movido para dentro do componente com useMemo
  const VEHICLE_OPTIONS = useMemo(() => [
    {
      id: 'moto' as VehicleType,
      title: 'Moto',
      subtitle: t('moto_subtitle', 'Rápido e econômico'),
      image: require('../../assets/images/vehicles/moto.png')
    },
    {
      id: 'particular' as VehicleType,
      title: t('standard_vehicle', 'Particular'),
      subtitle: t('particular_subtitle', 'Viagem exclusiva'),
      image: require('../../assets/images/vehicles/car_white.png')
    },
    {
      id: 'taxi' as VehicleType,
      title: 'Táxi',
      subtitle: t('taxi_subtitle', 'Conforto e tradição'),
      image: require('../../assets/images/vehicles/car_yellow.png')
    },
    {
      id: 'moto-carro' as VehicleType,
      title: 'Moto-carro',
      subtitle: t('motocarro_subtitle', 'Ideal para bagagens leves'),
      image: require('../../assets/images/vehicles/motocarro.png')
    },

  ], [t]);
  const persistRideState = async (
    rideId: string | null,
    status: RideStatus,
    extraData?: {
      driverInfo?: DriverInfo | null;
      pickupCoords?: { latitude: number; longitude: number } | null;
      pickupAddress?: string;
      dropoffCoords?: { latitude: number; longitude: number } | null;
      dropoffAddress?: string;
      extraStopCoords?: { latitude: number; longitude: number } | null;
      extraStopAddress?: string;
      pickupReferencePoint?: string;
      extraStopReferencePoint?: string;
      dropoffReferencePoint?: string;
      startOtp?: string;
      finishOtp?: string;
      estimatedPrice?: number | null;
      estimatedDistance?: number | null;
    }
  ) => {
    try {
      if (rideId && status !== 'idle' && status !== 'completed') {
        const payload = {
          rideId,
          status,
          driverInfo: extraData?.driverInfo ?? driverInfo,
          pickupCoords: extraData?.pickupCoords ?? pickupCoords,
          pickupAddress: extraData?.pickupAddress ?? pickupAddress,
          dropoffCoords: extraData?.dropoffCoords ?? dropoffCoords,
          dropoffAddress: extraData?.dropoffAddress ?? dropoffAddress,
          extraStopCoords: extraData?.extraStopCoords ?? extraStopCoords,
          extraStopAddress: extraData?.extraStopAddress ?? extraStopAddress,
          pickupReferencePoint: extraData?.pickupReferencePoint ?? pickupReferencePoint,
          extraStopReferencePoint: extraData?.extraStopReferencePoint ?? extraStopReferencePoint,
          dropoffReferencePoint: extraData?.dropoffReferencePoint ?? dropoffReferencePoint,
          startOtp: extraData?.startOtp ?? startOtp,
          finishOtp: extraData?.finishOtp ?? finishOtp,
          estimatedPrice: extraData?.estimatedPrice ?? estimatedPrice,
          estimatedDistance: extraData?.estimatedDistance ?? estimatedDistance,

        };
        await AsyncStorage.setItem(STORAGE_RIDE_KEY, JSON.stringify(payload));
      } else {
        await AsyncStorage.removeItem(STORAGE_RIDE_KEY);
      }
    } catch (e) {
      console.error('Erro ao salvar estado local do passageiro:', e);
    }
  };

  const calculateEstimate = useCallback(
    async (
      origin: { latitude: number; longitude: number },
      destination: { latitude: number; longitude: number },
      extra?: { latitude: number; longitude: number } | null
    ) => {
      if (rideStatus !== 'idle') return;
      if (rideStatus !== 'idle') return;
      setIsCalculatingPrice(true);
      if (serviceType === 'aluguel') {
        const price = RENTAL_PRICES[selectedRegion]?.price || 25000;
        setEstimatedPrice(price);
        setIsCalculatingPrice(false);
        return;
      }

      const fallbackHaversine = extra
        ? getHaversineDistance(origin, extra) + getHaversineDistance(extra, destination)
        : getHaversineDistance(origin, destination);

      const distanceKm = roadDistanceRef.current !== null ? roadDistanceRef.current : fallbackHaversine;
      const price = calculateVehiclePrice(vehicleType, distanceKm);
      setEstimatedDistance(Number(distanceKm.toFixed(2)));
      setEstimatedPrice(price);
      setIsCalculatingPrice(false);
    },
    [serviceType, selectedRegion, vehicleType, rideStatus]
  );

  const changeLanguage = (code: string) => {
    i18n.changeLanguage(code);
    setLangModalVisible(false);
  };

  const isVoiceAssistEnabledRef = useRef<boolean>(isVoiceAssistEnabled);
  useEffect(() => {
    isVoiceAssistEnabledRef.current = isVoiceAssistEnabled;
  }, [isVoiceAssistEnabled]);

  useEffect(() => {
    AsyncStorage.getItem('@bai245:passenger_voice_assist')
      .then((val) => {
        if (val !== null) {
          const enabled = val === 'true';
          setIsVoiceAssistEnabled(enabled);
          isVoiceAssistEnabledRef.current = enabled;
        }
      })
      .catch(() => {});
  }, []);

  const toggleVoiceAssist = () => {
    const next = !isVoiceAssistEnabled;
    setIsVoiceAssistEnabled(next);
    isVoiceAssistEnabledRef.current = next;
    AsyncStorage.setItem('@bai245:passenger_voice_assist', String(next)).catch(() => {});
    triggerHapticFeedback('BUTTON_PRESS');
    speakText(next ? 'Assistente de voz ativado' : 'Assistente de voz desativado');
  };

  const pickupInputRef = useRef<TextInput | null>(null);
  const dropoffInputRef = useRef<TextInput | null>(null);

  const getMaxSheetCollapse = useCallback(() => {
    const isActiveRide = ['accepted', 'arrived', 'in_progress'].includes(rideStatusRef.current);
    const peekHeight = (isActiveRide ? 124 : 150) + (insets?.bottom || 0);
    const measured = sheetHeightRef.current || 450;
    return Math.max(200, measured - peekHeight);
  }, [insets?.bottom]);

  const animateSheetTo = useCallback((collapsed: boolean) => {
    const target = collapsed ? getMaxSheetCollapse() : 0;
    sheetOffsetRef.current = target;
    isSheetCollapsedRef.current = collapsed;
    setIsSheetCollapsed(collapsed);
    Animated.spring(translateY, {
      toValue: target,
      damping: 22,
      stiffness: 220,
      mass: 0.9,
      useNativeDriver: true,
    }).start();
  }, [getMaxSheetCollapse, translateY]);

  useEffect(() => {
    if (rideStatus === 'idle' || rideStatus === 'completed') {
      sheetOffsetRef.current = 0;
      isSheetCollapsedRef.current = false;
      setIsSheetCollapsed(false);
      sheetOffsetRef.current = 0;
    isSheetCollapsedRef.current = false;
    setIsSheetCollapsed(false);
    translateY.setValue(0);
    }
  }, [rideStatus, translateY]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dy) > 8 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx) * 1.2,
      onPanResponderMove: (_, gestureState) => {
        const isActiveRide = ['accepted', 'arrived', 'in_progress'].includes(rideStatusRef.current);
        const peekHeight = (isActiveRide ? 124 : 150) + (insets?.bottom || 0);
        const maxY = Math.max(200, (sheetHeightRef.current || 450) - peekHeight);
        const nextY = Math.max(0, Math.min(maxY, sheetOffsetRef.current + gestureState.dy));
        translateY.setValue(nextY);
      },
      onPanResponderRelease: (_, gestureState) => {
        const isActiveRide = ['accepted', 'arrived', 'in_progress'].includes(rideStatusRef.current);
        const peekHeight = (isActiveRide ? 124 : 150) + (insets?.bottom || 0);
        const maxY = Math.max(200, (sheetHeightRef.current || 450) - peekHeight);
        const currentPos = Math.max(0, Math.min(maxY, sheetOffsetRef.current + gestureState.dy));
        const shouldCollapse =
          gestureState.vy > 0.35
            ? true
            : gestureState.vy < -0.35
            ? false
            : currentPos > maxY * 0.35;
        const target = shouldCollapse ? maxY : 0;
        sheetOffsetRef.current = target;
        isSheetCollapsedRef.current = shouldCollapse;
        setIsSheetCollapsed(shouldCollapse);
        Animated.spring(translateY, {
          toValue: target,
          damping: 22,
          stiffness: 220,
          mass: 0.9,
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const [searchElapsedSec, setSearchElapsedSec] = useState(0);
  const [notifiedDriversCount, setNotifiedDriversCount] = useState(0);
  const [serverStageTitle, setServerStageTitle] = useState<string | null>(null);
  const [serverStageSubtitle, setServerStageSubtitle] = useState<string | null>(null);

  useEffect(() => {
    if (rideStatus === 'searching') {
      setSearchElapsedSec(0);
      setNotifiedDriversCount(0);
      setServerStageTitle(null);
      setServerStageSubtitle(null);
      setRadarRadiusKm(3.0);

      Animated.loop(
        Animated.timing(radarAnim, {
          toValue: 1,
          duration: 2200,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      ).start();

      const progressTimer = setInterval(() => {
        setSearchElapsedSec((prev) => {
          const next = Math.min(60, prev + 1);
          if (next === 15) setRadarRadiusKm((r) => Math.max(r, 5.5));
          if (next === 30) setRadarRadiusKm((r) => Math.max(r, 8.5));
          if (next === 45) setRadarRadiusKm((r) => Math.max(r, 12.0));
          return next;
        });
      }, 1000);

      return () => clearInterval(progressTimer);
    } else {
      radarAnim.setValue(0);
      setSearchElapsedSec(0);
    }
  }, [rideStatus, radarAnim]);

  useEffect(() => {
    let active = true;
    const formatLandmark = (item: any): MapboxGeocodingFeature | null => {
      const lat = Number(item?.latitude);
      const lng = Number(item?.longitude);
      if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return null;
      const mainTitle = item.displayText || item.name || item.title || item.popularName || '';
      const subTitle = item.subtitle || item.neighborhood || item.referenceNotes || '';
      let description = mainTitle;
      if (!item.displayText && subTitle && !mainTitle.toLowerCase().includes(subTitle.toLowerCase())) {
        description = `${mainTitle}, ${subTitle}`;
      }
      description = String(description || item.description || '').replace(/undefined/g, '').trim();
      if (!description) return null;
      return {
        id: `db_${item.id || `${lat}_${lng}`}`,
        description,
        latitude: lat,
        longitude: lng,
        isLocalBairro: true,
      };
    };

    const loadAdminLandmarks = async () => {
      try {
        const cachedRaw = await AsyncStorage.getItem('@nobai245:cached_landmarks');
        if (cachedRaw && active) {
          const parsed = JSON.parse(cachedRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setAdminLandmarks(parsed.slice(0, 350));
          }
        }
      } catch {}

      try {
        const res = await api.get('/landmarks?limit=350', { timeout: 5000 }).catch(() => null);
        const list = Array.isArray(res?.data) ? res.data : [];
        const formatted = list
          .map(formatLandmark)
          .filter((x): x is MapboxGeocodingFeature => x !== null)
          .slice(0, 350);
        if (formatted.length > 0 && active) {
          setAdminLandmarks(formatted);
          AsyncStorage.setItem('@nobai245:cached_landmarks', JSON.stringify(formatted)).catch(() => {});
        }
      } catch {}
    };

    loadAdminLandmarks();
    return () => { active = false; };
  }, []);

  const allBissauPlaces = useMemo(() => {
    const merged = new Map<string, MapboxGeocodingFeature>();
    [...adminLandmarks, ...GUINEA_BISSAU_BAIRROS].forEach((place) => {
      const key = place.description.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
      if (key && !merged.has(key)) {
        merged.set(key, place);
      }
    });
    return Array.from(merged.values());
  }, [adminLandmarks]);

  useEffect(() => {
    const nextLat = Number(driverLocation?.latitude);
    const nextLng = Number(driverLocation?.longitude);
    if (!nextLat || !nextLng || isNaN(nextLat) || isNaN(nextLng)) return;

    const now = Date.now();
    const prevFix = lastDriverFixRef.current;

    if (!prevFix) {
      lastDriverFixRef.current = { lat: nextLat, lng: nextLng, time: now };
      animatedLat.setValue(nextLat);
      animatedLng.setValue(nextLng);
      setInterpolatedCoords([nextLng, nextLat]);
      if (typeof driverLocation?.heading === 'number' && !isNaN(driverLocation.heading)) {
        setSmoothDriverHeading(Math.round((driverLocation.heading + 360) % 360));
      }
      return;
    }

    const dLatRad = ((nextLat - prevFix.lat) * Math.PI) / 180;
    const dLngRad = ((nextLng - prevFix.lng) * Math.PI) / 180;
    const a =
      Math.sin(dLatRad / 2) * Math.sin(dLatRad / 2) +
      Math.cos((prevFix.lat * Math.PI) / 180) *
        Math.cos((nextLat * Math.PI) / 180) *
        Math.sin(dLngRad / 2) *
        Math.sin(dLngRad / 2);
    const jumpMeters = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const dtSec = Math.max(0.5, (now - prevFix.time) / 1000);

    // Filtra salto espúrio de GPS (> 600m em menos de 3s)
    if (jumpMeters > 600 && dtSec < 3) {
      return;
    }

    lastDriverFixRef.current = { lat: nextLat, lng: nextLng, time: now };

    let resolvedHeading: number | null =
      typeof driverLocation?.heading === 'number' &&
      !isNaN(driverLocation.heading) &&
      driverLocation.heading > 0
        ? (driverLocation.heading + 360) % 360
        : null;

    if (jumpMeters > 2.0) {
      const movementBearing = calculateGeoBearing(prevFix.lat, prevFix.lng, nextLat, nextLng);
      resolvedHeading = movementBearing;
    }

    if (resolvedHeading !== null) {
      const targetHeading = resolvedHeading;
      setSmoothDriverHeading((prevH) => {
        const shortestDelta = ((targetHeading - prevH + 540) % 360) - 180;
        if (jumpMeters < 8 && Math.abs(shortestDelta) > 135) {
          return prevH;
        }
        return Math.round((prevH + shortestDelta * 0.65 + 360) % 360);
      });
    }

    if (jumpMeters > 1200) {
      animatedLat.setValue(nextLat);
      animatedLng.setValue(nextLng);
      setInterpolatedCoords([nextLng, nextLat]);
      return;
    }

    Animated.parallel([
      Animated.timing(animatedLat, {
        toValue: nextLat,
        duration: 1400,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
      Animated.timing(animatedLng, {
        toValue: nextLng,
        duration: 1400,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
    ]).start();

    const listenerIdLat = animatedLat.addListener(({ value }) => {
      setInterpolatedCoords((prev) => [prev[0], value]);
    });
    const listenerIdLng = animatedLng.addListener(({ value }) => {
      setInterpolatedCoords((prev) => [value, prev[1]]);
    });

    return () => {
      animatedLat.removeListener(listenerIdLat);
      animatedLng.removeListener(listenerIdLng);
    };
  }, [driverLocation, animatedLat, animatedLng]);

  useEffect(() => {
    const notificationSubscription = Notifications.addNotificationReceivedListener((notification) => {
      const { data } = notification.request.content;
      if (data?.channelId === 'chat-messages' && !isChatVisibleRef.current) {
        triggerHapticFeedback('NEW_OFFER');
      }
    });

    const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      if (data?.rideId || data?.channelId === 'chat-messages' || data?.type === 'CHAT_MESSAGE') {
        setIsChatVisible(true);
      }
    });

    return () => {
      notificationSubscription.remove();
      responseSubscription.remove();
    };
  }, []);

  const setupBissauOfflineMap = async () => {
    try {
      const packs = await Mapbox.offlineManager.getPacks();
      const exists = packs.some(p => p.name === 'bissau_city_map');

      if (!exists) {
        await Mapbox.offlineManager.createPack(
          {
            name: 'bissau_city_map',
            styleURL: 'mapbox://styles/mapbox/dark-v11',
            minZoom: 11,
            maxZoom: 13,
            bounds: [
              [-15.65, 11.80],
              [-15.50, 11.92],
            ],
          },
          (_, status) => {
            if (status.state === 'complete') {
              console.log('✅ [OFFLINE_MAP] Mapa base leve de Bissau gravado.');
            }
          }
        );
      }
    } catch (error) {
      console.warn('⚠️ Erro ao salvar cache de mapa offline:', error);
    }
  };

  useEffect(() => {
    setupBissauOfflineMap();
  }, []);

  useEffect(() => {
    if (['accepted', 'arrived', 'in_progress'].includes(rideStatus)) {
      const statusTitle =
        rideStatus === 'accepted'
          ? 'Motorista a caminho'
          : rideStatus === 'arrived'
          ? 'Motorista chegou ao local'
          : 'Viagem em andamento';

      updateOngoingRideNotification({
        title: statusTitle,
        body: `Destino: ${dropoffAddress || 'Seu destino'}`,
        vehiclePlate: driverInfo?.licensePlate,
        vehicleModel: driverInfo?.carModel,
        etaMinutes: null,
      });
    } else {
      dismissOngoingRideNotification();
    }
  }, [rideStatus, driverInfo?.licensePlate, driverInfo?.carModel, dropoffAddress]);

  isChatVisibleRef.current = isChatVisible;
  useEffect(() => {
    isChatVisibleRef.current = isChatVisible;
  }, [isChatVisible]);

  const handleIncomingChatMessage = useCallback((data: any) => {
  if (!isMountedRef.current || !data) return;

  const text = String(data.text || data.message || '').trim();
  const audioUrl = data.audioUrl || data.audio || null;
  const audioDuration = Number(data.audioDuration || data.duration || 0);

  if (!text && !audioUrl) return;

  const rawSender = String(data.sender || data.senderType || '').toLowerCase();
  const isFromDriver = rawSender.includes('driver') || rawSender !== 'passenger';
  const normalizedSender: 'passenger' | 'driver' = isFromDriver ? 'driver' : 'passenger';
  const messageId = String(data.id || `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`);

  // 🔴 SE A MENSAGEM FOR DO MOTORISTA E O CHAT ESTIVER FECHADO:
  if (isFromDriver && !isChatVisibleRef.current) {
    setUnreadCount(prev => prev + 1);
    triggerHapticFeedback('NEW_OFFER');
  }

  setMessages(prev => {
    const isDuplicate = prev.some(
      m => m.id === messageId ||
      (text && m.text === text && m.sender === normalizedSender) ||
      (audioUrl && m.audioUrl === audioUrl)
    );
    if (isDuplicate) return prev;

    return [
      ...prev,
      {
        id: messageId,
        sender: normalizedSender,
        text,
        audioUrl,
        audioDuration,
        senderPhoto: data.senderPhoto || data.driverPhoto
      }
    ];
  });
}, []);
const handleOpenChat = () => {
  setUnreadCount(0); // Limpa o contador de mensagens não lidas
  setIsChatVisible(true);
};
  const fitMapBounds = useCallback((coordsArray: Array<{ latitude: number; longitude: number }>) => {
    if (!cameraRef.current || !coordsArray || coordsArray.length < 2) return;

    const validCoords = coordsArray.filter(
      c => c && typeof c.latitude === 'number' && typeof c.longitude === 'number' && !isNaN(c.latitude) && !isNaN(c.longitude)
    );
    if (validCoords.length < 2) return;

    const lats = validCoords.map(c => c.latitude);
    const lngs = validCoords.map(c => c.longitude);

    const ne = [Math.max(...lngs), Math.max(...lats)];
    const sw = [Math.min(...lngs), Math.min(...lats)];

    try {
      cameraRef.current.fitBounds(ne, sw, [120, 60, 320, 60], 1000);
    } catch (err) {
      console.warn('Erro ao ajustar enquadramento do mapa Mapbox:', err);
    }
  }, []);

  const fetchMapboxRoute = useCallback(async (
    origin: { latitude: number; longitude: number },
    destination: { latitude: number; longitude: number },
    extraStops?: Array<{ latitude: number; longitude: number }> | { latitude: number; longitude: number } | null
  ) => {
    if (!MAPBOX_ACCESS_TOKEN) return;

    if (isNaN(origin.latitude) || isNaN(origin.longitude) || isNaN(destination.latitude) || isNaN(destination.longitude)) {
      return;
    }

    try {
      const waypoints: string[] = [`${origin.longitude},${origin.latitude}`];

      if (Array.isArray(extraStops)) {
        extraStops.forEach(s => {
          if (s && !isNaN(s.latitude) && !isNaN(s.longitude)) {
            waypoints.push(`${s.longitude},${s.latitude}`);
          }
        });
      } else if (extraStops && !isNaN(extraStops.latitude) && !isNaN(extraStops.longitude)) {
        waypoints.push(`${extraStops.longitude},${extraStops.latitude}`);
      }

      waypoints.push(`${destination.longitude},${destination.latitude}`);

      const coordinatesString = waypoints.join(';');
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordinatesString}?geometries=geojson&overview=simplified&access_token=${MAPBOX_ACCESS_TOKEN}`;

      const fallbackCoords = waypoints.map((pt) => {
        const [lngStr, latStr] = pt.split(',');
        return [Number(lngStr), Number(latStr)];
      });

      const res = await fetch(url);
      if (!res.ok) {
        if (isMountedRef.current && fallbackCoords.length >= 2) {
          setRouteGeometry({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: fallbackCoords },
          });
        }
        return;
      }

      const data = await res.json();

      if (data.routes && data.routes.length > 0 && isMountedRef.current) {
        const routeObj = data.routes[0];

        setRouteGeometry({
          type: 'Feature',
          properties: {},
          geometry: routeObj.geometry,
        });

        const distanceKm = Number((routeObj.distance / 1000).toFixed(2));
        const durationMin = Math.ceil(routeObj.duration / 60);

        setDriverEta(durationMin);
        if (rideStatus === 'idle') {
          roadDistanceRef.current = distanceKm;
          roadDurationRef.current = durationMin;
          setEstimatedDistance(distanceKm);
          setEstimatedPrice(calculateVehiclePrice(vehicleType, distanceKm));
        }
      } else if (isMountedRef.current && fallbackCoords.length >= 2) {
        setRouteGeometry({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: fallbackCoords },
        });
      }
    } catch (error) {
      console.warn('Erro ao buscar rota no Mapbox:', error);
      if (isMountedRef.current && origin && destination) {
        setRouteGeometry({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [
              [origin.longitude, origin.latitude],
              [destination.longitude, destination.latitude],
            ],
          },
        });
      }
    }
  }, [rideStatus, vehicleType]);

  const extractDriverInfo = (source: any, otpFallback?: string): DriverInfo | null => {
    if (!source) return null;
    const d = source.driver || source;
    const id = d.id || source.driverId || source.driver_id;
    if (!id) return null;

    const otpCode = String(source.startOtp || source.otpPin || source.pin || d.startOtp || otpFallback || '');

    const extracted: DriverInfo = {
      id: String(id),
      name: d.fullName || d.name || source.driverName || 'Motorista',
      photoUrl: formatPhotoUrl(d.profilePicture || d.photoUrl || source.driverPhoto),
      profilePicture: formatPhotoUrl(d.profilePicture || d.photoUrl || source.driverPhoto),
      carModel: d.vehicleModel || d.vehicleBrand || source.carModel || source.vehicleModel || 'Veículo Padrão',
      carColor: d.vehicleColor || source.carColor || source.vehicleColor || source.color || 'BRANCO',
      vehicleType: d.vehicleType || source.vehicleType || source.vehicle_type || 'PARTICULAR',
      licensePlate: d.vehiclePlate || source.licensePlate || source.plate || 'SEM PLACA',
      rating: Number(d.ratingAverage || d.rating || source.driverRating || 5.0),
      phone: d.phone || source.driverPhone,
      startOtp: otpCode,
    };
    return extracted;
  };

  const lastPassengerSyncRef = useRef<number>(0);

  const syncPassengerActiveRide = useCallback(async (force = false) => {
    const nowSync = Date.now();
    if (!force && nowSync - lastPassengerSyncRef.current < 2000) return;
    lastPassengerSyncRef.current = nowSync;

    try {
      if (!api || typeof api.get !== 'function') return;

      let response = await api.get('/passengers/active-ride').catch(() => null);
      if (!response || !response.data) {
        response = await api.get('/rides/active').catch(() => null);
      }

      // 🛡️ Se a rede falhou (response === null), mantém estado local até haver resposta do servidor
      if (!response || !response.data || !isMountedRef.current) {
        return;
      }

      const ride = response.data.ride;
      const rawStatus = String(ride?.status || '').toUpperCase();
      const mappedStatus: RideStatus =
        rawStatus === 'AWAITING_PAYMENT' ? 'awaiting_payment' :
        rawStatus === 'SEARCHING' || rawStatus === 'PENDING' ? 'searching' :
        rawStatus === 'QUEUED' ? 'queued' :
        rawStatus === 'ACCEPTED' ? 'accepted' :
        rawStatus === 'ARRIVED' ? 'arrived' :
        rawStatus === 'IN_PROGRESS' ? 'in_progress' : 'idle';

      if (ride && mappedStatus !== 'idle') {
        setActiveRideId(ride.id);
        activeRideIdRef.current = ride.id;
        setRideStatus(mappedStatus);
        setBookingStep('SEARCHING');

        const otpCode = String(ride.startOtp || ride.otpPin || ride.pin || '');
        if (otpCode) setStartOtp(otpCode);
        if (ride.finishOtp) setFinishOtp(String(ride.finishOtp));

        const parsedDriver = extractDriverInfo(ride, otpCode);
        if (parsedDriver) {
          setDriverInfo(parsedDriver);
        }

        const dObj = ride.driver || {};
        const lat = Number(dObj.currentLat || ride.driverLat || ride.currentLat);
        const lng = Number(dObj.currentLng || ride.driverLng || ride.currentLng);
        if (!isNaN(lat) && !isNaN(lng) && lat !== 0) {
          setDriverLocation({
            latitude: lat,
            longitude: lng,
            heading: Number(dObj.heading || ride.heading || 0),
          });
        }

        let pCoords = null;
        let dCoords = null;
        let sCoords = null;

        if (ride.originLat && ride.originLng) {
          pCoords = { latitude: Number(ride.originLat), longitude: Number(ride.originLng) };
          setPickupCoords(pCoords);
          if (ride.originAddress) setPickupAddress(ride.originAddress);
        }

        if (ride.destinationLat && ride.destinationLng) {
          dCoords = { latitude: Number(ride.destinationLat), longitude: Number(ride.destinationLng) };
          setDropoffCoords(dCoords);
          if (ride.destinationAddress) setDropoffAddress(ride.destinationAddress);
        }

        if (Array.isArray(ride.stops) && ride.stops.length > 0) {
          const firstStop = ride.stops[0];
          const stopLat = Number(firstStop.lat || firstStop.latitude);
          const stopLng = Number(firstStop.lng || firstStop.longitude);
          if (!isNaN(stopLat) && !isNaN(stopLng)) {
            sCoords = { latitude: stopLat, longitude: stopLng };
            setExtraStopCoords(sCoords);
            setExtraStopAddress(firstStop.address || 'Parada Intermediária');
            setShowExtraStop(true);
          }
        }

        const srvP = Number(ride.priceXof ?? ride.fareXOF ?? ride.estimatedPrice ?? 0);
        if (srvP > 0) setEstimatedPrice(Math.round(srvP));
        if (ride.distanceKm) setEstimatedDistance(Number(ride.distanceKm));
        setSharedSummary((ride as any).sharedSummary || null);
        if (pCoords && dCoords) {
          fetchMapboxRoute(pCoords, dCoords, sCoords);
          fitMapBounds(sCoords ? [pCoords, sCoords, dCoords] : [pCoords, dCoords]);
        }

        activateKeepAwakeAsync('PASSENGER_RIDE_KEEP_AWAKE').catch(() => {});

        await persistRideState(ride.id, mappedStatus, {
          driverInfo: parsedDriver,
          pickupCoords: pCoords,
          pickupAddress: ride.originAddress,
          dropoffCoords: dCoords,
          dropoffAddress: ride.destinationAddress,
          startOtp: otpCode,
          finishOtp: String(ride.finishOtp || ''),
          estimatedPrice: ride.priceXof ? Number(ride.priceXof) : null,
          estimatedDistance: ride.distanceKm ? Number(ride.distanceKm) : null,
        });

        if (socket && socket.connected) {
          socket.emit('passenger:rejoin_ride', { rideId: ride.id });
        }
        return;
      }

      // 🧹 SERVIDOR CONFIRMOU QUE NÃO HÁ CORRIDA ATIVA (ride: null ou COMPLETED/CANCELLED)
      let resolvedRide: any = ride || response.data.lastRide || null;
      const staleRideId = resolvedRide?.id || activeRideIdRef.current;

      if (!resolvedRide && staleRideId) {
        const histRes = await api.get('/passengers/rides').catch(() => null);
        const list = histRes?.data?.rides || histRes?.data?.data || (Array.isArray(histRes?.data) ? histRes.data : []);
        if (Array.isArray(list)) {
          resolvedRide = list.find((item: any) => item?.id === staleRideId) || null;
        }
      }

      if (!isMountedRef.current) return;

      if (!resolvedRide || !staleRideId) {
        if (activeRideIdRef.current) {
          resetRideState();
        } else {
          AsyncStorage.removeItem(STORAGE_RIDE_KEY).catch(() => {});
        }
        return;
      }

      const terminalKey = '@bai245:last_notified_terminal_ride';
      const lastNotifiedId = await AsyncStorage.getItem(terminalKey).catch(() => null);
      const finalStatus = String(resolvedRide?.status || '').toUpperCase();
      const alreadyRated = Boolean(resolvedRide?.passengerRating || resolvedRide?.rating || resolvedRide?.isRated);

      if ((finalStatus === 'COMPLETED' || finalStatus === 'FINISHED') && !alreadyRated) {
        await AsyncStorage.setItem(terminalKey, String(staleRideId)).catch(() => {});
        const finalPrice = Number(resolvedRide?.fareXOF ?? resolvedRide?.priceXof ?? resolvedRide?.totalAmount ?? 0);
        if (finalPrice > 0) setEstimatedPrice(Math.round(finalPrice));
        const finalDist = Number(resolvedRide?.distanceKm ?? 0);
        if (finalDist > 0) setEstimatedDistance(finalDist);

        const parsedDriver = extractDriverInfo(resolvedRide, '');
        if (parsedDriver) setDriverInfo(parsedDriver);

        setIsChatVisible(false);
        setActiveRideId(staleRideId);
        activeRideIdRef.current = staleRideId;
        setRideStatus('completed');
        setShowRatingModal(true);
        await persistRideState(null, 'idle');
      } else if (finalStatus === 'CANCELLED' && lastNotifiedId !== String(staleRideId)) {
        await AsyncStorage.setItem(terminalKey, String(staleRideId)).catch(() => {});
        const cancelTimestamp = new Date(resolvedRide?.cancelledAt || resolvedRide?.updatedAt || 0).getTime();
        const isRecentCancel = Number.isFinite(cancelTimestamp) && (Date.now() - cancelTimestamp) < 5 * 60 * 1000;
        if (!activeRideIdRef.current && !isRecentCancel) {
          resetRideState();
          return;
        }
        const cancelReason = String(resolvedRide?.cancelReason || resolvedRide?.cancellationReason || '');
        const isDriverCancel =
          String(resolvedRide?.cancelledBy || '').toUpperCase() === 'DRIVER' ||
          cancelReason.toLowerCase().includes('motorista') ||
          Boolean(resolvedRide?.driverId);

        const title = isDriverCancel ? t('warning_title', 'Aviso ⚠️') : t('cancelled_title', 'Corrida Cancelada');
        const body = isDriverCancel
          ? t('driver_cancelled_msg', 'O motorista cancelou a corrida. Por favor, solicite um novo veículo.')
          : t('ride_cancelled_msg', 'Sua corrida foi cancelada.');

        setIsChatVisible(false);
        resetRideState();
        showTopNotice(title, body, [{ text: 'OK' }]);
      } else {
        if (activeRideIdRef.current) {
          resetRideState();
        } else {
          AsyncStorage.removeItem(STORAGE_RIDE_KEY).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('⚠️ [SYNC_DEBUG] Erro na rede ao sincronizar corrida:', err);
    }
  }, [fetchMapboxRoute, fitMapBounds, extraStopCoords, resetRideState]);

  const searchRequestIdRef = useRef(0);
  const isFetchingGpsRef = useRef(false);
  const lastGpsFetchTimeRef = useRef(0);

  const normalizeSearchText = (val: string) =>
    String(val || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let activeSearchAbort: AbortController | null = null;

  const handleMapboxSearch = (text: string) => {
    setSearchQuery(text);
    const reqId = ++searchRequestIdRef.current;
    const cleanText = text.trim();

    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    if (activeSearchAbort) {
      try { activeSearchAbort.abort(); } catch {}
      activeSearchAbort = null;
    }

    if (!cleanText) {
      setSearchResults([]);
      setIsSearchingMapbox(false);
      return;
    }

    const normQuery = normalizeSearchText(cleanText);
    const tokens = normQuery.split(/\s+/).filter(Boolean);

    // 1. Filtro local instantâneo (0 ms) limitado a 15 resultados para nunca travar a tela
    const instantLocalMatches: MapboxGeocodingFeature[] = [];
    for (let i = 0; i < allBissauPlaces.length; i++) {
      const place = allBissauPlaces[i];
      const normDesc = normalizeSearchText(place.description);
      if (tokens.every((tk) => normDesc.includes(tk))) {
        instantLocalMatches.push(place);
        if (instantLocalMatches.length >= 15) break;
      }
    }

    setSearchResults(instantLocalMatches);

    if (cleanText.length < 2) {
      setIsSearchingMapbox(false);
      return;
    }

    setIsSearchingMapbox(true);

    // 2. Debounce de 260ms: aguarda o usuário pausar a digitação antes de consultar API + Mapbox
    searchDebounceTimer = setTimeout(async () => {
      if (reqId !== searchRequestIdRef.current) return;

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      activeSearchAbort = controller;

      try {
        const [response, mapboxRes] = await Promise.all([
          api
            .get(`/landmarks/search?q=${encodeURIComponent(cleanText)}`, {
              timeout: 4500,
              ...(controller ? { signal: controller.signal } : {}),
            })
            .catch(() => null),
          MAPBOX_ACCESS_TOKEN
            ? fetch(
                `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(cleanText)}.json?country=gw&autocomplete=true&fuzzyMatch=true&limit=8&types=poi,address,neighborhood,locality,place&proximity=${passengerLocation?.coords?.longitude || BISSAU_CENTER.longitude},${passengerLocation?.coords?.latitude || BISSAU_CENTER.latitude}&language=pt,fr&access_token=${MAPBOX_ACCESS_TOKEN}`,
                controller ? { signal: controller.signal } : undefined
              ).catch(() => null)
            : Promise.resolve(null),
        ]);

        if (reqId !== searchRequestIdRef.current) return;

        let dbResults: MapboxGeocodingFeature[] = [];

        if (response?.data && Array.isArray(response.data)) {
          dbResults = response.data
            .map((item: any): MapboxGeocodingFeature | null => {
              const mainTitle = item.displayText || item.name || item.title || item.popularName || '';
              const subTitle = item.subtitle || item.neighborhood || item.referenceNotes || '';

              let description = mainTitle;
              if (!item.displayText && subTitle && !mainTitle.toLowerCase().includes(subTitle.toLowerCase())) {
                description = `${mainTitle}, ${subTitle}`;
              }

              if (!description || description.includes('undefined')) {
                description = item.description || item.formatted_address || 'Localização';
              }

              const lat = Number(item.latitude);
              const lng = Number(item.longitude);
              if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return null;

              return {
                id: `db_${item.id || `${lat}_${lng}`}`,
                description: description.replace(/undefined/g, '').trim(),
                latitude: lat,
                longitude: lng,
                isLocalBairro: true,
              };
            })
            .filter((x): x is MapboxGeocodingFeature => x !== null);
        }

        let formattedMapbox: MapboxGeocodingFeature[] = [];
        if (mapboxRes && mapboxRes.ok) {
          const mapboxData = await mapboxRes.json();
          if (reqId !== searchRequestIdRef.current) return;
          formattedMapbox = (mapboxData.features || []).map((item: any) => ({
            id: item.id,
            description: (item.place_name || item.text || 'Localização').replace(/, Guiné-Bissau/gi, '').trim(),
            latitude: item.geometry.coordinates[1],
            longitude: item.geometry.coordinates[0],
            isLocalBairro: false,
          }));
        }

        const merged = new Map<string, MapboxGeocodingFeature>();
        [...dbResults, ...instantLocalMatches, ...formattedMapbox].forEach((item) => {
          const key = normalizeSearchText(item.description);
          if (key && !merged.has(key) && merged.size < 25) {
            merged.set(key, item);
          }
        });

        setSearchResults(Array.from(merged.values()));
      } catch (error) {
        if (reqId === searchRequestIdRef.current) {
          setSearchResults(instantLocalMatches);
        }
      } finally {
        if (reqId === searchRequestIdRef.current) {
          setIsSearchingMapbox(false);
        }
      }
    }, 260);
  };

  const getCurrentLocationWithFallback = useCallback(async (forceFresh?: unknown) => {
    const isForceFresh = forceFresh === true;
    const now = Date.now();
    if (isFetchingGpsRef.current || (!isForceFresh && now - lastGpsFetchTimeRef.current < 15000)) {
      return;
    }
    isFetchingGpsRef.current = true;
    lastGpsFetchTimeRef.current = now;
    try {
      const isEnabled = await Location.hasServicesEnabledAsync();
      if (!isEnabled) {
        if (isMountedRef.current) {
          setIsLocationSettingsVisible(true);
          setLocationError(t('gps_disabled_msg', 'O serviço de localização (GPS) está desativado no aparelho.'));
        }
        return;
      }

      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        if (isMountedRef.current) {
          setIsLocationSettingsVisible(true);
          setLocationError(t('gps_permission_denied', 'Permissão de localização negada pelo usuário.'));
        }
        return;
      }

      if (isMountedRef.current) {
        setIsLocationSettingsVisible(false);
        setLocationError(null);
      }

      let location: Location.LocationObject | null = null;
      try {
        location = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);
      } catch (err) {
        location = null;
      }

      if (!location) {
        location = await Location.getLastKnownPositionAsync({ maxAge: 60000 }).catch(() => null);
      }
      if (!location) {
        try {
          location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        } catch (err) {
          location = await Location.getLastKnownPositionAsync().catch(() => null);
        }
      }
      if (!location) {
        location = {
          coords: {
            latitude: BISSAU_CENTER.latitude,
            longitude: BISSAU_CENTER.longitude,
            altitude: 0, accuracy: 0, altitudeAccuracy: 0, heading: 0, speed: 0
          },
          timestamp: Date.now()
        } as Location.LocationObject;
      }

      if (!isMountedRef.current || !location) return;

      setPassengerLocation(location);

      const isRideLocked = rideStatusRef.current !== 'idle' || Boolean(activeRideIdRef.current);
      if ((!isManualPickupRef.current || isForceFresh) && !isRideLocked) {
        const { latitude, longitude } = location.coords;
        setPickupCoords({ latitude, longitude });

        // 1. Verifica se o passageiro está exatamente em cima de um ponto conhecido (< 350m)
        let exactNearbyPlace: string | null = null;
        let minPlaceDist = Infinity;
        for (const p of allBissauPlaces) {
          const d = getHaversineDistance({ latitude, longitude }, { latitude: p.latitude, longitude: p.longitude });
          if (d < minPlaceDist) {
            minPlaceDist = d;
            exactNearbyPlace = p.description;
          }
        }

        const localBairro = findNearestLocalBairro(latitude, longitude);
        if (exactNearbyPlace && minPlaceDist <= 0.35) {
          setPickupAddress(exactNearbyPlace);
        } else if (localBairro && !pickupAddress) {
          setPickupAddress(localBairro);
        }

        // 2. Busca o endereço exato (rua/avenida/ponto + bairro) via Mapbox Reverse Geocoding + fallback nativo
        let resolvedGpsAddress = exactNearbyPlace && minPlaceDist <= 0.35 ? exactNearbyPlace : '';

        if (!resolvedGpsAddress && MAPBOX_ACCESS_TOKEN && isMountedRef.current) {
          try {
            let features: any[] = [];
            const gwUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${longitude},${latitude}.json?country=gw&types=address,poi,neighborhood,locality,place&limit=1&language=pt,fr&access_token=${MAPBOX_ACCESS_TOKEN}`;
            const resGw = await fetch(gwUrl);
            if (resGw.ok) {
              const dataGw = await resGw.json();
              features = dataGw?.features || [];
            }

            if (features.length === 0) {
              const globalUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${longitude},${latitude}.json?types=address,poi,neighborhood,locality,place&limit=1&language=pt,fr&access_token=${MAPBOX_ACCESS_TOKEN}`;
              const resGlobal = await fetch(globalUrl);
              if (resGlobal.ok) {
                const dataGlobal = await resGlobal.json();
                features = dataGlobal?.features || [];
              }
            }

            if (features.length > 0 && isMountedRef.current) {
              const streetOrPoi = features.find((f: any) =>
                f.place_type?.includes('address') || f.place_type?.includes('poi')
              )?.text;
              const neighborhood = features.find((f: any) =>
                f.place_type?.includes('neighborhood') || f.place_type?.includes('locality')
              )?.text;
              const cityPlace = features.find((f: any) =>
                f.place_type?.includes('place')
              )?.text;
              const bestFeature = features[0];
              const baseBairro = neighborhood || (localBairro ? localBairro.replace(/, Bissau$/i, '') : '');
              const baseCity = cityPlace || (localBairro ? 'Bissau' : '');

              if (streetOrPoi && baseBairro && !streetOrPoi.toLowerCase().includes(baseBairro.toLowerCase())) {
                resolvedGpsAddress = `${streetOrPoi}, ${baseBairro}`;
              } else if (streetOrPoi && baseCity) {
                resolvedGpsAddress = `${streetOrPoi}, ${baseCity}`;
              } else if (streetOrPoi) {
                resolvedGpsAddress = streetOrPoi;
              } else if (baseBairro && baseCity && !baseBairro.toLowerCase().includes(baseCity.toLowerCase())) {
                resolvedGpsAddress = `${baseBairro}, ${baseCity}`;
              } else if (baseBairro) {
                resolvedGpsAddress = baseBairro;
              } else {
                resolvedGpsAddress = (bestFeature.place_name || bestFeature.text || '')
                  .replace(/, Guiné-Bissau/gi, '')
                  .replace(/, Brasil/gi, '')
                  .trim();
              }
            }
          } catch (gErr) {
            // Segue para fallback nativo abaixo
          }
        }

        if (!resolvedGpsAddress && isMountedRef.current) {
          try {
            const nativeGeo = await Location.reverseGeocodeAsync({ latitude, longitude });
            if (nativeGeo && nativeGeo.length > 0) {
              const g = nativeGeo[0];
              const streetPart = [g.street, g.streetNumber].filter(Boolean).join(', ') || g.name || '';
              const areaPart = g.district || g.subregion || g.city || '';
              if (streetPart && areaPart && !streetPart.toLowerCase().includes(areaPart.toLowerCase())) {
                resolvedGpsAddress = `${streetPart}, ${areaPart}`;
              } else {
                resolvedGpsAddress = streetPart || areaPart;
              }
            }
          } catch (_) {
            // Segue para fallback final
          }
        }

        const finalPickup = resolvedGpsAddress || localBairro || 'Localização atual (GPS)';
        if ((!isManualPickupRef.current || isForceFresh) && finalPickup && isMountedRef.current) {
          setPickupAddress(finalPickup);
        }
      }
    } catch (error) {
      if (isMountedRef.current) {
        setIsLocationSettingsVisible(true);
        setLocationError(t('getting_location_error', 'Não foi possível obter a localização exata.'));
      }
    } finally {
      isFetchingGpsRef.current = false;
    }
  }, [t, allBissauPlaces]);

  const handleInaccessibleLocationAlert = useCallback((data: any) => {
    if (isInaccessibleAlertShowingRef.current) return;
    isInaccessibleAlertShowingRef.current = true;

    showTopNotice(
      data?.title || t('warning_title', 'Atenção ⚠️'),
      data?.message || t('inaccessible_location_msg', 'O motorista pediu para você se aproximar, pois o local é de difícil acesso.'),
      [
        {
          text: 'OK',
          onPress: () => {
            isInaccessibleAlertShowingRef.current = false;
          }
        }
      ],
      {
        cancelable: false,
        onDismiss: () => {
          isInaccessibleAlertShowingRef.current = false;
        }
      }
    );
  }, [t]);

  useEffect(() => {
    async function loadFavorites() {
      try {
        const saved = await AsyncStorage.getItem(STORAGE_FAVORITES_KEY);
        if (saved && isMountedRef.current) {
          const { home, work } = JSON.parse(saved);
          if (home) setHomeLocation(home);
          if (work) setWorkLocation(work);
        }
      } catch (e) {
        console.error('Erro ao carregar favoritos:', e);
      }
    }
    loadFavorites();
  }, []);

  const handleFavoritePress = (type: 'home' | 'work') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const favorite = type === 'home' ? homeLocation : workLocation;
    if (favorite && typeof favorite.latitude === 'number' && typeof favorite.longitude === 'number') {
      setDropoffAddress(favorite.address);
      setDropoffCoords({ latitude: favorite.latitude, longitude: favorite.longitude });
      setBookingStep('SERVICE_AND_PRICE');
    } else {
      setSearchType('dropoff');
      setIsSearchModalVisible(true);
    }
  };

  useEffect(() => {
    const onBackPress = () => {
      if (isMenuVisible) { setIsMenuVisible(false); return true; }
      if (isChatVisible) { setIsChatVisible(false); return true; }
      if (isSearchModalVisible) { setIsSearchModalVisible(false); return true; }
      if (showCancelModal) { setShowCancelModal(false); return true; }
      if (showRatingModal) { setShowRatingModal(false); if (rideStatus === 'completed') resetRideState(); return true; }

      if (rideStatus === 'idle') {
        if (bookingStep === 'PAYMENT') { setBookingStep('SERVICE_AND_PRICE'); return true; }
        if (bookingStep === 'SERVICE_AND_PRICE') { setBookingStep('ADDRESS'); return true; }
      }
      return false;
    };

    if (Platform.OS === 'web') return;
    const backHandlerSubscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => backHandlerSubscription.remove();
  }, [isMenuVisible, isChatVisible, isSearchModalVisible, showCancelModal, showRatingModal, bookingStep, rideStatus]);

  useEffect(() => {
    async function loadRecentSearches() {
      try {
        const savedRecents = await AsyncStorage.getItem(STORAGE_RECENT_SEARCHES_KEY);
        if (savedRecents && isMountedRef.current) {
          setRecentSearches(JSON.parse(savedRecents));
        }
      } catch (e) {
        console.error('Erro ao carregar histórico de buscas:', e);
      }
    }
    loadRecentSearches();
  }, []);

  const saveToRecentSearches = async (newItem: MapboxGeocodingFeature) => {
    try {
      const filtered = recentSearches.filter(
        item => item.description.toLowerCase().trim() !== newItem.description.toLowerCase().trim()
      );
      const updated = [newItem, ...filtered].slice(0, 10);

      setRecentSearches(updated);
      await AsyncStorage.setItem(STORAGE_RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Erro ao salvar busca recente:', e);
    }
  };

  const removeRecentSearch = async (id: string) => {
    try {
      const updated = recentSearches.filter(item => item.id !== id);
      setRecentSearches(updated);
      await AsyncStorage.setItem(STORAGE_RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Erro ao remover busca recente:', e);
    }
  };

  const saveFavoritePlace = async (type: 'home' | 'work', place: FavoritePlace) => {
    try {
      let updatedHome = homeLocation;
      let updatedWork = workLocation;

      if (type === 'home') {
        updatedHome = place;
        setHomeLocation(place);
      } else {
        updatedWork = place;
        setWorkLocation(place);
      }

      await AsyncStorage.setItem(
        STORAGE_FAVORITES_KEY,
        JSON.stringify({ home: updatedHome, work: updatedWork })
      );

      showTopNotice(
        'Endereço Salvo! 🌟',
        `${type === 'home' ? 'Casa' : 'Trabalho'} definido para: ${place.address}`
      );
    } catch (e) {
      console.error('Erro ao salvar local favorito:', e);
    }
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextAppState) => {
      if (appStateRef.current.match(/inactive|background/) && nextAppState === 'active') {
        getCurrentLocationWithFallback();

        if (socket && !socket.connected) {
          connectPassengerSocket();
        }

        await syncPassengerActiveRide();

        setTimeout(() => {
          if (socket && socket.connected) {
            socket.emit('passenger:request_state');
          }
        }, 800);
      }
      appStateRef.current = nextAppState;
    });

    return () => subscription.remove();
  }, [getCurrentLocationWithFallback, syncPassengerActiveRide]);

  useEffect(() => {
    const handleChatNotifResponse = (response: Notifications.NotificationResponse | null) => {
      const data = response?.notification?.request?.content?.data as any;
      if (data?.type === 'CHAT_MESSAGE') {
        setIsChatVisible(true);
        setUnreadCount(0);
      }
    };

    if (typeof Notifications.getLastNotificationResponseAsync === 'function') Notifications.getLastNotificationResponseAsync()
      .then(handleChatNotifResponse)
      .catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener(handleChatNotifResponse);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const currentLat = pickupCoords?.latitude || passengerLocation?.coords?.latitude;
    const currentLng = pickupCoords?.longitude || passengerLocation?.coords?.longitude;

    if (!currentLat || !currentLng) return;

    const fetchNearby = async () => {
      try {
        const response = await api.get('/passengers/drivers/nearby', {
          params: { lat: currentLat, lng: currentLng }
        });
        if (isMountedRef.current) {
          setNearbyDrivers(response.data?.drivers || []);
        }
      } catch (err) {
        console.warn('Erro ao carregar motoristas próximos:', err);
      }
    };

    fetchNearby();
    const interval = setInterval(fetchNearby, 5000);
    return () => clearInterval(interval);
  }, [pickupCoords, passengerLocation]);

  useEffect(() => {
    async function initAppAndPermissions() {
      try {
        const savedState = await AsyncStorage.getItem(STORAGE_RIDE_KEY);
        if (savedState && isMountedRef.current) {
          const parsed = JSON.parse(savedState);
          if (parsed?.rideId && parsed?.status && parsed.status !== 'idle' && parsed.status !== 'completed') {
            setActiveRideId(parsed.rideId);
            activeRideIdRef.current = parsed.rideId;
            setRideStatus(parsed.status);
            setBookingStep('SEARCHING');

            if (parsed.driverInfo) setDriverInfo(parsed.driverInfo);
            if (parsed.pickupCoords) setPickupCoords(parsed.pickupCoords);
            if (parsed.pickupAddress) setPickupAddress(parsed.pickupAddress);
            if (parsed.dropoffCoords) setDropoffCoords(parsed.dropoffCoords);
            if (parsed.dropoffAddress) setDropoffAddress(parsed.dropoffAddress);
            if (parsed.extraStopCoords) setExtraStopCoords(parsed.extraStopCoords);
            if (parsed.extraStopAddress) {
              setExtraStopAddress(parsed.extraStopAddress);
              setShowExtraStop(true);
            }
            if (parsed.startOtp) setStartOtp(parsed.startOtp);
            if (parsed.finishOtp) setFinishOtp(parsed.finishOtp);
            if (parsed.estimatedPrice) setEstimatedPrice(parsed.estimatedPrice);
            if (parsed.estimatedDistance) setEstimatedDistance(parsed.estimatedDistance);

            if (parsed.pickupCoords && parsed.dropoffCoords) {
              fitMapBounds([parsed.pickupCoords, parsed.dropoffCoords]);
            } else if (parsed.pickupCoords && cameraRef.current) {
              cameraRef.current.setCamera({
                centerCoordinate: [parsed.pickupCoords.longitude, parsed.pickupCoords.latitude],
                zoomLevel: 15,
                animationDuration: 500,
              });
            }
          }
        }
      } catch (err) {
        console.error('Erro ao recuperar corrida salva localmente:', err);
      }

      await getCurrentLocationWithFallback();
      await syncPassengerActiveRide(true);
    }

    initAppAndPermissions();

    // 🛡️ PASSENGER_APPSTATE_SYNC: Reconcilia estado ao voltar do segundo plano sem fechar modais ativos por 'inactive'
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        if (!getVoiceRecordingLock()) {
          setIsChatVisible(false);
        }
        setShowCancelModal(false);
        const currentStatus = rideStatusRef.current;
        const currentRideId = activeRideIdRef.current;
        if (['searching', 'queued', 'accepted', 'arrived', 'in_progress'].includes(currentStatus)) {
          updatePassengerLiveRidePill(
            {
              rideId: currentRideId || 'searching',
              rideStatus: currentStatus,
              driverName: driverInfo?.name,
              driverPhoto: (driverInfo as any)?.photoUrl || (driverInfo as any)?.photo || (driverInfo as any)?.avatarUrl || (driverInfo as any)?.profilePhoto,
              licensePlate: driverInfo?.licensePlate,
              carModel: driverInfo?.carModel,
              carColor: driverInfo?.carColor,
              vehicleType: (driverInfo as any)?.vehicleType,
              destinationAddress: dropoffAddress,
              etaMinutes: driverEta,
              startOtp: startOtp || driverInfo?.startOtp,
              showFloatingPill: true,
            },
            true
          );
        }
      } else if (nextState === 'active') {
        clearPassengerLiveRidePill();
        if (socket && !socket.connected) connectPassengerSocket();
        syncPassengerActiveRide(true);
      }
    });

    // 🛡️ WATCHDOG CONTÍNUO DE CORRIDA ATIVA (5s): Sincroniza finalização/cancelamento mesmo em viagens longas (>1h)
    const passengerRideWatchdog = setInterval(() => {
      if (!isMountedRef.current) return;
      if (activeRideIdRef.current) {
        if (socket && !socket.connected) {
          connectPassengerSocket();
        }
        syncPassengerActiveRide(true);
      }
    }, 5000);

    if (!user?.id) return;

    connectPassengerSocket();
    registerAndSendPushToken();

    if (activeRideIdRef.current) {
      socket.emit('passenger:rejoin_ride', { rideId: activeRideIdRef.current });
    }

    const handleConnect = () => {
      if (isMountedRef.current) setIsConnected(true);
      if (socket && socket.connected) {
        socket.emit('passenger:request_state');
        if (activeRideIdRef.current) {
          socket.emit('passenger:rejoin_ride', { rideId: activeRideIdRef.current });
        }
      }
    };

    const handleDisconnect = () => {
      if (isMountedRef.current) setIsConnected(false);
    };

    const handleStateRecovered = async (data: any) => {
      if (!isMountedRef.current || !data) return;
      try {
        if (!data?.hasActiveRide) {
          if (activeRideIdRef.current) {
            await syncPassengerActiveRide(true);
          } else {
            resetRideState();
          }
          return;
        }

        if (data?.hasActiveRide && data?.ride) {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
          const ride = data.ride;
          setActiveRideId(ride.id);
          activeRideIdRef.current = ride.id;

          if (typeof ride.originLat === 'number' && typeof ride.originLng === 'number') {
            const lat = Number(ride.originLat);
            const lng = Number(ride.originLng);
            if (!isNaN(lat) && !isNaN(lng)) setPickupCoords({ latitude: lat, longitude: lng });
            if (ride.originAddress) setPickupAddress(ride.originAddress);
          }

          if (typeof ride.destinationLat === 'number' && typeof ride.destinationLng === 'number') {
            const lat = Number(ride.destinationLat);
            const lng = Number(ride.destinationLng);
            if (!isNaN(lat) && !isNaN(lng)) setDropoffCoords({ latitude: lat, longitude: lng });
            if (ride.destinationAddress) setDropoffAddress(ride.destinationAddress);
          }

          const otpCode = String(ride.startOtp || ride.otpPin || ride.pin || '');
          if (otpCode) setStartOtp(otpCode);
          if (ride.finishOtp) setFinishOtp(String(ride.finishOtp));
        if (ride.finishOtp) setFinishOtp(String(ride.finishOtp));

              const parsedDriver = extractDriverInfo(ride, otpCode);
              if (parsedDriver) {
                setDriverInfo(parsedDriver);
              }

              const recoveredPrice = Number(ride.priceXof ?? ride.fareXOF ?? 0);
              if (recoveredPrice > 0) setEstimatedPrice(Math.round(recoveredPrice));
              const recoveredDist = Number(ride.distanceKm ?? 0);
              if (recoveredDist > 0) setEstimatedDistance(Number(recoveredDist.toFixed(2)));

              const rawStatus = String(ride.status || '').toUpperCase();
              const mappedRecoveredStatus =
                rawStatus === 'AWAITING_PAYMENT' ? 'awaiting_payment' :
                rawStatus === 'SEARCHING' || rawStatus === 'PENDING' ? 'searching' :
                rawStatus === 'QUEUED' ? 'queued' :
                rawStatus === 'ACCEPTED' ? 'accepted' :
                rawStatus === 'ARRIVED' ? 'arrived' :
                rawStatus === 'IN_PROGRESS' ? 'in_progress' : null;

              if (mappedRecoveredStatus) {
                if (ride.acceptedAt) {
                  setAcceptedAt(new Date(ride.acceptedAt));
                }
                setRideStatus(mappedRecoveredStatus);
                socket.emit('passenger:rejoin_ride', { rideId: ride.id });
                persistRideState(ride.id, mappedRecoveredStatus, {
                  driverInfo: parsedDriver,
                  startOtp: otpCode,
          finishOtp: String(ride.finishOtp || ''),
                  estimatedPrice: recoveredPrice > 0 ? Math.round(recoveredPrice) : estimatedPrice,
                  estimatedDistance: recoveredDist > 0 ? recoveredDist : estimatedDistance,
                });
              }
            }
          } catch (err) {

        console.error('Erro ao processar estado recuperado:', err);
      }
    };

    const handleRideAccepted = (data: any) => {
      if (!isMountedRef.current || !data) return;
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

      const acceptedRideKey = String(data.rideId || data.id || activeRideIdRef.current || 'current');
      const acceptedEventSig = `${acceptedRideKey}:accepted`;
      const otpCode = String(data.startOtp || data.otpPin || data.pin || '');
      const parsedDriver = extractDriverInfo(data, otpCode);

      if (notifiedLocalRideEventsRef.current.has(acceptedEventSig)) {
        if (parsedDriver) setDriverInfo((prev: any) => prev || parsedDriver);
        if (otpCode) setStartOtp((prev: string) => prev || otpCode);
        return;
      }
      notifiedLocalRideEventsRef.current.add(acceptedEventSig);

      setStartOtp(otpCode);
      if (data?.finishOtp) setFinishOtp(String(data.finishOtp));
      setActiveRideId(data.rideId || data.id);
      activeRideIdRef.current = data.rideId || data.id;

      if (parsedDriver) {
        setDriverInfo(parsedDriver);
      }
      const serverPickupLat = Number(data.pickupLat ?? data.originLat ?? 0);
      const serverPickupLng = Number(data.pickupLng ?? data.originLng ?? 0);
      if (!isNaN(serverPickupLat) && !isNaN(serverPickupLng) && serverPickupLat !== 0 && serverPickupLng !== 0) {
        setPickupCoords({ latitude: serverPickupLat, longitude: serverPickupLng });
      }
      if (data.originAddress) setPickupAddress(String(data.originAddress));

      const ridePayload = data.ride || data;
      const serverPrice = Number(ridePayload.priceXof ?? ridePayload.fareXOF ?? ridePayload.estimatedPrice ?? 0);
      if (serverPrice > 0) {
        setEstimatedPrice(Math.round(serverPrice));
        setAppliedCoupon(null);
      }
      const serverDist = Number(ridePayload.distanceKm ?? ridePayload.distance ?? 0);
      if (serverDist > 0) setEstimatedDistance(Number(serverDist.toFixed(2)));
      const serverDur = Number(data.durationMin ?? 0);
      if (serverDur > 0) setDriverEta(serverDur);
      if (data?.sharedSummary) setSharedSummary(data.sharedSummary);
      else if (ridePayload?.sharedSummary) setSharedSummary(ridePayload.sharedSummary);
      setAcceptedAt(ridePayload?.acceptedAt ? new Date(ridePayload.acceptedAt) : new Date());
      setRideStatus(data.isQueuedRide ? 'queued' : 'accepted');
      persistRideState(data.rideId || data.id, data.isQueuedRide ? 'queued' : 'accepted', {
        driverInfo: parsedDriver,
        startOtp: otpCode,
        estimatedPrice: serverPrice > 0 ? Math.round(serverPrice) : estimatedPrice,
        estimatedDistance: serverDist > 0 ? serverDist : estimatedDistance,
      });

      speakRideStatusUpdate(data.isQueuedRide ? 'queued' : 'accepted', {
        driverName: parsedDriver?.name,
        carModel: parsedDriver?.carModel,
        carColor: parsedDriver?.carColor,
        plate: parsedDriver?.licensePlate,
        vehicleType,
        serviceType,
        enabled: isVoiceAssistEnabledRef.current,
      });

      Notifications.scheduleNotificationAsync({
        identifier: `nobai-ride-${acceptedRideKey}-accepted`,
        content: {
          title: t('ride_accepted_title', 'Corrida Aceita! 🚗'),
          body: `${parsedDriver?.name || 'O motorista'} ${t('ride_accepted_msg', 'aceitou sua viagem e está a caminho.')}`,
          data: { rideId: acceptedRideKey, type: 'RIDE_ACCEPTED' },
          sound: 'default',
        },
        trigger: Platform.OS === 'android' ? { channelId: 'ride-updates' } : null,
      }).catch(() => {});
    };

    const handleDriverArrived = (data: any) => {
      if (!isMountedRef.current) return;
      const arrivedRideKey = String(data?.rideId || activeRideIdRef.current || 'current');
      const arrivedEventSig = `${arrivedRideKey}:arrived`;

      setRideStatus('arrived');
      if (data?.startOtp) setStartOtp(data.startOtp);
      if (activeRideIdRef.current) persistRideState(activeRideIdRef.current, 'arrived');

      if (notifiedLocalRideEventsRef.current.has(arrivedEventSig)) return;
      notifiedLocalRideEventsRef.current.add(arrivedEventSig);

      speakRideStatusUpdate('arrived', {
        startOtp: data?.startOtp || startOtp,
        enabled: isVoiceAssistEnabledRef.current,
      });

      Notifications.scheduleNotificationAsync({
        identifier: `nobai-ride-${arrivedRideKey}-arrived`,
        content: {
          title: t('driver_arrived_title', 'Motorista no Local! 📍'),
          body: t('driver_arrived_alert_msg', 'Seu motorista chegou ao ponto de partida e está te aguardando.'),
          data: { rideId: arrivedRideKey, type: 'DRIVER_ARRIVED' },
          sound: 'default',
        },
        trigger: Platform.OS === 'android' ? { channelId: 'ride-updates' } : null,
      }).catch(() => {});
    };

    const handleRideStarted = (data?: any) => {
      if (!isMountedRef.current) return;
      const startedRideKey = String(data?.rideId || activeRideIdRef.current || 'current');
      const startedEventSig = `${startedRideKey}:in_progress`;

      if (roadDurationRef.current && roadDurationRef.current > 0) {
        setDriverEta(Math.max(1, Math.round(roadDurationRef.current)));
      }
      setRideStatus('in_progress');
      if (!getVoiceRecordingLock()) {
        setIsChatVisible(false);
      }
      if (activeRideIdRef.current) persistRideState(activeRideIdRef.current, 'in_progress');

      if (notifiedLocalRideEventsRef.current.has(startedEventSig)) return;
      notifiedLocalRideEventsRef.current.add(startedEventSig);

      speakRideStatusUpdate('in_progress', {
        destination: dropoffAddress,
        vehicleType,
        serviceType,
        enabled: isVoiceAssistEnabledRef.current,
      });
    };

    const handleRideFinished = (data: any) => {
      if (!isMountedRef.current) return;
      const finishedId = String(data?.rideId || activeRideIdRef.current || '');
      if (finishedId) {
        setActiveRideId(finishedId);
        activeRideIdRef.current = finishedId;
        AsyncStorage.setItem('@bai245:last_notified_terminal_ride', finishedId).catch(() => {});
      }

      const finalPrice = Number(data?.fareXOF ?? data?.priceXof ?? data?.totalAmount ?? 0);
      if (finalPrice > 0) setEstimatedPrice(Math.round(finalPrice));
      const finalDist = Number(data?.distanceKm ?? 0);
      if (finalDist > 0) setEstimatedDistance(finalDist);

      setIsChatVisible(false);
      setRideStatus((prev) => {
        if (prev !== 'completed') {
          speakRideStatusUpdate('completed', {
            price: finalPrice > 0 ? Math.round(finalPrice) : (estimatedPrice || 0),
            enabled: isVoiceAssistEnabledRef.current,
          });
        }
        return 'completed';
      });
      setShowRatingModal(true);
      persistRideState(null, 'idle');
    };

    const handleRideCancelled = (data: any) => {
      if (!isMountedRef.current) return;

      const cancelledRideKey = String(data?.rideId || activeRideIdRef.current || 'current');
      const cancelledEventSig = `${cancelledRideKey}:cancelled`;
      if (notifiedLocalRideEventsRef.current.has(cancelledEventSig)) return;
      notifiedLocalRideEventsRef.current.add(cancelledEventSig);

      const isDriverCancel = data?.cancelledBy === 'DRIVER';
      const title = isDriverCancel ? t('warning_title', 'Aviso ⚠️') : t('cancelled_title', 'Cancelado');
      const body = isDriverCancel
        ? t('driver_cancelled_msg', 'O motorista cancelou a corrida. Por favor, solicite um novo veículo.')
        : (data?.appliedPenalty ? `${t('cancellation_fee', 'Taxa de cancelamento:')} ${data.penaltyAmount} XOF.` : t('ride_cancelled_msg', 'Sua corrida foi cancelada.'));

      Notifications.scheduleNotificationAsync({
        identifier: `nobai-ride-${cancelledRideKey}-cancelled`,
        content: {
          title,
          body,
          data: { rideId: cancelledRideKey, type: 'RIDE_CANCELLED' },
          sound: 'default',
        },
        trigger: Platform.OS === 'android' ? { channelId: 'ride-updates' } : null,
      }).catch(() => {});

      const cancelledId = data?.rideId || activeRideIdRef.current;
      if (cancelledId) {
        AsyncStorage.setItem('@bai245:last_notified_terminal_ride', String(cancelledId)).catch(() => {});
      }
      setIsChatVisible(false);
      speakRideStatusUpdate('cancelled', { enabled: isVoiceAssistEnabledRef.current });
      showTopNotice(title, body, [{ text: 'OK' }]);
      resetRideState();
    };

    const handleNoDriversFound = () => {
      if (!isMountedRef.current) return;
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

      const noDriverRideKey = String(activeRideIdRef.current || 'current');
      const noDriverEventSig = `${noDriverRideKey}:no_drivers`;
      if (!notifiedLocalRideEventsRef.current.has(noDriverEventSig)) {
        notifiedLocalRideEventsRef.current.add(noDriverEventSig);
        Notifications.scheduleNotificationAsync({
          identifier: `nobai-ride-${noDriverRideKey}-no-drivers`,
          content: {
            title: t('search_ended_title', 'Busca Encerrada'),
            body: t('no_drivers_found_msg', 'Nenhum motorista disponível próximo de si no momento. Caso tenha pago digitalmente, o estorno é automático.'),
            data: { rideId: noDriverRideKey, type: 'NO_DRIVERS_FOUND' },
            sound: 'default',
          },
          trigger: Platform.OS === 'android' ? { channelId: 'ride-updates' } : null,
        }).catch(() => {});
      }

      showTopNotice(
        t('no_response_title', 'Sem motoristas'),
        'Nenhum motorista disponível próximo de si no momento. Caso tenha pago digitalmente, o estorno é automático.'
      );

      resetRideState();
    };

    const handleAwaitingPayment = (data: any) => {
      if (!isMountedRef.current) return;
      const rId = data?.rideId || data?.ride?.id;
      if (rId) {
        setActiveRideId(rId);
        activeRideIdRef.current = rId;
      }
      setPendingPaymentInfo(data?.payment || null);
      if (data?.payment?.paymentUrl) {
        Linking.openURL(String(data.payment.paymentUrl)).catch(() => {});
      }
      setRideStatus('awaiting_payment');
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          showTopNotice(
            'Tempo de Pagamento Expirado',
            'O PIN de 4 dígitos não foi confirmado a tempo. Nenhuma cobrança foi concluída.'
          );
          resetRideState();
        }
      }, 180000);
    };

    const handlePaymentFailed = (data: any) => {
      if (!isMountedRef.current) return;
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      showTopNotice(
        'Pagamento Não Concluído',
        data?.message || 'O pagamento digital foi recusado ou expirado. Nenhuma corrida foi iniciada.'
      );
      resetRideState();
    };

    const handlePaymentRefundSuccess = (data: any) => {
      if (!isMountedRef.current) return;
      showTopNotice(
        'Estorno Concluído ✅',
        data?.message || 'O valor da sua corrida foi devolvido automaticamente para sua conta Mobile Money.'
      );
    };

    const handlePaymentConfirmed = (data: any) => {
      if (!isMountedRef.current) return;
      const rId = data?.rideId || activeRideIdRef.current;
      if (rId) {
        setActiveRideId(rId);
        activeRideIdRef.current = rId;
        persistRideState(rId, 'searching');
      }
      setPendingPaymentInfo(null);
      setRideStatus('searching');
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          showTopNotice(
            t('no_response_title', 'Sem resposta'),
            t('no_driver_accepted_msg', 'Nenhum motorista aceitou no momento. Seu pagamento será estornado automaticamente.')
          );
          if (activeRideIdRef.current && user?.id) {
            cancelRideByPassenger(activeRideIdRef.current, user.id, 'Sem motoristas disponíveis');
          }
          resetRideState();
        }
      }, 60000);
    };

    const handlePriceCalculated = (data: any) => {
      if (!isMountedRef.current || !data) return;
      if (data.rideId) {
        setActiveRideId(String(data.rideId));
        activeRideIdRef.current = String(data.rideId);
      }
      const syncedVal = Number(data.priceXof ?? data.fareXOF ?? data.estimatedPrice ?? data.price ?? 0);
      if (!isNaN(syncedVal) && syncedVal > 0) {
        if (data?.appliedRuleLabel) setTariffRuleBadge(data.appliedRuleLabel);
        setEstimatedPrice(Math.round(syncedVal));
        setAppliedCoupon(null);
      }
      const syncedKm = Number(data.distanceKm ?? data.distance ?? 0);
      if (!isNaN(syncedKm) && syncedKm > 0) {
        setEstimatedDistance(Number(syncedKm.toFixed(2)));
      }
    };

    const handleDriverPosition = (data: any) => {
      if (!isMountedRef.current || !data) return;
      const lat = Number(data.latitude ?? data.lat);
      const lng = Number(data.longitude ?? data.lng);

      if (!isNaN(lat) && !isNaN(lng)) {
        setDriverLocation({
          latitude: lat,
          longitude: lng,
          heading: typeof data.heading === 'number' ? data.heading : 0,
        });
      }

      const liveMinutes = Number(data.durationMinutes ?? data.durationMin ?? 0);
      if (Number.isFinite(liveMinutes) && liveMinutes > 0) {
        setDriverEta(Math.max(1, Math.round(liveMinutes)));
      }

      const syncedTripKm = Number(data.tripDistanceKm ?? 0);
      if (Number.isFinite(syncedTripKm) && syncedTripKm > 0) {
        setEstimatedDistance(Number(syncedTripKm.toFixed(2)));
      }

      if (Array.isArray(data.routeCoordinates) && data.routeCoordinates.length >= 2) {
        setRouteGeometry({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: data.routeCoordinates,
          },
        });
      }
    };

    // 🟢 OUVINTES DE SOCKET (COM SUPORTE MULTI-EVENTO PARA CHAT)
    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('passenger:state_recovered', handleStateRecovered);
    socket.on('driver:position', handleDriverPosition);
    const handleSocketRideError = (err: any) => {
      if (!isMountedRef.current) return;
      const msg = String(err?.message || err?.error || 'Não foi possível concluir a solicitação.');
      if (msg.includes('STATE_CONFLICT') || msg.includes('já foi cancelada') || msg.includes('já foi alterada')) {
        return;
      }
      setRideStatus((prev) => {
        if (prev === 'awaiting_payment' || prev === 'searching') {
          if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
          showTopNotice('Aviso Nobai245', msg);
          return 'idle';
        }
        return prev;
      });
    };

    socket.on('error', handleSocketRideError);
    socket.on('ride:no_drivers_found', handleNoDriversFound);
    socket.on('ride:awaiting_payment', handleAwaitingPayment);
    socket.on('payment:confirmed', handlePaymentConfirmed);
    socket.on('ride:searching', handlePaymentConfirmed);
    socket.on('payment:failed', handlePaymentFailed);
    socket.on('ride:payment_failed', handlePaymentFailed);
    socket.on('payment:refund_success', handlePaymentRefundSuccess);
    socket.on('ride:accepted', handleRideAccepted);
    socket.on('ride:radar_expanded', (data: any) => {
      if (!isMountedRef.current) return;
      if (data?.radiusKm) setRadarRadiusKm(Number(data.radiusKm));
      if (typeof data?.notifiedCount === 'number') setNotifiedDriversCount(data.notifiedCount);
      if (data?.stageTitle) setServerStageTitle(String(data.stageTitle));
      if (data?.stageSubtitle) setServerStageSubtitle(String(data.stageSubtitle));
    });
    const handleSharedGroupUpdated = (summary: any) => {
      if (!isMountedRef.current || !summary) return;
      setSharedSummary(summary);
    };
    socket.on('shared_group:updated', handleSharedGroupUpdated);
    socket.on('ride:arrived', handleDriverArrived);
    socket.on('ride:driver_arrived', handleDriverArrived);
    socket.on('ride:started', handleRideStarted);
    socket.on('ride:finished', handleRideFinished);
    socket.on('ride:completed', handleRideFinished);
    socket.on('ride:cancelled', handleRideCancelled);

    // 💬 OUVINTES DE CHAT GARANTIDOS (RECEIVE, MESSAGE E NEW_MESSAGE)
    socket.on('chat:receive_message', handleIncomingChatMessage);
    socket.on('chat:message', handleIncomingChatMessage);
    socket.on('chat:new_message', handleIncomingChatMessage);

    socket.on('ride:price_calculated', handlePriceCalculated);
    socket.on('ride:inaccessible_location', handleInaccessibleLocationAlert);

    const handleIncomingDriverCall = (data: any) => {
      if (!data?.rideId) return;
      setIsCallVisible((prevOpen) => {
        if (prevOpen) return prevOpen;
        setCallRideId(String(data.rideId));
        setCallDirection('incoming');
        setActiveCallLogId(data.callLogId || null);
        return true;
      });
    };
    socket.on('call:incoming', handleIncomingDriverCall);

    return () => {
      clearInterval(passengerRideWatchdog);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('passenger:state_recovered', handleStateRecovered);
      socket.off('driver:position', handleDriverPosition);
      socket.off('error', handleSocketRideError);
      socket.off('ride:awaiting_payment', handleAwaitingPayment);
      socket.off('payment:confirmed', handlePaymentConfirmed);
      socket.off('ride:searching', handlePaymentConfirmed);
      socket.off('payment:failed', handlePaymentFailed);
      socket.off('ride:payment_failed', handlePaymentFailed);
      socket.off('payment:refund_success', handlePaymentRefundSuccess);
      socket.off('ride:accepted', handleRideAccepted);
    socket.off('ride:radar_expanded');
      socket.off('shared_group:updated', handleSharedGroupUpdated);
      socket.off('ride:arrived', handleDriverArrived);
      socket.off('ride:driver_arrived', handleDriverArrived);
      socket.off('ride:started', handleRideStarted);
      socket.off('ride:finished', handleRideFinished);
      socket.off('ride:completed', handleRideFinished);
      socket.off('ride:cancelled', handleRideCancelled);

      // 💬 LIMPEZA DOS OUVINTES DE CHAT
      socket.off('chat:receive_message', handleIncomingChatMessage);
      socket.off('chat:message', handleIncomingChatMessage);
      socket.off('chat:new_message', handleIncomingChatMessage);

      socket.off('ride:no_drivers_found', handleNoDriversFound);
      socket.off('ride:price_calculated', handlePriceCalculated);
      socket.off('ride:inaccessible_location', handleInaccessibleLocationAlert);
      socket.off('call:incoming', handleIncomingDriverCall);

      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [
    user?.id,
    getCurrentLocationWithFallback,
    handleInaccessibleLocationAlert,
    handleIncomingChatMessage,
    resetRideState,
    syncPassengerActiveRide,
    fitMapBounds,
    t
  ]);

  const lastPassengerRouteCacheRef = useRef<{
    key: string;
    lat: number;
    lng: number;
    timestamp: number;
  } | null>(null);

  useEffect(() => {
    let origin = pickupCoords;
    let destination = dropoffCoords;
    let extra = extraStopCoords;

    if (rideStatus === 'accepted' && driverLocation) {
      origin = driverLocation;
      destination = pickupCoords;
      extra = null;
    } else if (rideStatus === 'in_progress' && driverLocation) {
      origin = driverLocation;
      destination = dropoffCoords;
      extra = extraStopCoords;
    }

    if (!origin || !destination) {
      lastPassengerRouteCacheRef.current = null;
      return;
    }

    const extraKey = extra ? `${extra.latitude.toFixed(4)},${extra.longitude.toFixed(4)}` : 'none';
    const routeKey = `${rideStatus}:${destination.latitude.toFixed(4)},${destination.longitude.toFixed(4)}:${extraKey}`;
    const now = Date.now();
    const prev = lastPassengerRouteCacheRef.current;

    const isSameKey = prev?.key === routeKey;
    const movedDeg = prev
      ? Math.hypot(origin.latitude - prev.lat, origin.longitude - prev.lng)
      : Infinity;
    const elapsedMs = prev ? now - prev.timestamp : Infinity;

    // 🛡️ ENTERPRISE ROUTE THROTTLE: Recalcula na API Mapbox apenas se mudar estado/destino,
    // ou após 20s se o veículo deslocou mais de ~65m (evita centenas de chamadas por corrida)
    if (!isSameKey || (elapsedMs >= 20000 && movedDeg >= 0.0006)) {
      lastPassengerRouteCacheRef.current = {
        key: routeKey,
        lat: origin.latitude,
        lng: origin.longitude,
        timestamp: now,
      };
      if (!isSameKey) {
        const fitPoints = extra ? [origin, destination, extra] : [origin, destination];
        fitMapBounds(fitPoints);
      }
      fetchMapboxRoute(origin, destination, extra);
    }
  }, [pickupCoords, dropoffCoords, extraStopCoords, driverLocation, rideStatus, fitMapBounds, fetchMapboxRoute]);

  const announcedNearingDestRideRef = useRef<string | null>(null);

  useEffect(() => {
    if (rideStatus !== 'in_progress' || !driverLocation || !dropoffCoords) return;
    if (!isVoiceAssistEnabledRef.current) return;

    const currentId = activeRideIdRef.current || activeRideId;
    if (!currentId || announcedNearingDestRideRef.current === currentId) return;

    const dLat = (dropoffCoords.latitude - driverLocation.latitude) * (Math.PI / 180);
    const dLng = (dropoffCoords.longitude - driverLocation.longitude) * (Math.PI / 180);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(driverLocation.latitude * (Math.PI / 180)) *
        Math.cos(dropoffCoords.latitude * (Math.PI / 180)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const distMeters = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    if (distMeters > 20 && distMeters <= 250) {
      announcedNearingDestRideRef.current = currentId;
      speakRideStatusUpdate('nearing_destination', { enabled: true });
    }
  }, [rideStatus, driverLocation, dropoffCoords, activeRideId]);

  useEffect(() => {
    if (route.params?.openChat) {
      setIsChatVisible(true);
      navigation.setParams({ openChat: undefined });
    }
  }, [route.params?.openChat, navigation]);

  useEffect(() => {
    const repeat = route.params?.repeatRide;
    if (!repeat) return;
    if (rideStatusRef.current === 'idle') {
      if (repeat.originAddress && typeof repeat.originLat === 'number' && typeof repeat.originLng === 'number') {
        setPickupAddress(repeat.originAddress);
        setPickupCoords({ latitude: repeat.originLat, longitude: repeat.originLng });
      }
      if (repeat.destinationAddress && typeof repeat.destinationLat === 'number' && typeof repeat.destinationLng === 'number') {
        setDropoffAddress(repeat.destinationAddress);
        setDropoffCoords({ latitude: repeat.destinationLat, longitude: repeat.destinationLng });
      }
    }
    navigation.setParams({ repeatRide: undefined });
  }, [route.params?.repeatRide, navigation]);

  useEffect(() => {
    if (rideStatus !== 'idle') return;
    if (pickupCoords && dropoffCoords) {
      setEstimatedPrice(null);
      calculateEstimate(pickupCoords, dropoffCoords, extraStopCoords);
    }
  }, [pickupCoords, dropoffCoords, extraStopCoords, serviceType, vehicleType, calculateEstimate, rideStatus]);

  useEffect(() => {
    const liveStatuses = ['searching', 'queued', 'accepted', 'arrived', 'in_progress'];
    if (!liveStatuses.includes(rideStatus)) {
      clearPassengerLiveRidePill();
      return;
    }
    if (rideStatus === 'searching') {
      ensureOverlayPermissionOnce();
    }
    updatePassengerLiveRidePill({
      rideId: activeRideId || 'searching',
      rideStatus,
      driverName: driverInfo?.name,
      driverPhoto: (driverInfo as any)?.photoUrl || (driverInfo as any)?.photo || (driverInfo as any)?.avatarUrl || (driverInfo as any)?.profilePhoto,
      licensePlate: driverInfo?.licensePlate,
      carModel: driverInfo?.carModel,
      carColor: driverInfo?.carColor,
      vehicleType: (driverInfo as any)?.vehicleType,
      destinationAddress: dropoffAddress,
      etaMinutes: driverEta,
      startOtp: startOtp || driverInfo?.startOtp,
      showFloatingPill: AppState.currentState !== 'active',
    });
  }, [activeRideId, rideStatus, driverInfo, driverEta, startOtp, dropoffAddress]);

  useEffect(() => {
    const activeRideStates = ['searching', 'accepted', 'arrived', 'in_progress'];
    const isRideActive = activeRideStates.includes(rideStatus);

    if (isRideActive) {
      activateKeepAwakeAsync('passenger_ride_tag').catch(() => {});
    } else {
      deactivateKeepAwake('passenger_ride_tag').catch(() => {});
    }

    return () => {
      deactivateKeepAwake('passenger_ride_tag').catch(() => {});
    };
  }, [rideStatus]);
  useEffect(() => { rideStatusRef.current = rideStatus; }, [rideStatus]);

  async function handleInitialRequestRide() {
    if (rideStatus !== 'idle') return;
    const currentPassengerWallet = Number((user as any)?.walletBalance ?? 0);
    if (!isLaunchPromoActive() && currentPassengerWallet < 0) {
      const debtValue = Math.abs(Math.round(currentPassengerWallet));
      showTopNotice(
        'Dívida Pendente de Cancelamento 💳',
        `Você possui um débito de ${debtValue.toLocaleString('pt-GW')} XOF referente a taxa de cancelamento. Recarregue sua carteira para quitar a dívida e voltar a pedir viagens.`,
        [
          { text: 'Depois', style: 'cancel' },
          { text: 'Quitar na Carteira', onPress: () => navigation.navigate('Wallet' as never) }
        ]
      );
      return;
    }
    const needsDropoff = serviceType !== 'aluguel';
    if (!pickupCoords || (needsDropoff && (!dropoffCoords || !dropoffAddress.trim())) || !user?.id) {
      showTopNotice(
        t('warning_title', 'Aviso ⚠️'),
        t('select_origin_destination_msg', 'Preencha obrigatoriamente o local de partida e o destino final.')
      );
      return;
    }

    // Verificacao rapida anti-GPS falso (max 1.5s para nunca travar o botao por 20-25s)
    try {
      const quickLoc =
        (await Promise.race<Location.LocationObject | null>([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ])) ||
        (await Location.getLastKnownPositionAsync({ maxAge: 120000 }).catch(() => null));

      const isMocked = Boolean(quickLoc?.mocked || (quickLoc?.coords as any)?.mocked);

      if (isMocked) {
        showTopNotice(
          "🚨 Localização Simulada Detectada",
          "Por motivos de segurança, não é possível solicitar corridas utilizando aplicativos de GPS falso.",
          [{ text: "Entendido" }]
        );
        return;
      }
    } catch (e) {
      console.warn('Erro ao verificar localização simulada:', e);
    }

    executeRideRequest();
  }

  function executeRideRequest() {
    const needsDropoff = serviceType !== 'aluguel';
    if (!user?.id || !pickupCoords || (needsDropoff && !dropoffCoords)) {
      showTopNotice(t('warning_title', 'Aviso ⚠️'), t('missing_data_msg', 'Preencha o local de partida e o destino final para continuar.'));
      return;
    }

    try {
      if (!socket.connected) connectPassengerSocket();

      const isDigital = paymentMethod === 'ORANGE_MONEY' || paymentMethod === 'MTN_MOMO';
      const fallbackPhone = String((user as any)?.paymentAccountNumber || (user as any)?.phone || '').replace(/\D/g, '');
      const cleanPayerPhone = (payerPhone.trim() || fallbackPhone).replace(/\D/g, '');

      if (isDigital) {
        const local9 = cleanPayerPhone.startsWith('245') ? cleanPayerPhone.slice(3) : cleanPayerPhone;
        if (local9.length !== 9) {
          showTopNotice('Número Inválido', 'Informe um número Mobile Money válido de 9 dígitos da Guiné-Bissau.');
          return;
        }
        if (paymentMethod === 'ORANGE_MONEY' && !local9.startsWith('95')) {
          showTopNotice('Operadora Incompatível', 'Números Orange Money começam com 95.');
          return;
        }
        if (paymentMethod === 'MTN_MOMO' && !local9.startsWith('96') && !local9.startsWith('97')) {
          showTopNotice('Operadora Incompatível', 'Números Telecel (antigo MTN) começam com 96 ou 97.');
          return;
        }
      }

      setRideStatus(isDigital ? 'awaiting_payment' : 'searching');

      const mappedServiceType = serviceType === 'viagem' ? 'RIDE' : serviceType === 'entrega' ? 'DELIVERY' : 'RENTAL';
      const mappedVehicleType =
        serviceType === 'aluguel' ? 'TOCA_TOCA' :
        vehicleType === 'particular' ? 'PARTICULAR' :
        vehicleType === 'moto-carro' ? 'MOTO_CARRO' :
        (vehicleType as string) === 'toca-toca' ? 'TOCA_TOCA' :
        vehicleType.toUpperCase();

      const regionLabel = RENTAL_PRICES[selectedRegion]?.label || selectedRegion;
      const isSharedEligibleReq =
        mappedServiceType === 'RIDE' &&
        Boolean(sharedPolicy?.enabled) &&
        normalizeCategoryForShared(mappedVehicleType) !== 'MOTO' &&
        Boolean(
          sharedPolicy?.allowedCategories?.some(
            (c) => normalizeCategoryForShared(c) === normalizeCategoryForShared(mappedVehicleType)
          )
        );
      const effectiveIsSharedReq = isSharedEligibleReq && isSharedRide;
      const effectiveSeatsReq = effectiveIsSharedReq
        ? Math.max(1, Math.min(sharedPolicy?.maxSeatsPerBooking || 2, seatsRequested))
        : 1;
      const finalPriceXof = estimatedPrice != null
        ? (effectiveIsSharedReq && sharedPolicy
            ? computeClientSharedPreview(estimatedPrice, effectiveSeatsReq, sharedPolicy.discountPercent).totalPriceXof
            : Math.round(Number(estimatedPrice)))
        : undefined;
      const finalDistanceKm = estimatedDistance != null ? Number(estimatedDistance.toFixed(2)) : undefined;
      const finalDurationMin = (roadDurationRef.current ?? driverEta) != null ? Number(roadDurationRef.current ?? driverEta) : undefined;
      const payload = {
        passengerId: user.id,
        passengerName: (user as any)?.name || user.fullName,
        passengerRating: Number((user as any)?.rating || user.ratingAverage || 5.0),
        pickupLat: pickupCoords.latitude,
        pickupLng: pickupCoords.longitude,
        originAddress: pickupAddress,
        destinationLat: dropoffCoords?.latitude || pickupCoords.latitude,
        destinationLng: dropoffCoords?.longitude || pickupCoords.longitude,
        destinationAddress: serviceType === 'aluguel' ? `Aluguel Toca-Toca (${regionLabel})` : dropoffAddress,
        pickupReferencePoint: pickupReferencePoint.trim(),
        extraStopReferencePoint: extraStopReferencePoint.trim(),
        dropoffReferencePoint: dropoffReferencePoint.trim(),
        referencePoint: pickupReferencePoint.trim(),
        serviceType: mappedServiceType,
        vehicleType: mappedVehicleType,
        paymentMethod,
        payerPhone: (paymentMethod === 'ORANGE_MONEY' || paymentMethod === 'MTN_MOMO')
          ? (payerPhone.trim() || (user as any)?.paymentAccountNumber || (user as any)?.phone || '')
          : undefined,
        guestName: isForAnotherPerson ? guestName : undefined,
        guestPhone: isForAnotherPerson ? guestPhone : undefined,
        recipientName: mappedServiceType === 'DELIVERY' && isForAnotherPerson ? guestName : undefined,
        deliveryNotes: mappedServiceType === 'DELIVERY' ? (dropoffReferencePoint.trim() || pickupReferencePoint.trim() || undefined) : undefined,
        requireStartPin,
        requireFinishPin: mappedServiceType === 'DELIVERY' ? requireFinishPin : false,

        estimatedPrice: finalPriceXof,
        priceXof: finalPriceXof,
        distanceKm: finalDistanceKm,
        durationMin: finalDurationMin,
        stops: (extraStopCoords?.latitude && extraStopCoords?.longitude) ? [
          {
            address: extraStopAddress || 'Parada Intermediária',
            referencePoint: extraStopReferencePoint.trim(),
            lat: extraStopCoords.latitude,
            lng: extraStopCoords.longitude,
            latitude: extraStopCoords.latitude,
            longitude: extraStopCoords.longitude,
            status: 'PENDING'
          }
        ] : [],
        extraStopLat: extraStopCoords?.latitude,
        extraStopLng: extraStopCoords?.longitude,
        extraStopAddress: extraStopAddress || undefined,
        couponCode: appliedCoupon?.code || undefined,
        useCorporateAccount: useCorporateAccount || undefined,
        isShared: effectiveIsSharedReq,
        seatsRequested: effectiveSeatsReq,
      };

      emitRequestRide(payload);

      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          showTopNotice(
            t('no_response_title', 'Sem resposta'),
            t('no_driver_accepted_msg', 'Nenhum motorista aceitou no momento. Tente novamente.')
          );
          resetRideState();
        }
      }, 60000);

    } catch (error) {
      showTopNotice(
        t('error_title', 'Erro'),
        t('server_error_msg', 'Ocorreu um problema ao comunicar com os servidores.')
      );
    }
  }

  const checkPenaltyApplicable = () => {
    if (!acceptedAt) return false;
    return (new Date().getTime() - acceptedAt.getTime()) > 2 * 60 * 1000;
  };

  const handleConfirmCancel = useCallback(async (reason: string) => {
  setShowCancelModal(false);

  if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

  const targetRideId = activeRideIdRef.current || activeRideId;
  if (targetRideId && user?.id) {
    setIsChatVisible(false);
    if (socket && socket.connected) {
      cancelRideByPassenger(targetRideId, user.id, reason);
    }

    try {
      await api.post('/passengers/rides/cancel', { rideId: targetRideId, reason });
      await AsyncStorage.setItem('@bai245:last_notified_terminal_ride', String(targetRideId)).catch(() => {});
    } catch (err: any) {
      const status = err?.response?.status;
      const errMsg = String(err?.response?.data?.error || err?.message || '');
      // Se o motorista já concluiu a corrida enquanto o app estava dessincronizado, sincroniza para exibir o recibo/avaliação
      if (status === 409 || errMsg.includes('concluída') || errMsg.includes('STATE_CONFLICT')) {
        await syncPassengerActiveRide(true);
        return;
      }
      await api.post('/rides/cancel', { rideId: targetRideId, reason }).catch(() => {});
      await AsyncStorage.setItem('@bai245:last_notified_terminal_ride', String(targetRideId)).catch(() => {});
    }
  }

  AsyncStorage.multiRemove([
    '@nobai245:active_ride_id',
    '@nobai245:active_ride_data',
    '@bai245:active_ride',
    STORAGE_RIDE_KEY
  ]).catch(() => {});

  // Executa o reset completo da tela
  handleFullCancelAndReset();
}, [activeRideId, user?.id, handleFullCancelAndReset, syncPassengerActiveRide]);

  const onMapRegionDidChange = useCallback(async (feature: any) => {
    setIsMapMoving(false);
    if (rideStatus !== 'idle' || bookingStep !== 'ADDRESS') return;
    if (isManualPickupRef.current) return;

    const coords = feature?.geometry?.coordinates;
    if (!coords || !Array.isArray(coords) || coords.length < 2) return;

    const [lng, lat] = coords;
    if (typeof lng !== 'number' || typeof lat !== 'number' || isNaN(lng) || isNaN(lat)) return;

    setPickupCoords({ latitude: lat, longitude: lng });

    const localName = findNearestLocalBairro(lat, lng);
    if (localName) {
      setPickupAddress(localName);
      return;
    }

    if (MAPBOX_ACCESS_TOKEN) {
      try {
        const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?language=pt&access_token=${MAPBOX_ACCESS_TOKEN}`;
        const res = await fetch(url);
        if (!res.ok) return;

        const data = await res.json();

        if (data?.features?.length > 0) {
          const placeName = data.features[0].place_name || '';
          const parts = placeName.split(',')
            .map((p: string) => p.trim())
            .filter((p: string) => p && !p.toLowerCase().includes('guiné'));
          const cleanAddress = parts.length > 0 ? parts.slice(0, 2).join(', ') : 'Bissau, Centro';
          setPickupAddress(cleanAddress);
        }
      } catch (err) {
        setPickupAddress('Bissau, Centro');
      }
    }
  }, [rideStatus, bookingStep]);

  const {
    rideCheckVisible,
    rideCheckReason,
    rideCheckSecondsLeft,
    confirmAllGood,
    requestImmediateHelp,
  } = useRideCheckGuard({
    role: 'PASSENGER',
    isActive: false,
    rideId: activeRideId,
    currentCoords: driverLocation || passengerLocation?.coords || null,
    routeCoords: (routeGeometry as any)?.geometry?.coordinates || null,
    onAutoEscalated: () => setShowSosModal(true),
  });

  const handleSubmitRating = useCallback((stars: number, tags: string[], comment: string, blockUser?: boolean) => {
    const targetRideId = activeRideIdRef.current || activeRideId;
    if (targetRideId && driverInfo?.id && user?.id) {
      const ratingPayload = {
        rideId: targetRideId,
        reviewerId: user.id,
        reviewerType: 'PASSENGER',
        receiverId: driverInfo.id,
        stars,
        tags,
        comment,
        blockUser: false
      };
      if (socket && socket.connected) {
        rateDriver(ratingPayload);
      } else {
        api.post('/passengers/rides/rate', ratingPayload)
          .catch(() => api.post('/rides/rate', ratingPayload).catch(() => {}));
      }
      AsyncStorage.setItem('@bai245:last_notified_terminal_ride', String(targetRideId)).catch(() => {});
    }
    setShowRatingModal(false);
    resetRideState();
  }, [activeRideId, driverInfo, user?.id, resetRideState]);

  const handleCallDriver = () => {
    if (!activeRideId) return;
    setCallRideId(String(activeRideId));
    setCallDirection('outgoing');
    setActiveCallLogId(null);
    setIsCallVisible(true);
  };

  const handleShareTrip = async () => {
    try {
      if (!driverInfo || !dropoffAddress || !activeRideId) {
        showTopNotice(
          t('warning_title', 'Aviso ⚠️'),
          t('wait_trip_data', 'Aguarde os dados da corrida carregarem para compartilhar.')
        );
        return;
      }

      const apiDomain = process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com';
      const baseUrl = apiDomain.replace(/\/api\/?$/, '').replace(/\/$/, '');
      const trackingUrl = `${baseUrl}/track/${activeRideId}`;

      const liveLat = driverLocation?.latitude ?? pickupCoords?.latitude ?? passengerLocation?.coords?.latitude;
      const liveLng = driverLocation?.longitude ?? pickupCoords?.longitude ?? passengerLocation?.coords?.longitude;
      const mapsPinLine = liveLat && liveLng ? `📌 *GPS Atual:* https://maps.google.com/?q=${liveLat},${liveLng}\n` : '';
      const otpShareLine = startOtp ? `🔐 *Código PIN de Embarque:* ${startOtp}\n` : '';

      const mensagem =
        `🚕 *Acompanhe minha viagem no Nô Bai 245!*\n\n` +
        `👤 *Motorista:* ${driverInfo.name || 'Motorista'}\n` +
        `🚘 *Veículo:* ${driverInfo.carModel || 'Veículo'} (${driverInfo.carColor || 'N/A'}) — Placa: *${driverInfo.licensePlate || 'N/A'}*\n` +
        otpShareLine +
        `📍 *Destino:* ${dropoffAddress}\n` +
        `${driverEta ? `⏳ *Previsão de Chegada:* ${driverEta} min\n` : ''}` +
        mapsPinLine + `\n` +
        `🌐 *Acompanhe ao vivo no mapa pelo navegador:*\n${trackingUrl}`;

      await Share.share({
        message: mensagem,
        title: 'Acompanhar Minha Viagem - Nô Bai 245'
      });
    } catch (error) {
      showTopNotice(
        t('error_title', 'Erro'),
        t('share_error_msg', 'Não foi possível abrir o menu de compartilhamento.')
      );
    }
  };

  function openSearchModal(type: 'pickup' | 'dropoff' | 'extraStop') {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    translateY.setValue(0);
    setSearchType(type);
    const initialText = type === 'pickup' ? '' : type === 'extraStop' ? extraStopAddress : dropoffAddress;
    setSearchQuery(initialText);
    if (initialText && initialText.trim().length > 0) {
      handleMapboxSearch(initialText);
    } else {
      setSearchResults([]);
    }
    setIsSearchModalVisible(true);
    setTimeout(() => {
      if (!isMountedRef.current) return;
      if (type === 'pickup') {
        pickupInputRef.current?.focus();
      } else if (type === 'dropoff') {
        dropoffInputRef.current?.focus();
      }
    }, 160);
  }

  const [showSosModal, setShowSosModal] = useState(false);
  useEffect(() => { clearPassengerLiveRidePill(); }, []); // boot-cleanup

  const handleSosPress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    setShowSosModal(true);
  };

  const safeCenterCoordinate = useMemo(() => {
    if (
      driverLocation?.latitude &&
      driverLocation?.longitude &&
      !isNaN(Number(driverLocation.latitude)) &&
      Number(driverLocation.latitude) !== 0
    ) {
      return [Number(driverLocation.longitude), Number(driverLocation.latitude)];
    }

    if (
      pickupCoords?.latitude &&
      pickupCoords?.longitude &&
      !isNaN(Number(pickupCoords.latitude)) &&
      Number(pickupCoords.latitude) !== 0
    ) {
      return [Number(pickupCoords.longitude), Number(pickupCoords.latitude)];
    }

    if (
      passengerLocation?.coords?.latitude &&
      passengerLocation?.coords?.longitude &&
      !isNaN(Number(passengerLocation.coords.latitude)) &&
      Number(passengerLocation.coords.latitude) !== 0
    ) {
      return [Number(passengerLocation.coords.longitude), Number(passengerLocation.coords.latitude)];
    }

    return [BISSAU_CENTER.longitude, BISSAU_CENTER.latitude];
  }, [driverLocation, pickupCoords, passengerLocation]);

  const hasActiveRestoredRide = rideStatus !== 'idle' && Boolean(activeRideId);

  /* SUB-BLOCO DE CÓDIGO DA HOME.TSX: RETORNO DA RENDERIZAÇÃO E MODAIS */

  if (false && !passengerLocation && !hasActiveRestoredRide && locationError) {
    return (
      <View style={[styles.loadingContainer, { paddingTop: Math.max(insets?.top || 0, 40), paddingBottom: Math.max(insets?.bottom || 0, 20) }]}>
        <StatusBar barStyle="light-content" backgroundColor="#0F172A" translucent />
        <MaterialCommunityIcons name="map-marker-radius" size={54} color="#EAB308" />
        <Text style={styles.loadingText}>{locationError || t('getting_location', 'Obtendo localização exata...')}</Text>
        <TouchableOpacity
          style={styles.retryLocationBtn}
          onPress={() => getCurrentLocationWithFallback(true)}
          activeOpacity={0.8}
        >
          <Text style={{ color: '#0F172A', fontWeight: 'bold' }}>{t('try_again', 'Tentar Novamente')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const activeOtpPin = String(startOtp || driverInfo?.startOtp || '');
  const activeFinishOtpPin = String(finishOtp || '');
  const topHeaderInset = Math.max((insets?.top || 0) + 12, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 12 : 20);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* 1. HEADER FLUTUANTE COM VIDRO FOSCO (GLASSMORPHISM) */}
      <View style={[styles.floatingHeader, { top: topHeaderInset }]}>
        <BlurView intensity={75} tint="dark" style={styles.headerBlurWrapper}>
          <View style={styles.headerContent}>

            {/* 🟢 VOLTAR (SE ESTIVER ESCOLHENDO VEÍCULO OU PAGAMENTO) OU PERFIL DO PASSAGEIRO */}
            {(bookingStep === 'SERVICE_AND_PRICE' || bookingStep === 'PAYMENT') ? (
              <TouchableOpacity
                style={styles.backButton}
                onPress={() => {
                  if (bookingStep === 'SERVICE_AND_PRICE' || bookingStep === 'PAYMENT') {
                    handleFullCancelAndReset();
                  } else if (navigation.canGoBack()) {
                    navigation.goBack();
                  }
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="arrow-back" size={24} color="#FFF" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.headerUserInfo}
                activeOpacity={0.8}
                onPress={() => navigation.navigate('Profile')}
              >
                <View style={{ position: 'relative' }}>
                  <View style={styles.avatarPlaceholder}>
                    {user?.profilePicture ? (
                      <Image
                        source={{ uri: formatPhotoUrl(user.profilePicture) }}
                        style={{ width: '100%', height: '100%', borderRadius: 50 }}
                      />
                    ) : (
                      <Ionicons name="person" size={18} color="#0F172A" />
                    )}
                  </View>
                  <View style={{
                    position: 'absolute',
                    bottom: -1,
                    right: -1,
                    width: 11,
                    height: 11,
                    borderRadius: 6,
                    backgroundColor: '#10B981',
                    borderWidth: 2,
                    borderColor: '#0F172A',
                  }} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  {(() => {
                    const hr = new Date().getHours();
                    const timeGreeting = hr < 12 ? 'Bom dia' : hr < 18 ? 'Boa tarde' : 'Boa noite';
                    const firstName = user?.fullName ? user.fullName.split(' ')[0] : t('passenger', 'Passageiro');
                    return (
                      <Text style={styles.greetingText} numberOfLines={1} ellipsizeMode="tail">
                        {timeGreeting}, {firstName}
                      </Text>
                    );
                  })()}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 }}>
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981' }} />
                    <Text style={{ color: '#EAB308', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 }}>
                      NOBAI245 • BISSAU
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.voiceToggleHeaderBtn,
                isVoiceAssistEnabled
                  ? {
                      backgroundColor: '#FACC15',
                      borderColor: '#CA8A04',
                      borderTopColor: 'rgba(254, 249, 195, 0.95)',
                      borderBottomWidth: 2,
                      borderBottomColor: '#CA8A04',
                      shadowColor: '#EAB308',
                      shadowOpacity: 0.52,
                    }
                  : {
                      backgroundColor: '#162238',
                      borderColor: 'rgba(148, 163, 184, 0.26)',
                      borderTopColor: 'rgba(248, 250, 252, 0.22)',
                    },
              ]}
              onPress={toggleVoiceAssist}
              activeOpacity={0.8}
            >
              <Ionicons
                name={isVoiceAssistEnabled ? "volume-high" : "volume-mute"}
                size={18}
                color={isVoiceAssistEnabled ? "#0F172A" : "#94A3B8"}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.langHeaderBtn}
              onPress={() => setLangModalVisible(true)}
              activeOpacity={0.8}
            >
              <Text style={styles.langHeaderBtnText}>{i18n.language?.toUpperCase() || 'PT'}</Text>
            </TouchableOpacity>

            <NotificationBellButton onPress={() => navigation.navigate('Notifications')} style={{ width: 34, height: 34, borderRadius: 17, marginRight: 2 }} />

            <TouchableOpacity style={styles.menuIcon} activeOpacity={0.7} onPress={() => setIsMenuVisible(true)}>
              <Ionicons name="menu" size={22} color="#EAB308" />
            </TouchableOpacity>
          </View>
        </BlurView>
      </View>

      {topNotice && (
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => setTopNotice(null)}
          style={{
            position: 'absolute',
            top: Math.max(insets.top + 66, 92),
            left: 16,
            right: 16,
            zIndex: 45,
            backgroundColor: 'rgba(8, 15, 29, 0.96)',
            borderColor: 'rgba(250, 204, 21, 0.52)',
            borderTopColor: 'rgba(254, 249, 195, 0.65)',
            borderWidth: 1.2,
            borderRadius: 16,
            paddingHorizontal: 14,
            paddingVertical: 11,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 8 },
            shadowOpacity: 0.58,
            shadowRadius: 16,
            elevation: 12,
          }}
        >
          <Ionicons name="information-circle" size={20} color="#EAB308" />
          <View style={{ flex: 1 }}>
            {!!topNotice.title && (
              <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '800' }} numberOfLines={1}>
                {topNotice.title}
              </Text>
            )}
            {!!topNotice.message && (
              <Text style={{ color: '#CBD5E1', fontSize: 12, fontWeight: '500', marginTop: 1 }} numberOfLines={2}>
                {topNotice.message}
              </Text>
            )}
          </View>
          <Ionicons name="close" size={16} color="#94A3B8" />
        </TouchableOpacity>
      )}

      {/* 2. MAPA DE NAVEGAÇÃO MAPBOX */}
      <Mapbox.MapView
        style={StyleSheet.absoluteFill}
        styleURL={'mapbox://styles/mapbox/dark-v11'}
        scaleBarEnabled={false}
        logoEnabled={false}
        attributionEnabled={false}
        onCameraChanged={(e: any) => {
          const camHeading = Number(e?.properties?.heading);
          if (!isNaN(camHeading)) {
            const rounded = Math.round(((camHeading % 360) + 360) % 360);
            setMapCameraHeading((prev) => (Math.abs(prev - rounded) >= 2 ? rounded : prev));
          }
          if (e.gestures.isGestureActive) {
            setIsMapMoving(true);
            isManualPickupRef.current = false;
          }
        }}
        onMapIdle={onMapRegionDidChange}
      >
        <Mapbox.Camera
          ref={cameraRef}
          zoomLevel={14}
          centerCoordinate={safeCenterCoordinate}
          animationMode="flyTo"
          animationDuration={1000}
        />

        {/* ROTA MAPBOX SEMPRE MONTADA NO ANDROID E APARADA ATRÁS DO VEÍCULO */}
        {(() => {
          const rawCoords = routeGeometry?.type === 'Feature' ? routeGeometry?.geometry?.coordinates : null;
          const isTripActive = ['accepted', 'arrived', 'in_progress'].includes(rideStatus);
          const aligned =
            Array.isArray(rawCoords) &&
            rawCoords.length >= 2 &&
            isTripActive &&
            driverLocation?.latitude &&
            driverLocation?.longitude
              ? alignPassengerVehicleToRoute(
                  Number(interpolatedCoords[0]),
                  Number(interpolatedCoords[1]),
                  smoothDriverHeading || 0,
                  rawCoords
                )
              : null;
          const activeCoords =
            aligned?.trimmedCoords && aligned.trimmedCoords.length >= 2
              ? aligned.trimmedCoords
              : Array.isArray(rawCoords) && rawCoords.length >= 2
              ? rawCoords
              : null;
          const hasValidRoute = Array.isArray(activeCoords) && activeCoords.length >= 2;
          const shapePayload: any = hasValidRoute
            ? {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: activeCoords },
              }
            : {
                type: 'FeatureCollection',
                features: [],
              };

          return (
            <Mapbox.ShapeSource id="routeSource" shape={shapePayload}>
              <Mapbox.LineLayer
                id="routeLineCasing"
                style={{
                  visibility: hasValidRoute ? 'visible' : 'none',
                  lineColor: '#0F172A',
                  lineWidth: 8,
                  lineOpacity: 0.85,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <Mapbox.LineLayer
                id="routeLine"
                aboveLayerID="routeLineCasing"
                style={{
                  visibility: hasValidRoute ? 'visible' : 'none',
                  lineColor: rideStatus === 'in_progress' ? '#3B82F6' : '#EAB308',
                  lineWidth: 5,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </Mapbox.ShapeSource>
          );
        })()}

        {/* 📡 ONDAS DE RADAR */}
        {rideStatus === 'searching' && pickupCoords?.latitude != null && pickupCoords?.longitude != null && (
          <Mapbox.PointAnnotation
            id="searchingRadarMarker"
            coordinate={[Number(pickupCoords.longitude), Number(pickupCoords.latitude)]}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={{ width: 160, height: 160, justifyContent: 'center', alignItems: 'center' }}>
              <Animated.View
                style={[
                  styles.radarWaveCircle,
                  { transform: [{ scale: radarScale1 }], opacity: radarOpacity1 }
                ]}
              />
              <Animated.View
                style={[
                  styles.radarWaveCircle,
                  { transform: [{ scale: radarScale2 }], opacity: radarOpacity2 }
                ]}
              />
              <View style={styles.radarCenterPin}>
                <Ionicons name="location" size={22} color="#EAB308" />
              </View>
            </View>
          </Mapbox.PointAnnotation>
        )}

        {/* 🚗 MOTORISTAS ONLINE PRÓXIMOS */}
        {nearbyDrivers && nearbyDrivers
          .filter((driver: any) => driver.lat && driver.lng && Number(driver.lat) !== 0 && Number(driver.lng) !== 0 && String(driver.id) !== String(driverInfo?.id || ''))
          .map((driver: any) => (
            <Mapbox.MarkerView
              key={`online-driver-${driver.id}`}
              coordinate={[Number(driver.lng), Number(driver.lat)]}
              anchor={{ x: 0.5, y: 0.5 }}
              allowOverlap={true}
            >
              <View pointerEvents="none" style={styles.driverMarkerWrapper}>
                <View style={{ transform: [{ rotate: `${Math.round((((Number(driver.heading) || 0) - mapCameraHeading) % 360 + 360) % 360)}deg` }] }}>
                  <Image
                    source={getVehicleTopDownIconAsset(driver.vehicleType, driver.carColor || (driver as any).vehicleColor)}
                    style={styles.driverMarkerImage}
                    fadeDuration={0}
                    resizeMode="contain"
                  />
                </View>
              </View>
            </Mapbox.MarkerView>
          ))}

        {/* 📍 PONTO DE EMBARQUE */}
        {pickupCoords?.latitude != null && pickupCoords?.longitude != null && !isNaN(Number(pickupCoords.longitude)) && Number(pickupCoords.latitude) !== 0 && (
          <Mapbox.PointAnnotation
            id="pickupPoint"
            coordinate={[Number(pickupCoords.longitude), Number(pickupCoords.latitude)]}
          >
            <View style={styles.pickupMarker}>
              <Ionicons name="pin" size={22} color="#EAB308" />
            </View>
          </Mapbox.PointAnnotation>
        )}

        {/* 🔵 PARADA EXTRA */}
        {extraStopCoords?.latitude != null && extraStopCoords?.longitude != null && !isNaN(Number(extraStopCoords.longitude)) && Number(extraStopCoords.latitude) !== 0 && (
          <Mapbox.PointAnnotation
            id="extraStopMarker"
            coordinate={[Number(extraStopCoords.longitude), Number(extraStopCoords.latitude)]}
          >
            <View style={[styles.carMarker, { backgroundColor: '#3B82F6', borderColor: '#FFF', borderWidth: 2 }]}>
              <Ionicons name="location" size={16} color="#FFF" />
            </View>
          </Mapbox.PointAnnotation>
        )}

        {/* 🚩 DESTINO FINAL */}
        {dropoffCoords?.latitude != null && dropoffCoords?.longitude != null && !isNaN(Number(dropoffCoords.longitude)) && Number(dropoffCoords.latitude) !== 0 && (
          <Mapbox.PointAnnotation
            id="dropoffMarker"
            coordinate={[Number(dropoffCoords.longitude), Number(dropoffCoords.latitude)]}
          >
            <View style={[styles.carMarker, { backgroundColor: '#0F172A' }]}>
              <Ionicons name="flag" size={16} color="#FFF" />
            </View>
          </Mapbox.PointAnnotation>
        )}

        {/* 🏎️ MOTORISTA EM MOVIMENTO (CENTRALIZADO NO EIXO DA ROTA E ANTI-INVERSÃO) */}
        {driverLocation?.latitude != null && driverLocation?.longitude != null && !isNaN(Number(driverLocation.longitude)) && Number(driverLocation.latitude) !== 0 && (() => {
          const rawCoords = routeGeometry?.type === 'Feature' ? routeGeometry?.geometry?.coordinates : null;
          const isTripActive = ['accepted', 'arrived', 'in_progress'].includes(rideStatus);
          const aligned = isTripActive
            ? alignPassengerVehicleToRoute(
                Number(interpolatedCoords[0]),
                Number(interpolatedCoords[1]),
                smoothDriverHeading || 0,
                rawCoords
              )
            : null;
          const markerCoord: [number, number] =
            aligned && aligned.isOnRoute
              ? [aligned.lng, aligned.lat]
              : [Number(interpolatedCoords[0]), Number(interpolatedCoords[1])];
          const worldHeading =
            aligned && aligned.isOnRoute ? aligned.bearing : (smoothDriverHeading || 0);
          const screenRelativeRotation = Math.round((((worldHeading - mapCameraHeading) % 360) + 360) % 360);

          return (
            <>
              <Mapbox.MarkerView
                key="driverMarker"
                coordinate={markerCoord}
                anchor={{ x: 0.5, y: 0.5 }}
                allowOverlap={true}
              >
                <View pointerEvents="none" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: [{ rotate: `${screenRelativeRotation}deg` }],
                    }}
                  >
                    <Image
                      source={getVehicleTopDownIconAsset(
                        driverInfo?.vehicleType || vehicleType,
                        driverInfo?.carColor
                      )}
                      style={{ width: 38, height: 38, backgroundColor: 'transparent' }}
                      fadeDuration={0}
                      resizeMode="contain"
                    />
                  </View>
                </View>
              </Mapbox.MarkerView>

              {driverEta !== null && driverEta > 0 && isTripActive && (
                <Mapbox.PointAnnotation
                  key="driverEtaMarker"
                  id="driverEtaMarker"
                  coordinate={markerCoord}
                  anchor={{ x: 0.5, y: 2.1 }}
                >
                  <View style={styles.driverEtaBubble}>
                    <Ionicons name="time" size={10} color="#0F172A" style={{ marginRight: 3 }} />
                    <Text style={styles.driverEtaText}>{driverEta} min</Text>
                  </View>
                </Mapbox.PointAnnotation>
              )}
            </>
          );
        })()}
      </Mapbox.MapView>

      {/* PINO CENTRAL FLUTUANTE */}
      {rideStatus === 'idle' && bookingStep === 'ADDRESS' && (
        <View style={styles.centerPinContainer} pointerEvents="none">
          <Animated.View style={[styles.centerPin, isMapMoving && { transform: [{ translateY: -10 }] }]}>
            <Ionicons name="location" size={36} color="#EAB308" />
          </Animated.View>
          <View style={styles.pinShadow} />
        </View>
      )}

      {/* 🛡️ CENTRAL DE SEGURANÇA FLUTUANTE */}
      {['accepted', 'arrived', 'in_progress'].includes(rideStatus) && (
        <TouchableOpacity
          style={[styles.floatingSafetyShieldBtn, { bottom: Math.max((insets?.bottom || 0) + 315, 325) }]}
          activeOpacity={0.85}
          onPress={handleSosPress}
        >
          <Ionicons name="shield-checkmark" size={20} color="#EF4444" />
        </TouchableOpacity>
      )}

      {/* BOTÃO RECENTRALIZAR */}
      <TouchableOpacity
        style={[styles.recenterButton, { bottom: Math.max((insets?.bottom || 0) + 260, 270) }]}
        activeOpacity={0.85}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          if (cameraRef.current) {
            cameraRef.current.setCamera({
              centerCoordinate: safeCenterCoordinate,
              zoomLevel: 15,
              animationDuration: 800,
            });
          }
        }}
      >
        <Ionicons name="locate" size={22} color="#EAB308" />
      </TouchableOpacity>

      {/* ATALHOS FAVORITOS */}
      {rideStatus === 'idle' && bookingStep === 'ADDRESS' && (
        <View style={[styles.favoritesContainer, { top: topHeaderInset + 68 }]}>
          <TouchableOpacity style={styles.favoriteButton} activeOpacity={0.8} onPress={() => handleFavoritePress('home')}>
            <View style={styles.favoriteIconBg}>
              <Ionicons name="home" size={14} color="#0F172A" />
            </View>
            <Text style={styles.favoriteText} numberOfLines={1}>
              {homeLocation ? homeLocation.address : t('save_home', 'Salvar Casa')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.favoriteButton} activeOpacity={0.8} onPress={() => handleFavoritePress('work')}>
            <View style={styles.favoriteIconBg}>
              <Ionicons name="briefcase" size={14} color="#0F172A" />
            </View>
            <Text style={styles.favoriteText} numberOfLines={1}>
              {workLocation ? workLocation.address : t('save_work', 'Salvar Trabalho')}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* BADGE DE SEGURANÇA NOTURNO */}
      {isSheetCollapsed && isNightTimeForPin() && Boolean(activeOtpPin) && ['accepted', 'arrived'].includes(rideStatus) && (
        <View style={[styles.pinSecurityBadge, { top: topHeaderInset + 68 }]}>
          <Ionicons name="shield-checkmark" size={20} color="#EAB308" />
          <View style={styles.pinSecurityTextContainer}>
            <Text style={styles.pinSecurityTitle}>{t('boarding_pin_title', 'PIN DE EMBARQUE')}</Text>
            <Text style={styles.pinSecuritySub}>{t('tell_pin_to_driver_msg', 'Fale este código ao motorista para iniciar a corrida')}</Text>
          </View>
          <View style={styles.pinCodeBox}>
            <Text style={styles.pinCodeText}>{activeOtpPin}</Text>
          </View>
        </View>
      )}

      {/* 3. PAINEL SLIDING BOTTOM SHEET TRANSLÚCIDO */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.bottomSheetWrapper}
        pointerEvents="box-none"
      >
        <Animated.View
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 140) {
              sheetHeightRef.current = h;
              if (isSheetCollapsedRef.current) {
                const updatedMax = getMaxSheetCollapse();
                sheetOffsetRef.current = updatedMax;
                translateY.setValue(updatedMax);
              }
            }
          }}
          style={[
            styles.bottomSheet,
            {
              transform: [{ translateY }],
              maxHeight: Dimensions.get('window').height * (['accepted', 'arrived', 'in_progress'].includes(rideStatus) ? 0.80 : 0.68),
              paddingBottom: Math.max(insets?.bottom || 0, Platform.OS === 'android' ? 48 : 16)
            }
          ]}
        >
          <View style={styles.dragHandlerArea} {...panResponder.panHandlers}>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => animateSheetTo(!isSheetCollapsedRef.current)}
              style={{ alignItems: 'center', paddingVertical: 2, paddingHorizontal: 24 }}
            >
              <View style={styles.dragIndicator} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
                <View style={{ width: 16, height: 3, borderRadius: 2, backgroundColor: '#CE1126' }} />
                <View style={{ width: 22, height: 3, borderRadius: 2, backgroundColor: '#FCD116' }} />
                <View style={{ width: 16, height: 3, borderRadius: 2, backgroundColor: '#009E49' }} />
              </View>
              {['accepted', 'arrived', 'in_progress'].includes(rideStatus) && (
                <Text style={{ color: '#94A3B8', fontSize: 10, fontWeight: '700', marginTop: 4, letterSpacing: 0.4 }}>
                  {isSheetCollapsed ? '▲ Arraste ou toque para ver detalhes' : '▼ Deslize para baixo para ver o mapa'}
                </Text>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, paddingBottom: 22 }}
          >
            {/* CONFIGURAÇÃO DE ROTA (APENAS QUANDO LIVRE) */}
            {rideStatus === 'idle' && bookingStep === 'ADDRESS' && (
              <View style={{ width: '100%', paddingTop: 2 }}>
                {/* BARRA EXECUTIVA SUPERIOR DO PAINEL */}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                  <View>
                    <Text style={[styles.sheetTitle, { marginBottom: 2 }]}>{t('where_to', 'Para onde vamos?')}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981' }} />
                      <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '600' }}>
                        GPS de alta precisão ativo
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: 'rgba(234, 179, 8, 0.14)',
                      borderWidth: 1,
                      borderColor: 'rgba(234, 179, 8, 0.45)',
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 20,
                      gap: 5,
                    }}
                    onPress={() => setIsGuestModalVisible(true)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="person" size={12} color="#FACC15" />
                    <Text style={{ color: '#FACC15', fontSize: 11, fontWeight: '800' }} numberOfLines={1}>
                      {isForAnotherPerson ? (guestName || 'Outra Pessoa') : t('for_me', 'Para mim')}
                    </Text>
                    <Ionicons name="chevron-down" size={12} color="#FACC15" />
                  </TouchableOpacity>
                </View>

                {/* CARTÃO CONECTADO DE ORIGEM E DESTINO */}
                <View style={{
                  backgroundColor: '#0D1526',
                  borderRadius: 20,
                  padding: 13,
                  borderWidth: 1.2,
                  borderColor: 'rgba(148, 163, 184, 0.22)',
                  borderTopColor: 'rgba(248, 250, 252, 0.18)',
                  marginBottom: 12,
                  shadowColor: '#000000',
                  shadowOffset: { width: 0, height: 8 },
                  shadowOpacity: 0.55,
                  shadowRadius: 16,
                  elevation: 8,
                }}>
                  {/* EMBARQUE */}
                  <View style={{ marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                      <Text style={{ color: '#FACC15', fontSize: 10, fontWeight: '800', letterSpacing: 0.7 }}>
                        PONTO DE PARTIDA
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                          isManualPickupRef.current = false;
                          getCurrentLocationWithFallback(true);
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: 'rgba(250, 204, 21, 0.14)',
                          borderWidth: 1,
                          borderColor: 'rgba(250, 204, 21, 0.36)',
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 999,
                          gap: 4,
                          shadowColor: '#EAB308',
                          shadowOffset: { width: 0, height: 2 },
                          shadowOpacity: 0.25,
                          shadowRadius: 5,
                          elevation: 3,
                        }}
                        activeOpacity={0.75}
                      >
                        <Ionicons name="locate" size={11} color="#FACC15" />
                        <Text style={{ color: '#FACC15', fontSize: 10, fontWeight: '800' }}>{t('update_gps', 'Atualizar GPS')}</Text>
                      </TouchableOpacity>
                    </View>

                    <TouchableOpacity
                      style={[styles.mainSearchInput, { backgroundColor: '#131E33', borderWidth: 1.2, borderColor: 'rgba(250, 204, 21, 0.48)', borderTopColor: 'rgba(254, 249, 195, 0.42)', shadowColor: '#000000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 8, elevation: 4 }]}
                      activeOpacity={0.8}
                      onPress={() => openSearchModal('pickup')}
                    >
                      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(234, 179, 8, 0.16)', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                        <Ionicons name="radio-button-on" size={15} color="#EAB308" />
                      </View>
                      <Text
                        style={[styles.mainSearchText, !pickupAddress && { color: '#94A3B8' }]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {pickupAddress || t('pickup_location', 'Definir local de partida...')}
                      </Text>
                      <Ionicons name="create-outline" size={16} color="#94A3B8" style={{ marginLeft: 6 }} />
                    </TouchableOpacity>

                    <View style={styles.referenceInputContainer}>
                      <Ionicons name="compass-outline" size={15} color="#EAB308" style={{ marginRight: 8 }} />
                      <TextInput
                        style={styles.referenceTextInput}
                        placeholder={t('ref_pickup_ph', 'Ponto de ref. (ex: Farmácia)')}
                        placeholderTextColor="#64748B"
                        value={pickupReferencePoint}
                        onChangeText={(val) => setPickupReferencePoint(val)}
                        maxLength={80}
                      />
                    </View>
                  </View>

                  {/* PARADA EXTRA */}
                  {showExtraStop && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                      <TouchableOpacity
                        style={[styles.mainSearchInput, { flex: 1, backgroundColor: '#162238', borderColor: 'rgba(56, 189, 248, 0.5)', marginBottom: 0 }]}
                        activeOpacity={0.8}
                        onPress={() => openSearchModal('extraStop')}
                      >
                        <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(59, 130, 246, 0.18)', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                          <Ionicons name="location-sharp" size={15} color="#60A5FA" />
                        </View>
                        <Text style={styles.mainSearchText} numberOfLines={1} ellipsizeMode="tail">
                          {extraStopAddress || 'Adicionar Parada Intermediária...'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={{ padding: 11, marginLeft: 8, backgroundColor: 'rgba(239,68,68,0.16)', borderRadius: 12, borderWidth: 1, borderColor: 'rgba(239,68,68,0.35)' }}
                        onPress={() => {
                          setShowExtraStop(false);
                          setExtraStopAddress('');
                          setExtraStopCoords(null);
                        }}
                      >
                        <Ionicons name="trash-outline" size={18} color="#F87171" />
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* DESTINO */}
                  <View>
                    <Text style={{ color: '#F87171', fontSize: 10, fontWeight: '800', letterSpacing: 0.7, marginBottom: 5 }}>
                      DESTINO FINAL
                    </Text>
                    <TouchableOpacity
                      style={[
                        styles.mainSearchInput,
                        {
                          backgroundColor: 'rgba(15, 23, 42, 0.9)',
                          borderColor: dropoffAddress ? 'rgba(239, 68, 68, 0.45)' : 'rgba(234, 179, 8, 0.45)',
                        }
                      ]}
                      activeOpacity={0.8}
                      onPress={() => openSearchModal('dropoff')}
                    >
                      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(239, 68, 68, 0.16)', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                        <Ionicons name="flag" size={15} color="#EF4444" />
                      </View>
                      <Text
                        style={[styles.mainSearchText, !dropoffAddress && { color: '#CBD5E1', fontWeight: '700' }]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {dropoffAddress || t('enter_destination_placeholder', 'Para onde você vai?')}
                      </Text>
                      <Ionicons name="search" size={16} color="#EAB308" style={{ marginLeft: 6 }} />
                    </TouchableOpacity>

                    {Boolean(dropoffAddress) && (
                      <View style={styles.referenceInputContainer}>
                        <Ionicons name="compass-outline" size={15} color="#F87171" style={{ marginRight: 8 }} />
                        <TextInput
                          style={styles.referenceTextInput}
                          placeholder={t('ref_dest_ph', 'Ref. Destino (opcional: ex: Em frente ao Mercado)')}
                          placeholderTextColor="#64748B"
                          value={dropoffReferencePoint}
                          onChangeText={(val) => setDropoffReferencePoint(val)}
                          maxLength={80}
                        />
                      </View>
                    )}
                  </View>
                </View>

                                {/* GRADE DE SERVIÇOS 3D ESTILO UBER "OPÇÕES" */}
                <View style={{ marginBottom: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <Text style={{ color: '#F8FAFC', fontSize: 13.5, fontWeight: '900', letterSpacing: 0.2 }}>
                      Opções Nô Bai 245
                    </Text>
                    <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '700' }}>
                      Vá para onde quiser
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => {
                        setServiceType('viagem');
                        setVehicleType('particular');
                        openSearchModal('dropoff');
                      }}
                      style={{
                        flex: 1,
                        backgroundColor: '#111A2E',
                        borderRadius: 18,
                        paddingVertical: 11,
                        paddingHorizontal: 6,
                        alignItems: 'center',
                        borderWidth: 1.2,
                        borderColor: serviceType === 'viagem' && vehicleType === 'particular' ? 'rgba(250, 204, 21, 0.72)' : 'rgba(148, 163, 184, 0.20)',
                        borderTopColor: serviceType === 'viagem' && vehicleType === 'particular' ? 'rgba(254, 249, 195, 0.88)' : 'rgba(248, 250, 252, 0.22)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: serviceType === 'viagem' && vehicleType === 'particular' ? '#CA8A04' : 'rgba(2, 6, 23, 0.75)',
                        shadowColor: serviceType === 'viagem' && vehicleType === 'particular' ? '#EAB308' : '#000000',
                        shadowOffset: { width: 0, height: 5 },
                        shadowOpacity: serviceType === 'viagem' && vehicleType === 'particular' ? 0.35 : 0.48,
                        shadowRadius: 10,
                        elevation: 6,
                      }}
                    >
                      <Illustration3D type="car" size={44} />
                      <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '800', marginTop: 4 }}>Viagem</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => {
                        setServiceType('viagem');
                        setVehicleType('moto');
                        openSearchModal('dropoff');
                      }}
                      style={{
                        flex: 1,
                        backgroundColor: '#111A2E',
                        borderRadius: 18,
                        paddingVertical: 11,
                        paddingHorizontal: 6,
                        alignItems: 'center',
                        borderWidth: 1.2,
                        borderColor: vehicleType === 'moto' ? 'rgba(250, 204, 21, 0.72)' : 'rgba(148, 163, 184, 0.20)',
                        borderTopColor: vehicleType === 'moto' ? 'rgba(254, 249, 195, 0.88)' : 'rgba(248, 250, 252, 0.22)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: vehicleType === 'moto' ? '#CA8A04' : 'rgba(2, 6, 23, 0.75)',
                        shadowColor: vehicleType === 'moto' ? '#EAB308' : '#000000',
                        shadowOffset: { width: 0, height: 5 },
                        shadowOpacity: vehicleType === 'moto' ? 0.35 : 0.48,
                        shadowRadius: 10,
                        elevation: 6,
                      }}
                    >
                      <Illustration3D type="moto" size={44} />
                      <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '800', marginTop: 4 }}>Moto</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => {
                        setServiceType('entrega');
                        openSearchModal('dropoff');
                      }}
                      style={{
                        flex: 1,
                        backgroundColor: '#111A2E',
                        borderRadius: 18,
                        paddingVertical: 11,
                        paddingHorizontal: 6,
                        alignItems: 'center',
                        borderWidth: 1.2,
                        borderColor: serviceType === 'entrega' ? 'rgba(250, 204, 21, 0.72)' : 'rgba(148, 163, 184, 0.20)',
                        borderTopColor: serviceType === 'entrega' ? 'rgba(254, 249, 195, 0.88)' : 'rgba(248, 250, 252, 0.22)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: serviceType === 'entrega' ? '#CA8A04' : 'rgba(2, 6, 23, 0.75)',
                        shadowColor: serviceType === 'entrega' ? '#EAB308' : '#000000',
                        shadowOffset: { width: 0, height: 5 },
                        shadowOpacity: serviceType === 'entrega' ? 0.35 : 0.48,
                        shadowRadius: 10,
                        elevation: 6,
                        position: 'relative',
                      }}
                    >
                      <View style={{ position: 'absolute', top: -8, backgroundColor: '#059669', borderWidth: 1, borderColor: 'rgba(167, 243, 208, 0.55)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99, zIndex: 2, shadowColor: '#00E0A4', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.45, shadowRadius: 6, elevation: 5 }}>
                        <Text style={{ color: '#FFFFFF', fontSize: 9.5, fontWeight: '900' }}>Novo</Text>
                      </View>
                      <Illustration3D type="parcel" size={44} />
                      <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '800', marginTop: 4 }}>Enviar</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => navigation.navigate('MarketplaceHub')}
                      style={{
                        flex: 1,
                        backgroundColor: '#151E30',
                        borderRadius: 18,
                        paddingVertical: 11,
                        paddingHorizontal: 6,
                        alignItems: 'center',
                        borderWidth: 1.3,
                        borderColor: 'rgba(250, 204, 21, 0.62)',
                        borderTopColor: 'rgba(254, 249, 195, 0.88)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: '#CA8A04',
                        shadowColor: '#EAB308',
                        shadowOffset: { width: 0, height: 5 },
                        shadowOpacity: 0.36,
                        shadowRadius: 10,
                        elevation: 7,
                        position: 'relative',
                      }}
                    >
                      <View style={{ position: 'absolute', top: -8, backgroundColor: '#EA580C', borderWidth: 1, borderColor: 'rgba(254, 215, 170, 0.55)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99, zIndex: 2, shadowColor: '#EA580C', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.48, shadowRadius: 6, elevation: 5 }}>
                        <Text style={{ color: '#FFFFFF', fontSize: 9, fontWeight: '900' }}>LOJAS • FOOD</Text>
                      </View>
                      <Illustration3D type="food" size={44} />
                      <Text style={{ color: '#FACC15', fontSize: 12, fontWeight: '800', marginTop: 4 }}>Comida</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => {
                        setServiceType('viagem');
                        setVehicleType('moto-carro');
                        openSearchModal('dropoff');
                      }}
                      style={{
                        flex: 1,
                        backgroundColor: '#111A2E',
                        borderRadius: 16,
                        paddingVertical: 10,
                        paddingHorizontal: 4,
                        alignItems: 'center',
                        borderWidth: 1.2,
                        borderColor: vehicleType === 'moto-carro' ? 'rgba(250, 204, 21, 0.72)' : 'rgba(148, 163, 184, 0.20)',
                        borderTopColor: vehicleType === 'moto-carro' ? 'rgba(254, 249, 195, 0.88)' : 'rgba(248, 250, 252, 0.22)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: vehicleType === 'moto-carro' ? '#CA8A04' : 'rgba(2, 6, 23, 0.75)',
                        shadowColor: vehicleType === 'moto-carro' ? '#EAB308' : '#000000',
                        shadowOffset: { width: 0, height: 4 },
                        shadowOpacity: vehicleType === 'moto-carro' ? 0.35 : 0.45,
                        shadowRadius: 8,
                        elevation: 6,
                      }}
                    >
                      <Illustration3D type="motocarro" size={38} />
                      <Text style={{ color: '#E2E8F0', fontSize: 11, fontWeight: '800', marginTop: 3 }} numberOfLines={1}>Moto-Carro</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => {
                        if (navigation?.navigate) {
                          navigation.navigate('RentalsPassenger');
                          return;
                        }
                        setServiceType('aluguel');
                        if (pickupCoords) {
                          setBookingStep('SERVICE_AND_PRICE');
                        } else {
                          openSearchModal('dropoff');
                        }
                      }}
                      style={{
                        flex: 1,
                        backgroundColor: '#111A2E',
                        borderRadius: 16,
                        paddingVertical: 10,
                        paddingHorizontal: 4,
                        alignItems: 'center',
                        borderWidth: 1.2,
                        borderColor: 'rgba(148, 163, 184, 0.20)',
                        borderTopColor: 'rgba(248, 250, 252, 0.22)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: 'rgba(2, 6, 23, 0.75)',
                        shadowColor: '#000000',
                        shadowOffset: { width: 0, height: 4 },
                        shadowOpacity: 0.45,
                        shadowRadius: 8,
                        elevation: 6,
                      }}
                    >
                      <Illustration3D type="calendar" size={38} />
                      <Text style={{ color: '#E2E8F0', fontSize: 11, fontWeight: '800', marginTop: 3 }} numberOfLines={1}>Alugar</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => setIsGuestModalVisible(true)}
                      style={{
                        flex: 1,
                        backgroundColor: '#111A2E',
                        borderRadius: 16,
                        paddingVertical: 10,
                        paddingHorizontal: 4,
                        alignItems: 'center',
                        borderWidth: 1.2,
                        borderColor: 'rgba(148, 163, 184, 0.20)',
                        borderTopColor: 'rgba(248, 250, 252, 0.22)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: 'rgba(2, 6, 23, 0.75)',
                        shadowColor: '#000000',
                        shadowOffset: { width: 0, height: 4 },
                        shadowOpacity: 0.45,
                        shadowRadius: 8,
                        elevation: 6,
                      }}
                    >
                      <Illustration3D type="guest" size={38} />
                      <Text style={{ color: '#E2E8F0', fontSize: 11, fontWeight: '800', marginTop: 3 }} numberOfLines={1}>Convidado</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => navigation.navigate('SafetyCenter')}
                      style={{
                        flex: 1,
                        backgroundColor: '#0D1F22',
                        borderRadius: 16,
                        paddingVertical: 10,
                        paddingHorizontal: 4,
                        alignItems: 'center',
                        borderWidth: 1.3,
                        borderColor: 'rgba(52, 211, 153, 0.52)',
                        borderTopColor: 'rgba(167, 243, 208, 0.68)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: '#047857',
                        shadowColor: '#00E0A4',
                        shadowOffset: { width: 0, height: 5 },
                        shadowOpacity: 0.32,
                        shadowRadius: 10,
                        elevation: 7,
                      }}
                    >
                      <Illustration3D type="shield" size={38} />
                      <Text style={{ color: '#34D399', fontSize: 11, fontWeight: '800', marginTop: 3 }} numberOfLines={1}>Segurança</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* AÇÕES RÁPIDAS + BOTÃO PRINCIPAL */}
                {!showExtraStop && (
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      alignSelf: 'flex-start',
                      backgroundColor: '#111A2E',
                      borderWidth: 1.2,
                      borderColor: 'rgba(52, 211, 153, 0.38)',
                      borderTopColor: 'rgba(167, 243, 208, 0.45)',
                      borderRadius: 999,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      marginBottom: 12,
                      shadowColor: '#000000',
                      shadowOffset: { width: 0, height: 4 },
                      shadowOpacity: 0.42,
                      shadowRadius: 8,
                      elevation: 5,
                    }}
                    onPress={() => {
                      setShowExtraStop(true);
                      openSearchModal('extraStop');
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="add-circle" size={16} color="#34D399" style={{ marginRight: 6 }} />
                    <Text style={{ color: '#A7F3D0', fontWeight: '800', fontSize: 12 }}>{t('add_intermediate_stop', 'Adicionar Parada Intermediária')}</Text>
                  </TouchableOpacity>
                )}

                {Boolean(pickupCoords && dropoffCoords && dropoffAddress.trim()) ? (
                  <GlowingButton
                    title={t('next_btn', 'Escolher Veículo e Tarifa ➔')}
                    onPress={() => setBookingStep('SERVICE_AND_PRICE')}
                    isGlowEnabled={isBorderGlowEnabled}
                    style={{ height: 52, marginTop: 2 }}
                  />
                ) : (
                  <TouchableOpacity
                    style={[
                      styles.requestButton,
                      {
                        backgroundColor: '#FACC15',
                        flexDirection: 'row',
                        gap: 8,
                        borderTopWidth: 1.4,
                        borderTopColor: 'rgba(254, 249, 195, 0.95)',
                        borderBottomWidth: 3.5,
                        borderBottomColor: '#CA8A04',
                        shadowColor: '#EAB308',
                        shadowOffset: { width: 0, height: 9 },
                        shadowOpacity: 0.62,
                        shadowRadius: 18,
                        elevation: 12,
                      }
                    ]}
                    activeOpacity={0.85}
                    onPress={() => openSearchModal('dropoff')}
                  >
                    <Ionicons name="navigate" size={18} color="#0F172A" />
                    <Text style={[styles.requestButtonText, { color: '#0F172A', fontWeight: '900' }]}>
                      {t('where_do_you_want_to_go', 'Aonde você quer ir?')}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* 💳 FORMA DE PAGAMENTO (DINHEIRO, ORANGE MONEY, TELECEL/MTN) */}
            {rideStatus === 'idle' && bookingStep === 'PAYMENT' && (
              <View style={{ width: '100%' }}>
                {/* CARTÃO EXECUTIVO DE RESUMO DA CORRIDA */}
                <View style={{
                  backgroundColor: '#162238',
                  borderRadius: 16,
                  padding: 12,
                  marginBottom: 12,
                  borderWidth: 1,
                  borderColor: 'rgba(234, 179, 8, 0.4)',
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 3 },
                  shadowOpacity: 0.24,
                  shadowRadius: 6,
                  elevation: 4,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ color: '#94A3B8', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 }}>{t('trip_summary_upper', 'RESUMO DA VIAGEM')}</Text>
                    <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '800', marginTop: 2 }} numberOfLines={1}>
                      {VEHICLE_OPTIONS.find((v) => v.id === vehicleType)?.title || 'Nobai245'}
                      {estimatedDistance ? ` • ${estimatedDistance.toFixed(1)} km` : ''}
                    </Text>
                    <Text style={{ color: '#CBD5E1', fontSize: 11, marginTop: 2 }} numberOfLines={1}>
                      ➔ {dropoffAddress}
                    </Text>
                  </View>
                  <View style={{
                    backgroundColor: 'rgba(234, 179, 8, 0.16)',
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: 'rgba(234, 179, 8, 0.45)',
                    alignItems: 'flex-end',
                  }}>
                    <Text style={{ color: '#FACC15', fontSize: 9, fontWeight: '800' }}>{t('total_upper', 'TOTAL')}</Text>
                    <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '900' }}>
                      {(() => {
                        const val = estimatedPrice || (estimatedDistance ? calculateVehiclePrice(vehicleType, estimatedDistance) : null);
                        return val ? `${formatXof(val)} XOF` : 'A calcular';
                      })()}
                    </Text>
                  </View>
                </View>

                <Text style={styles.sectionLabel}>{t('payment_method', 'Escolha como deseja pagar')}</Text>

                <View style={[styles.paymentOptionsContainer, { flexDirection: 'column', gap: 10 }]}>
                  {/* OPÇÃO 1: DINHEIRO */}
                  {corporateInfo && (
                    <TouchableOpacity
                      style={[
                        styles.paymentBtn,
                        {
                          width: '100%',
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: useCorporateAccount ? 'rgba(59, 130, 246, 0.18)' : 'rgba(30, 41, 59, 0.8)',
                          borderColor: useCorporateAccount ? '#3B82F6' : 'rgba(255,255,255,0.12)',
                          borderWidth: 1.5,
                          paddingVertical: 12,
                          paddingHorizontal: 12,
                          borderRadius: 14,
                          marginBottom: 8,
                        }
                      ]}
                      onPress={() => {
                        if (Number(corporateInfo.availableCreditXof || 0) <= 0) {
                          showTopNotice(
                            'Saldo Corporativo Esgotado',
                            `O limite de crédito da empresa ${corporateInfo.name} está esgotado no momento. Utilize Dinheiro ou contate o gestor da empresa.`
                          );
                          return;
                        }
                        setPaymentMethod('CASH');
                        setUseCorporateAccount(true);
                      }}
                      activeOpacity={0.85}
                    >
                      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(59, 130, 246, 0.2)', justifyContent: 'center', alignItems: 'center' }}>
                        <Ionicons name="briefcase-outline" size={18} color="#60A5FA" />
                      </View>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={{ color: '#F8FAFC', fontWeight: '800', fontSize: 14 }}>{t('corporate_account', 'Conta Corporativa')}</Text>
                          <View style={{ backgroundColor: 'rgba(59, 130, 246, 0.22)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                            <Text style={{ color: '#93C5FD', fontSize: 9, fontWeight: '800' }}>{t('company_upper', 'EMPRESA')}</Text>
                          </View>
                        </View>
                        <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 1 }} numberOfLines={1}>
                          {corporateInfo.name} • Fatura empresarial (não paga ao motorista)
                        </Text>
                      </View>
                      <Ionicons name={useCorporateAccount ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={useCorporateAccount ? '#3B82F6' : '#64748B'} />
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.paymentBtn,
                      {
                        width: '100%',
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: (paymentMethod === 'CASH' && !useCorporateAccount) ? 'rgba(16, 185, 129, 0.16)' : 'rgba(30, 41, 59, 0.8)',
                        borderColor: (paymentMethod === 'CASH' && !useCorporateAccount) ? '#10B981' : 'rgba(255,255,255,0.12)',
                        borderWidth: 1.5,
                        paddingVertical: 12,
                        paddingHorizontal: 12,
                        borderRadius: 14,
                      }
                    ]}
                    onPress={() => {
                      setPaymentMethod('CASH');
                      setUseCorporateAccount(false);
                      setUseCorporateAccount(false);
                    }}
                    activeOpacity={0.85}
                  >
                    <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(16, 185, 129, 0.18)', justifyContent: 'center', alignItems: 'center' }}>
                      <Ionicons name="cash-outline" size={18} color="#10B981" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={{ color: '#F8FAFC', fontWeight: '800', fontSize: 14 }}>{t('cash_payment', 'Dinheiro em Espécie')}</Text>
                      <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 1 }}>{t('pay_driver_arrival', 'Pague ao motorista ao chegar ao destino')}</Text>
                    </View>
                    <Ionicons name={(paymentMethod === 'CASH' && !useCorporateAccount) ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={(paymentMethod === 'CASH' && !useCorporateAccount) ? '#10B981' : '#64748B'} />
                  </TouchableOpacity>

                  {/* OPÇÃO 2: ORANGE MONEY (ATIVO EM PRODUÇÃO) */}
                  <TouchableOpacity
                    style={[
                      styles.paymentBtn,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: paymentMethod === 'ORANGE_MONEY' ? 'rgba(255, 121, 0, 0.16)' : 'rgba(30, 41, 59, 0.8)',
                        borderColor: paymentMethod === 'ORANGE_MONEY' ? '#FF7900' : 'rgba(255,255,255,0.12)',
                        borderWidth: 1.5,
                        paddingVertical: 12,
                        paddingHorizontal: 12,
                        borderRadius: 14,
                      }
                    ]}
                    onPress={() => {
                      setPaymentMethod('ORANGE_MONEY');
                      setUseCorporateAccount(false);
                    }}
                    activeOpacity={0.85}
                  >
                    <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255, 121, 0, 0.18)', justifyContent: 'center', alignItems: 'center' }}>
                      <Ionicons name="phone-portrait" size={18} color="#FF7900" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={{ color: '#F8FAFC', fontWeight: '800', fontSize: 14 }}>Orange Money</Text>
                        <View style={{ backgroundColor: 'rgba(16, 185, 129, 0.18)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                          <Text style={{ color: '#34D399', fontSize: 9, fontWeight: '800' }}>{t('instant_upper', 'AUTOMÁTICO')}</Text>
                        </View>
                      </View>
                      <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 1 }}>{t('pay_orange_instant', 'Pagamento digital instantâneo (+245 95...)')}</Text>
                    </View>
                    <Ionicons
                      name={paymentMethod === 'ORANGE_MONEY' ? 'checkmark-circle' : 'ellipse-outline'}
                      size={22}
                      color={paymentMethod === 'ORANGE_MONEY' ? '#FF7900' : '#64748B'}
                    />
                  </TouchableOpacity>

                  {/* OPÇÃO 3: TELECEL / MTN (TEMPORARIAMENTE INDISPONÍVEL) */}
                  <TouchableOpacity
                    style={[
                      styles.paymentBtn,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#111A2C',
                        borderColor: 'rgba(148, 163, 184, 0.2)',
                        borderWidth: 1.5,
                        paddingVertical: 12,
                        paddingHorizontal: 12,
                      }
                    ]}
                    onPress={() => {
                      setPaymentMethod('CASH');
                      showTopNotice(
                        'Telecel (MTN) em Breve',
                        'Estamos finalizando a integração oficial com a Telecel / MTN MoMo para garantir máxima segurança nas suas transações. Por enquanto, utilize o pagamento em Dinheiro diretamente ao motorista.',
                        [{ text: 'Entendi', style: 'default' }]
                      );
                    }}
                    activeOpacity={0.85}
                  >
                    <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(234, 179, 8, 0.14)', justifyContent: 'center', alignItems: 'center' }}>
                      <Ionicons name="wallet" size={18} color="#EAB308" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={{ color: '#CBD5E1', fontWeight: '800', fontSize: 14 }}>Telecel (antigo MTN)</Text>
                        <View style={{ backgroundColor: 'rgba(234, 179, 8, 0.18)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                          <Text style={{ color: '#FACC15', fontSize: 9, fontWeight: '800' }}>{t('coming_soon_upper', 'EM BREVE')}</Text>
                        </View>
                      </View>
                      <Text style={{ color: '#64748B', fontSize: 11, marginTop: 1 }}>{t('available_after_setup', 'Disponível após conclusão da configuração')}</Text>
                    </View>
                    <Ionicons name="lock-closed" size={18} color="#64748B" />
                  </TouchableOpacity>
                </View>

                {/* CAMPO DE TELEFONE PARA COBRANÇA MOBILE MONEY */}
                {(paymentMethod === 'ORANGE_MONEY' || paymentMethod === 'MTN_MOMO') && (
                  <View style={{ marginTop: 10, backgroundColor: '#0F172A', padding: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.22)' }}>
                    <Text style={styles.inputLabel}>
                      Número {paymentMethod === 'ORANGE_MONEY' ? 'Orange Money (95...)' : 'Telecel / MTN (96 ou 97...)'}:
                    </Text>
                    <View style={styles.phoneInputContainer}>
                      <Text style={{ color: '#EAB308', fontWeight: '800', paddingLeft: 12 }}>🇬🇼 +245</Text>
                      <TextInput
                        style={styles.phoneInput}
                        value={payerPhone}
                        onChangeText={(txt) => setPayerPhone(txt.replace(/\D/g, '').slice(0, 9))}
                        keyboardType="number-pad"
                        maxLength={9}
                        placeholder={paymentMethod === 'ORANGE_MONEY' ? '955000000' : '966000000'}
                        placeholderTextColor="#64748B"
                      />
                    </View>
                  </View>
                )}

                {/* 🔐 SEGURANÇA POR PIN (PADRÃO ATIVO — PASSAGEIRO PODE DESATIVAR) */}
                <View style={{ marginTop: 10, backgroundColor: '#0F172A', padding: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.22)' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="shield-checkmark" size={14} color="#EAB308" />
                      <Text style={{ color: '#F8FAFC', fontSize: 11.5, fontWeight: '800' }}>
                        {t('pin_security_header', 'Proteção por Código PIN')}
                      </Text>
                    </View>
                    <Text style={{ color: '#94A3B8', fontSize: 10 }}>
                      {t('tap_to_toggle', 'Toque para alterar')}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => togglePinPreference('start')}
                      activeOpacity={0.8}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        backgroundColor: requireStartPin ? '#062C24' : '#162238',
                        borderWidth: 1,
                        borderColor: requireStartPin ? '#10B981' : 'rgba(148, 163, 184, 0.3)',
                        borderRadius: 10,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                      }}
                    >
                      <View style={{ flex: 1, paddingRight: 4 }}>
                        <Text style={{ color: '#F8FAFC', fontSize: 11, fontWeight: '800' }} numberOfLines={1}>
                          {serviceType === 'entrega' ? 'PIN Coleta' : 'PIN Embarque'}
                        </Text>
                        <Text style={{ color: requireStartPin ? '#34D399' : '#94A3B8', fontSize: 10, fontWeight: '700' }}>
                          {requireStartPin ? 'Ativo (Padrão)' : 'Desativado'}
                        </Text>
                      </View>
                      <Ionicons name={requireStartPin ? 'checkbox' : 'square-outline'} size={18} color={requireStartPin ? '#10B981' : '#64748B'} />
                    </TouchableOpacity>

                    {serviceType === 'entrega' && (
                      <TouchableOpacity
                        onPress={() => togglePinPreference('finish')}
                        activeOpacity={0.8}
                        style={{
                          flex: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: requireFinishPin ? '#2C2308' : '#162238',
                          borderWidth: 1,
                          borderColor: requireFinishPin ? '#EAB308' : 'rgba(148, 163, 184, 0.3)',
                          borderRadius: 10,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                        }}
                      >
                        <View style={{ flex: 1, paddingRight: 4 }}>
                          <Text style={{ color: '#F8FAFC', fontSize: 11, fontWeight: '800' }} numberOfLines={1}>
                            PIN Entrega
                          </Text>
                          <Text style={{ color: requireFinishPin ? '#FACC15' : '#94A3B8', fontSize: 10, fontWeight: '700' }}>
                            {requireFinishPin ? 'Ativo (Padrão)' : 'Desativado'}
                          </Text>
                        </View>
                        <Ionicons name={requireFinishPin ? 'checkbox' : 'square-outline'} size={18} color={requireFinishPin ? '#EAB308' : '#64748B'} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                {/* 🔴 BOTÕES DE AÇÃO COM BOTÃO DE CANCELAR */}
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={styles.cancelButtonOutline}
                    onPress={handleFullCancelAndReset}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.cancelButtonOutlineText}>{t('cancel', 'Cancelar')}</Text>
                  </TouchableOpacity>

                  <View style={{ flex: 1.6 }}>
                    <GlowingButton
                      title={
                        useCorporateAccount && corporateInfo
                          ? 'Pedir via Conta Corporativa'
                          : paymentMethod === 'CASH'
                            ? (isSharedRide && serviceType === 'viagem' && sharedPolicy?.enabled && normalizeCategoryForShared(vehicleType) !== 'MOTO'
                                ? `Pedir Partilhada (${seatsRequested}l)`
                                : t('request_now_btn', 'Pedir Agora'))
                            : `Pagar ${
                                estimatedPrice
                                  ? `${Math.round(
                                      isSharedRide && serviceType === 'viagem' && sharedPolicy?.enabled && normalizeCategoryForShared(vehicleType) !== 'MOTO'
                                        ? computeClientSharedPreview(estimatedPrice, seatsRequested, sharedPolicy.discountPercent).totalPriceXof
                                        : estimatedPrice
                                    )} XOF`
                                  : ''
                              } e Pedir`
                      }
                      onPress={handleInitialRequestRide}
                      isGlowEnabled={isBorderGlowEnabled}
                      style={{ height: 48 }}
                    />
                  </View>
                </View>
              </View>
            )}

            {/* 🔐 AGUARDANDO CONFIRMAÇÃO DO PIN DE 4 DÍGITOS NO CELULAR */}
            {rideStatus === 'awaiting_payment' && (
              <View style={styles.statusBox}>
                <ActivityIndicator size="large" color="#FF7900" style={{ marginBottom: 12 }} />
                <Text style={styles.statusTitle}>{t('confirm_payment_phone', 'Confirme o Pagamento no Celular')}</Text>
                <Text style={[styles.statusSub, { textAlign: 'center', marginTop: 6, lineHeight: 20 }]}>
                  Enviamos uma solicitação {paymentMethod === 'ORANGE_MONEY' ? 'Orange Money' : 'Telecel (antigo MTN)'} de{' '}
                  <Text style={{ color: '#EAB308', fontWeight: '800' }}>{estimatedPrice ? `${Math.round(estimatedPrice)} XOF` : ''}</Text>.
                  {'\n'}Digite os <Text style={{ color: '#10B981', fontWeight: '800' }}>4 dígitos do seu PIN</Text> na janela do seu telefone para iniciar a busca do motorista.
                </Text>
                {pendingPaymentInfo?.paymentUrl && (
                  <TouchableOpacity
                    style={{ backgroundColor: '#FF7900', paddingHorizontal: 18, paddingVertical: 11, borderRadius: 12, marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                    onPress={() => Linking.openURL(String(pendingPaymentInfo.paymentUrl)).catch(() => {})}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="open-outline" size={18} color="#FFF" />
                    <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 14 }}>{t('open_payment_page', 'Abrir Página de Pagamento')}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.cancelButtonOutline, { marginTop: 12 }]}
                  onPress={() => {
                    if (activeRideIdRef.current && user?.id) {
                      cancelRideByPassenger(activeRideIdRef.current, user.id, 'Cancelado antes de confirmar o PIN');
                    }
                    resetRideState();
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.cancelButtonOutlineText}>{t('cancel_payment', 'Cancelar Pagamento')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 🔑 PIN DE EMBARQUE / COLETA */}
            {(rideStatus === 'accepted' || rideStatus === 'arrived') && Boolean(activeOtpPin) && (
              <View style={styles.pinCardContainer}>
                <View style={styles.pinHeader}>
                  <Ionicons name="shield-checkmark-sharp" size={18} color="#10B981" />
                  <Text style={styles.pinTitle}>
                    {serviceType === 'entrega' ? t('pickup_pin_title', 'PIN DE COLETA') : t('boarding_pin_title', 'PIN DE EMBARQUE')}
                  </Text>
                </View>
                <Text style={styles.pinSubtitle}>
                  {serviceType === 'entrega'
                    ? 'Informe este código ao entregador na retirada do pacote'
                    : t('tell_pin_to_driver_msg', 'Fale este código ao motorista para iniciar a corrida')}
                </Text>
                <View style={styles.pinDigitsRow}>
                  {activeOtpPin.split('').map((digit, index) => (
                    <View key={`pin-digit-${index}`} style={styles.pinDigitBox}>
                      <Text style={styles.pinDigitText}>{digit}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* 📦 PIN DE ENTREGA / CHEGADA */}
            {Boolean(activeFinishOtpPin) && serviceType === 'entrega' && ['accepted', 'arrived', 'in_progress'].includes(rideStatus) && (
              <View style={[styles.pinCardContainer, { borderColor: 'rgba(234, 179, 8, 0.45)', backgroundColor: 'rgba(234, 179, 8, 0.12)' }]}>
                <View style={[styles.pinHeader, { justifyContent: 'space-between', width: '100%' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="lock-closed" size={17} color="#EAB308" />
                    <Text style={[styles.pinTitle, { color: '#FACC15' }]}>
                      {serviceType === 'entrega' ? 'PIN DE ENTREGA' : 'PIN DE CHEGADA'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      const shareText = serviceType === 'entrega'
                        ? `📦 *Nô Bai 245 — Código PIN de Entrega:* *${activeFinishOtpPin}*\nInforme este código de 4 dígitos ao motorista somente ao receber a encomenda.`
                        : `🛡️ *Nô Bai 245 — Código PIN de Chegada:* *${activeFinishOtpPin}*`;
                      Share.share({ message: shareText }).catch(() => {});
                    }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#EAB308', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="share-social" size={13} color="#0F172A" />
                    <Text style={{ color: '#0F172A', fontSize: 11, fontWeight: '900' }}>Enviar PIN</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.pinSubtitle}>
                  {serviceType === 'entrega'
                    ? 'Envie este código ao destinatário para confirmar a entrega no destino'
                    : 'Informe este código ao motorista ao chegar no destino final'}
                </Text>
                <View style={styles.pinDigitsRow}>
                  {activeFinishOtpPin.split('').map((digit, index) => (
                    <View key={`finish-pin-digit-${index}`} style={[styles.pinDigitBox, { borderColor: '#EAB308' }]}>
                      <Text style={[styles.pinDigitText, { color: '#FACC15' }]}>{digit}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* 📡 BUSCANDO MOTORISTA */}
            {rideStatus === 'searching' && (
              <View style={styles.statusBox}>
                <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: 'rgba(234, 179, 8, 0.14)',
                  borderWidth: 1,
                  borderColor: 'rgba(234, 179, 8, 0.4)',
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 20,
                  marginBottom: 10,
                  gap: 6,
                }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#EAB308' }} />
                  <Text style={{ color: '#FACC15', fontSize: 10, fontWeight: '900', letterSpacing: 0.8 }}>
                    RADAR NOBAI245 ATIVO
                  </Text>
                </View>

                <View style={{ height: 92, justifyContent: 'center', alignItems: 'center', marginBottom: 10 }}>
                  <Animated.View
                    style={[
                      styles.radarWaveCircle,
                      { width: 74, height: 74, borderRadius: 37, transform: [{ scale: radarScale1 }], opacity: radarOpacity1 }
                    ]}
                  />
                  <Animated.View
                    style={[
                      styles.radarWaveCircle,
                      { width: 74, height: 74, borderRadius: 37, transform: [{ scale: radarScale2 }], opacity: radarOpacity2 }
                    ]}
                  />
                  <View style={styles.radarCenterPin}>
                    <Ionicons name="car-sport" size={26} color="#EAB308" />
                  </View>
                </View>

                {(() => {
                  const stageIndex =
                    radarRadiusKm >= 12.0 || searchElapsedSec >= 45 ? 3 :
                    radarRadiusKm >= 8.5 || searchElapsedSec >= 30 ? 2 :
                    radarRadiusKm >= 5.5 || searchElapsedSec >= 15 ? 1 : 0;

                  const searchStages = [
                    {
                      km: '3,0 km',
                      title: 'Localizando motoristas mais próximos...',
                      subtitle: 'Varrendo num raio de 3,0 km para o menor tempo de embarque.'
                    },
                    {
                      km: '5,5 km',
                      title: 'Expandindo área de busca...',
                      subtitle: 'Ampliando o radar para 5,5 km ao redor do seu ponto de partida.'
                    },
                    {
                      km: '8,5 km',
                      title: 'Notificando motoristas na região...',
                      subtitle: 'Alcançando motoristas disponíveis num raio de 8,5 km.'
                    },
                    {
                      km: '12,0 km',
                      title: 'Última varredura prioritária...',
                      subtitle: 'Verificando motoristas disponíveis até 12,0 km de distância.'
                    }
                  ];

                  const activeStage = searchStages[stageIndex];
                  const progressPct = Math.min(100, Math.max(8, Math.round((searchElapsedSec / 60) * 100)));

                  return (
                    <>
                      <Text style={styles.statusTitle}>
                        {serverStageTitle || activeStage.title}
                      </Text>
                      <Text style={styles.statusSub}>
                        {serverStageSubtitle || activeStage.subtitle}
                      </Text>

                      {/* BARRA DE PROGRESSO CONTÍNUA (60s) */}
                      <View style={{ width: '100%', marginTop: 12 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                          <Text style={{ color: '#CBD5E1', fontSize: 11, fontWeight: '800' }}>
                            Etapa {stageIndex + 1} de 4 • Raio {activeStage.km}
                          </Text>
                          <Text style={{ color: '#FACC15', fontSize: 11, fontWeight: '800' }}>
                            {notifiedDriversCount > 0
                              ? `${notifiedDriversCount} motorista${notifiedDriversCount > 1 ? 's' : ''} notificado${notifiedDriversCount > 1 ? 's' : ''}`
                              : `${searchElapsedSec}s / 60s`}
                          </Text>
                        </View>

                        <View style={{ width: '100%', height: 6, backgroundColor: 'rgba(148, 163, 184, 0.22)', borderRadius: 999, overflow: 'hidden' }}>
                          <View style={{ width: `${progressPct}%`, height: '100%', backgroundColor: '#EAB308', borderRadius: 999 }} />
                        </View>

                        {/* INDICADOR DE ETAPAS DE RAIO */}
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8, gap: 4 }}>
                          {searchStages.map((st, idx) => {
                            const isDone = idx < stageIndex;
                            const isCurrent = idx === stageIndex;
                            return (
                              <View
                                key={st.km}
                                style={{
                                  flex: 1,
                                  paddingVertical: 4,
                                  borderRadius: 8,
                                  alignItems: 'center',
                                  backgroundColor: isCurrent
                                    ? 'rgba(234, 179, 8, 0.2)'
                                    : isDone
                                    ? 'rgba(16, 185, 129, 0.16)'
                                    : 'rgba(30, 41, 59, 0.6)',
                                  borderWidth: 1,
                                  borderColor: isCurrent
                                    ? 'rgba(234, 179, 8, 0.55)'
                                    : isDone
                                    ? 'rgba(16, 185, 129, 0.4)'
                                    : 'rgba(148, 163, 184, 0.15)',
                                }}
                              >
                                <Text style={{
                                  fontSize: 10,
                                  fontWeight: '800',
                                  color: isCurrent ? '#FACC15' : isDone ? '#34D399' : '#64748B'
                                }}>
                                  {isDone ? `✓ ${st.km}` : st.km}
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                      </View>
                    </>
                  );
                })()}

                {/* RESUMO DO TRAJETO DURANTE A BUSCA */}
                <View style={{
                  width: '100%',
                  marginTop: 14,
                  backgroundColor: '#162238',
                  borderRadius: 14,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: 'rgba(148, 163, 184, 0.24)',
                  gap: 6,
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 3 },
                  shadowOpacity: 0.26,
                  shadowRadius: 6,
                  elevation: 4,
                }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '700' }}>{t('destination_label', 'Destino')}</Text>
                    <Text style={{ color: '#EAB308', fontSize: 12, fontWeight: '900' }}>
                      {(() => {
                        const val = estimatedPrice || (estimatedDistance ? calculateVehiclePrice(vehicleType, estimatedDistance) : null);
                        return val ? `${formatXof(val)} XOF` : '';
                      })()}
                    </Text>
                  </View>
                  <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
                    📍 {dropoffAddress}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[styles.cancelButtonOutline, { marginTop: 14, width: '100%' }]}
                  onPress={() => setShowCancelModal(true)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.cancelButtonOutlineText}>{t('cancel_search_btn', 'Cancelar Busca')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 📊 ACOMPANHAMENTO DA CORRIDA (DESIGN EXECUTIVO) */}
            {['accepted', 'arrived', 'in_progress'].includes(rideStatus) && driverInfo && (
              <View style={styles.activeRideContainer}>

                {/* 🧭 BARRA VISUAL DE ETAPAS DA CORRIDA (STEPPER) */}
                {(() => {
                  const currentStep = rideStatus === 'accepted' ? 1 : rideStatus === 'arrived' ? 2 : 3;
                  const steps = [
                    { id: 0, label: t('step_confirmed', 'Confirmada') },
                    { id: 1, label: t('step_on_the_way', 'A caminho') },
                    { id: 2, label: t('step_at_location', 'No local') },
                    { id: 3, label: t('step_in_trip', 'Em viagem') },
                  ];
                  return (
                    <View style={{
                      backgroundColor: '#0F172A',
                      borderRadius: 16,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      borderWidth: 1,
                      borderColor: 'rgba(148, 163, 184, 0.22)',
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: 0.24,
                      shadowRadius: 5,
                      elevation: 3,
                    }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        {steps.map((step, idx) => {
                          const done = idx <= currentStep;
                          const isCurrent = idx === currentStep;
                          const hasConnector = idx < steps.length - 1;
                          return (
                            <View
                              key={step.id}
                              style={{
                                flex: hasConnector ? 1 : 0,
                                flexDirection: 'row',
                                alignItems: 'center',
                              }}
                            >
                              <View style={{ alignItems: 'center', minWidth: 44, maxWidth: 64 }}>
                                <View style={{
                                  width: isCurrent ? 22 : 18,
                                  height: isCurrent ? 22 : 18,
                                  borderRadius: 11,
                                  backgroundColor: done ? (rideStatus === 'arrived' && isCurrent ? '#10B981' : '#EAB308') : '#1E293B',
                                  borderWidth: 2,
                                  borderColor: done ? '#FEF08A' : 'rgba(255,255,255,0.16)',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}>
                                  <Ionicons
                                    name={idx < currentStep ? 'checkmark' : 'ellipse'}
                                    size={idx < currentStep ? 12 : 7}
                                    color={done ? '#0F172A' : '#64748B'}
                                  />
                                </View>
                                <Text style={{
                                  marginTop: 4,
                                  fontSize: 9.5,
                                  fontWeight: isCurrent ? '900' : '700',
                                  color: isCurrent ? '#F8FAFC' : done ? '#CBD5E1' : '#64748B',
                                }}>
                                  {step.label}
                                </Text>
                              </View>
                              {hasConnector && (
                                <View style={{
                                  flex: 1,
                                  height: 2.5,
                                  marginBottom: 14,
                                  borderRadius: 2,
                                  backgroundColor: idx < currentStep ? '#EAB308' : 'rgba(255,255,255,0.12)',
                                }} />
                              )}
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  );
                })()}

                {/* HEADER DE STATUS EM TEMPO REAL E TARIFA */}
                <View
                  style={[
                    styles.activeRideHeader,
                    {
                      backgroundColor: '#162238',
                      padding: 12,
                      borderRadius: 18,
                      borderWidth: 1,
                      borderColor: rideStatus === 'arrived' ? 'rgba(16, 185, 129, 0.55)' : 'rgba(234, 179, 8, 0.38)',
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 4 },
                      shadowOpacity: 0.28,
                      shadowRadius: 8,
                      elevation: 4,
                    }
                  ]}
                  {...panResponder.panHandlers}
                >
                  <View style={styles.statusPulseBox}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      <View
                        style={[
                          styles.statusPulseDot,
                          {
                            marginBottom: 0,
                            backgroundColor: rideStatus === 'arrived' ? '#10B981' : '#EAB308',
                          }
                        ]}
                      />
                      <Text style={{
                        color: rideStatus === 'arrived' ? '#34D399' : '#FACC15',
                        fontSize: 10,
                        fontWeight: '900',
                        letterSpacing: 0.7,
                        textTransform: 'uppercase',
                      }}>
                        {rideStatus === 'accepted'
                          ? 'CORRIDA CONFIRMADA'
                          : rideStatus === 'arrived'
                          ? 'EMBARQUE IMEDIATO'
                          : 'VIAGEM EM ANDAMENTO'}
                      </Text>
                    </View>

                    <Text style={[styles.activeRideStatusTitle, { fontSize: 16, fontWeight: '900' }]}>
                      {rideStatus === 'accepted'
                        ? (driverEta ? `Motorista a caminho • ${driverEta} min` : 'Motorista a caminho') :
                       rideStatus === 'arrived'
                        ? 'O motorista chegou ao local!' :
                       (driverEta ? `Chegada prevista em ${driverEta} min` : 'Rumo ao destino')}
                    </Text>

                    {estimatedDistance ? (
                      <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#0B1220',
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 8,
                        marginTop: 6,
                        alignSelf: 'flex-start',
                        borderWidth: 1,
                        borderColor: 'rgba(148, 163, 184, 0.24)',
                        gap: 4,
                      }}>
                        <Ionicons name="navigate" size={11} color="#EAB308" />
                        <Text style={{ color: '#E2E8F0', fontSize: 11, fontWeight: '800' }}>
                          {estimatedDistance.toFixed(1)} km de trajeto
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={[
                    styles.priceBadgeHeader,
                    {
                      backgroundColor: 'rgba(234, 179, 8, 0.14)',
                      borderColor: 'rgba(234, 179, 8, 0.45)',
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 14,
                    }
                  ]}>
                    <Text style={[styles.priceBadgeLabel, { color: '#FACC15', letterSpacing: 0.6 }]}>{t('fare_upper', 'TARIFA')}</Text>
                    <Text style={[styles.priceBadgeValue, { color: '#FFFFFF', fontSize: 15, marginTop: 1 }]}>
                      {(() => { const displayPrice = estimatedPrice || (estimatedDistance ? calculateVehiclePrice(vehicleType, estimatedDistance) : null); return displayPrice ? `${formatXof(displayPrice)} XOF` : 'A calcular'; })()}
                    </Text>
                  </View>
                </View>

                {sharedSummary ? <SharedRideActiveCard summary={sharedSummary} /> : null}

                {/* CARTÃO EXECUTIVO DO MOTORISTA E VEÍCULO */}
                <View style={[
                  styles.driverCardCompact,
                  {
                    backgroundColor: '#162238',
                    padding: 14,
                    borderRadius: 18,
                    borderWidth: 1,
                    borderColor: 'rgba(148, 163, 184, 0.26)',
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.3,
                    shadowRadius: 8,
                    elevation: 5,
                  }
                ]}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setShowDriverProfileModal(true)}
                    style={{ position: 'relative' }}
                    accessibilityLabel="Ver perfil verificado do motorista"
                  >
                    <Image
                      source={{ uri: driverInfo.photoUrl || driverInfo.profilePicture || 'https://via.placeholder.com/100' }}
                      style={[
                        styles.driverAvatarCompact,
                        { width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderColor: '#EAB308' }
                      ]}
                    />
                    <View style={{
                      position: 'absolute',
                      bottom: -4,
                      alignSelf: 'center',
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: '#0F172A',
                      borderWidth: 1,
                      borderColor: 'rgba(234, 179, 8, 0.55)',
                      paddingHorizontal: 6,
                      paddingVertical: 1,
                      borderRadius: 10,
                      gap: 2,
                    }}>
                      <Ionicons name="star" size={9} color="#FACC15" />
                      <Text style={{ color: '#F8FAFC', fontSize: 10, fontWeight: '900' }}>
                        {Number((driverInfo as any)?.rating || 5.0).toFixed(1)}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setShowDriverProfileModal(true)}
                    style={{ flex: 1, marginLeft: 12, paddingRight: 6 }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={[styles.driverNameCompact, { fontSize: 15, fontWeight: '800' }]} numberOfLines={1}>
                        {driverInfo.name}
                      </Text>
                      <Ionicons name="checkmark-circle" size={15} color="#10B981" />
                      <Ionicons name="chevron-forward" size={13} color="#94A3B8" />
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 3 }}>
                      <Text style={[styles.vehicleModelCompact, { color: '#CBD5E1', fontWeight: '600' }]}>
                        {driverInfo.carModel || 'Veículo'}
                      </Text>
                      {!!driverInfo.carColor && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 6 }}>
                          <View
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: 5,
                              backgroundColor: getVehicleColorHex(driverInfo.carColor),
                              borderWidth: 1,
                              borderColor: '#CBD5E1',
                              marginRight: 4,
                            }}
                          />
                          <Text style={[styles.vehicleModelCompact, { color: '#94A3B8' }]}>
                            {VEHICLE_COLOR_OPTIONS.find((c) => c.key === resolveVehicleColorKey(driverInfo.carColor))?.label || driverInfo.carColor}
                          </Text>
                        </View>
                      )}
                    </View>

                    <View style={[
                      styles.plateBadgeCompact,
                      {
                        backgroundColor: '#0F172A',
                        borderWidth: 1,
                        borderColor: 'rgba(234, 179, 8, 0.5)',
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 7,
                        marginTop: 5,
                      }
                    ]}>
                      <Text style={[styles.plateTextCompact, { fontSize: 11, letterSpacing: 1 }]}>
                        {driverInfo.licensePlate?.toUpperCase() || 'SEM PLACA'}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={{
                    width: 58,
                    height: 52,
                    borderRadius: 14,
                    backgroundColor: '#0F172A',
                    borderWidth: 1,
                    borderColor: 'rgba(148, 163, 184, 0.24)',
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}>
                    <Image
                      source={getVehicle3DIconAsset(driverInfo.vehicleType, driverInfo.carColor)}
                      style={{ width: 50, height: 42 }}
                      resizeMode="contain"
                    />
                  </View>
                </View>

                {/* BOTÕES DE AÇÃO RÁPIDA */}
                <View style={styles.actionRowGrid}>
                  <TouchableOpacity
                    style={[styles.actionBtnSecondary, { borderColor: 'rgba(248, 113, 113, 0.52)', borderTopColor: 'rgba(252, 165, 165, 0.48)', borderBottomWidth: 2, borderBottomColor: 'rgba(127, 29, 29, 0.9)', backgroundColor: '#26141A', shadowColor: '#EF4444', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.36, shadowRadius: 10, elevation: 6 }]}
                    onPress={handleSosPress}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="shield-checkmark" size={18} color="#F87171" />
                    <Text style={[styles.actionBtnText, { color: '#F87171', fontWeight: '800' }]}>SOS</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionBtnSecondary, { borderColor: 'rgba(250, 204, 21, 0.48)', borderTopColor: 'rgba(254, 249, 195, 0.46)', borderBottomWidth: 2, borderBottomColor: '#A16207', backgroundColor: '#162238', shadowColor: '#EAB308', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.34, shadowRadius: 10, elevation: 6 }]}
                    onPress={handleCallDriver}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="call" size={18} color="#FACC15" />
                    <Text style={[styles.actionBtnText, { color: '#FACC15', fontWeight: '800' }]}>{t('call_btn', 'Ligar')}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionBtnSecondary, { borderColor: 'rgba(52, 211, 153, 0.48)', borderTopColor: 'rgba(167, 243, 208, 0.48)', borderBottomWidth: 2, borderBottomColor: '#047857', backgroundColor: '#0E2421', shadowColor: '#00E0A4', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.32, shadowRadius: 10, elevation: 6 }]}
                    onPress={handleShareTrip}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="share-social" size={18} color="#34D399" />
                    <Text style={[styles.actionBtnText, { color: '#34D399', fontWeight: '800' }]}>{t('share_btn', 'Partilhar')}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.actionBtnPrimary,
                      {
                        backgroundColor: '#00A87E',
                        borderTopWidth: 1.3,
                        borderTopColor: 'rgba(167, 243, 208, 0.85)',
                        borderBottomWidth: 2.5,
                        borderBottomColor: '#047857',
                        shadowColor: '#10B981',
                        shadowOffset: { width: 0, height: 6 },
                        shadowOpacity: 0.52,
                        shadowRadius: 12,
                        elevation: 8,
                      }
                    ]}
                    onPress={() => {
                      setUnreadCount(0);
                      setIsChatVisible(true);
                    }}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="chatbubble-ellipses" size={18} color="#05221B" />
                    <Text style={[styles.actionBtnPrimaryText, { color: '#05221B' }]}>Chat</Text>

                    {unreadCount > 0 && (
                      <View style={styles.chatBadgeContainer}>
                        <Text style={styles.chatBadgeText}>
                          {unreadCount > 9 ? '9+' : unreadCount}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                </View>

                {/* ITINERÁRIO ORGANIZADO */}
                <View style={[
                  styles.routeTimelineContainer,
                  {
                    backgroundColor: '#162238',
                    borderRadius: 18,
                    padding: 13,
                    borderWidth: 1,
                    borderColor: 'rgba(148, 163, 184, 0.22)',
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 3 },
                    shadowOpacity: 0.22,
                    shadowRadius: 6,
                    elevation: 3,
                  }
                ]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                    <Text style={[styles.routeTimelineHeaderTitle, { color: '#94A3B8', letterSpacing: 0.7 }]}>{t('trip_itinerary_upper', 'ITINERÁRIO DA VIAGEM')}</Text>
                    <View style={styles.paymentMethodChip}>
                      <Ionicons
                        name={useCorporateAccount ? 'briefcase' : paymentMethod === 'CASH' ? 'cash' : 'phone-portrait'}
                        size={12}
                        color={useCorporateAccount ? '#60A5FA' : '#EAB308'}
                      />
                      <Text style={[styles.paymentMethodChipText, { fontSize: 10, fontWeight: '800' }]}>
                        {useCorporateAccount && corporateInfo
                          ? `Corporativo (${corporateInfo.name})`
                          : paymentMethod === 'ORANGE_MONEY'
                            ? 'Orange Money'
                            : paymentMethod === 'MTN_MOMO'
                              ? 'Telecel / MTN'
                              : 'Dinheiro'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.timelineItem}>
                    <View style={[styles.timelineIconBg, { backgroundColor: 'rgba(16, 185, 129, 0.2)', borderWidth: 1, borderColor: '#10B981' }]}>
                      <Ionicons name="radio-button-on" size={12} color="#10B981" />
                    </View>
                    <View style={styles.timelineTextWrapper}>
                      <Text style={[styles.timelineLabel, { color: '#34D399', fontWeight: '700' }]}>{t('pickup_point', 'Ponto de Embarque')}</Text>
                      <Text style={styles.timelineValue} numberOfLines={1}>{pickupAddress}</Text>
                    </View>
                  </View>

                  {extraStopCoords && (
                    <View style={styles.timelineItem}>
                      <View style={[styles.timelineIconBg, { backgroundColor: 'rgba(59, 130, 246, 0.2)', borderWidth: 1, borderColor: '#3B82F6' }]}>
                        <Ionicons name="location-sharp" size={12} color="#60A5FA" />
                      </View>
                      <View style={styles.timelineTextWrapper}>
                        <Text style={[styles.timelineLabel, { color: '#60A5FA', fontWeight: '700' }]}>{t('intermediate_stop', 'Parada Intermediária')}</Text>
                        <Text style={styles.timelineValue} numberOfLines={1}>{extraStopAddress || 'Parada 1'}</Text>
                      </View>
                    </View>
                  )}

                  <View style={styles.timelineItem}>
                    <View style={[styles.timelineIconBg, { backgroundColor: 'rgba(239, 68, 68, 0.2)', borderWidth: 1, borderColor: '#EF4444' }]}>
                      <Ionicons name="flag" size={12} color="#F87171" />
                    </View>
                    <View style={styles.timelineTextWrapper}>
                      <Text style={[styles.timelineLabel, { color: '#F87171', fontWeight: '700' }]}>{t('final_destination', 'Destino Final')}</Text>
                      <Text style={styles.timelineValue} numberOfLines={1}>{dropoffAddress}</Text>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.cancelRideLink, { paddingVertical: 6 }]}
                  onPress={() => setShowCancelModal(true)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.cancelRideLinkText}>{t('cancel_trip', 'Cancelar Viagem')}</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>

      {/* 🏎️ CARTÃO DE RESUMO PARA VOZ */}
      {rideStatus !== 'idle' && (
        <View style={styles.driverInfoCard} accessibilityRole="summary">
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.cardTitle}>{t('trip_status', 'Status da Viagem')}</Text>
            <TouchableOpacity
              onPress={() => {
                triggerHapticFeedback('BUTTON_PRESS');
                speakText(
                  `Motorista ${driverInfo?.name || ''}, veículo ${driverInfo?.carModel || ''} ${driverInfo?.carColor || ''}, matrícula ${driverInfo?.licensePlate || ''}. Valor da corrida: ${estimatedPrice || 0} XOF.`
                );
              }}
              accessibilityLabel="Ouvir informações da viagem"
              style={{ padding: 6, backgroundColor: 'rgba(234, 179, 8, 0.2)', borderRadius: 20 }}
            >
              <Ionicons name="volume-medium" size={20} color="#EAB308" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={() => speakText(`Valor total: ${estimatedPrice || 0} XOF`)}
            style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 6 }}
          >
            <Text style={styles.priceText}>{estimatedPrice ? `${formatXof(estimatedPrice)} XOF` : '0 XOF'}</Text>
            <Ionicons name="volume-high-outline" size={16} color="#EAB308" style={{ marginLeft: 6 }} />
          </TouchableOpacity>
        </View>
      )}

      {/* 🚕 MODAL DE SELEÇÃO DE VEÍCULO TRANSLÚCIDO COM BOTÃO CANCELAR */}
      <Modal
        visible={rideStatus === 'idle' && bookingStep === 'SERVICE_AND_PRICE'}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setBookingStep('ADDRESS')}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#070C17' }}>
          <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

          <View style={{
            paddingHorizontal: 16,
            paddingTop: Math.max((insets?.top || 0) + 10, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 12 : 16),
            paddingBottom: 14,
            borderBottomWidth: 1,
            borderBottomColor: 'rgba(255,255,255,0.1)',
            backgroundColor: '#0B1220'
          }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <TouchableOpacity
                onPress={() => setBookingStep('ADDRESS')}
                style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: '#1E293B', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.3)', justifyContent: 'center', alignItems: 'center', marginRight: 12 }}
              >
                <Ionicons name="arrow-back" size={20} color="#EAB308" />
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '900', letterSpacing: 0.2 }}>{t('choose_vehicle', 'Escolher Veículo')}</Text>
                <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 1 }}>
                  Selecione a categoria ideal para sua viagem
                </Text>
              </View>
              {estimatedDistance != null && estimatedDistance > 0 && (
                <View style={{
                  backgroundColor: 'rgba(234, 179, 8, 0.16)',
                  borderWidth: 1,
                  borderColor: 'rgba(234, 179, 8, 0.4)',
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 12,
                  alignItems: 'flex-end',
                }}>
                  <Text style={{ color: '#FACC15', fontSize: 12, fontWeight: '900' }}>{estimatedDistance.toFixed(1)} km</Text>
                  {driverEta ? <Text style={{ color: '#CBD5E1', fontSize: 10, fontWeight: '600' }}>~{driverEta} min</Text> : null}
                </View>
              )}
            </View>

            {/* CARTÃO RESUMO DO TRAJETO */}
            <View style={{
              marginTop: 12,
              backgroundColor: '#162238',
              borderRadius: 14,
              padding: 10,
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.09)',
              gap: 6,
            }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' }} />
                <Text style={{ color: '#E2E8F0', fontSize: 12, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                  {pickupAddress || 'Local atual'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#EF4444' }} />
                <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                  {dropoffAddress}
                </Text>
              </View>
            </View>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16 }}>
            <Text style={styles.sectionLabel}>{t('service_type', 'Modalidade do Serviço')}</Text>
            <View style={styles.serviceTypesContainer}>
              <TouchableOpacity
                style={[styles.serviceTypeButton, serviceType === 'viagem' && styles.serviceTypeActive]}
                onPress={() => setServiceType('viagem')}
              >
                <Ionicons name="car-sport" size={17} color={serviceType === 'viagem' ? '#0F172A' : '#94A3B8'} />
                <Text style={[styles.serviceTypeText, serviceType === 'viagem' && styles.serviceTypeTextActive]}>{t('service_trip', 'Viagem')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.serviceTypeButton, serviceType === 'entrega' && styles.serviceTypeActive]}
                onPress={() => {
                  setServiceType('entrega');
                  if (homeLocation && (!dropoffAddress || dropoffAddress.trim().length < 3)) {
                    const fullAddr = homeLocation.referencePoint ? `${homeLocation.address} (${homeLocation.referencePoint})` : homeLocation.address;
                    setDropoffAddress(fullAddr);
                    if (homeLocation.referencePoint) setDropoffReferencePoint(homeLocation.referencePoint);
                    setDropoffCoords({ latitude: homeLocation.latitude, longitude: homeLocation.longitude });
                  }
                }}
              >
                <Ionicons name="cube" size={17} color={serviceType === 'entrega' ? '#0F172A' : '#94A3B8'} />
                <Text style={[styles.serviceTypeText, serviceType === 'entrega' && styles.serviceTypeTextActive]}>{t('service_delivery', 'Entrega')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.serviceTypeButton, serviceType === 'aluguel' && styles.serviceTypeActive]}
                onPress={() => navigation.navigate('RentalsPassenger')}
              >
                <Ionicons name="key" size={17} color={serviceType === 'aluguel' ? '#0F172A' : '#94A3B8'} />
                <Text style={[styles.serviceTypeText, serviceType === 'aluguel' && styles.serviceTypeTextActive]}>{t('service_rental', 'Aluguel')}</Text>
              </TouchableOpacity>
            </View>

            {serviceType === 'aluguel' ? (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.sectionLabel}>{t('select_coverage_region', 'Selecione a Região de Cobertura')}</Text>
                <TouchableOpacity style={[styles.categoryCard, styles.categoryCardActive, { borderColor: '#EAB308', borderWidth: 2 }]} activeOpacity={0.9}>
                  <View style={{ backgroundColor: '#241D0F', borderWidth: 1, borderColor: 'rgba(250, 204, 21, 0.45)', padding: 10, borderRadius: 12, marginRight: 12 }}>
                    <Ionicons name="map" size={24} color="#FACC15" />
                  </View>
                  <View style={styles.categoryTextWrapper}>
                    <Text style={[styles.categoryTitle, styles.categoryTextActive]}>{RENTAL_PRICES[selectedRegion]?.label || 'Bissau'}</Text>
                    <Text style={styles.categorySubtitle}>{RENTAL_PRICES[selectedRegion]?.description}</Text>
                  </View>
                  <Text style={[styles.categoryPriceText, styles.categoryPriceTextActive, { color: '#10B981' }]}>
                    {RENTAL_PRICES[selectedRegion]?.price ? `${RENTAL_PRICES[selectedRegion].price?.toLocaleString('pt-BR')} XOF` : t('on_request', 'Sob Consulta')}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={{ marginTop: 10 }}>
                <Text style={styles.sectionLabel}>{t('available_fleet_bissau', 'Frota Disponível em Bissau')}</Text>
                <View style={{ gap: 10, marginBottom: 16 }}>
                  {VEHICLE_OPTIONS.map((item) => {
                    const isSelected = vehicleType === item.id;
                    const officialEst = backendEstimatesMap[item.id];
                    const price = officialEst?.priceXOF ?? calculateVehiclePrice(item.id, estimatedDistance);
                    return (
                      <TouchableOpacity
                        key={item.id}
                        style={[
                          styles.categoryCard,
                          isSelected && styles.categoryCardActive,
                          {
                            paddingVertical: 13,
                            paddingHorizontal: 14,
                            borderRadius: 18,
                            borderWidth: isSelected ? 1.8 : 1,
                          }
                        ]}
                        activeOpacity={0.85}
                        onPress={() => {
                          setVehicleType(item.id);
                          const nextEst = backendEstimatesMap[item.id]?.priceXOF ?? calculateVehiclePrice(item.id, estimatedDistance);
                          if (nextEst) setEstimatedPrice(nextEst);
                        }}
                      >
                        <View style={{
                          width: 62,
                          height: 46,
                          borderRadius: 12,
                          backgroundColor: isSelected ? 'rgba(234, 179, 8, 0.16)' : 'rgba(15, 23, 42, 0.7)',
                          justifyContent: 'center',
                          alignItems: 'center',
                        }}>
                          <Image source={item.image} style={{ width: 54, height: 38 }} resizeMode="contain" />
                        </View>
                        <View style={[styles.categoryTextWrapper, { flex: 1, minWidth: 0, marginLeft: 12, marginRight: 8 }]}>
                          <Text
                            style={[styles.categoryTitle, isSelected && styles.categoryTextActive, { fontSize: 15, fontWeight: '800' }]}
                            numberOfLines={1}
                          >
                            {item.title}
                          </Text>
                          <Text style={[styles.categorySubtitle, { marginTop: 2 }]} numberOfLines={1}>
                            {item.subtitle}
                          </Text>
                          {isSelected && (
                            <View style={{ alignSelf: 'flex-start', backgroundColor: '#EAB308', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, marginTop: 5 }}>
                              <Text style={{ color: '#0F172A', fontSize: 9, fontWeight: '900', letterSpacing: 0.4 }}>{t('selected_upper', 'SELECIONADO')}</Text>
                            </View>
                          )}
                        </View>
                        <View style={{ flexShrink: 0, alignItems: 'flex-end', justifyContent: 'center' }}>
                          {isCalculatingPrice ? (
                            <SkeletonLoader width={72} height={18} borderRadius={6} />
                          ) : (
                            <Text style={[styles.categoryPriceText, isSelected && styles.categoryPriceTextActive, { fontSize: 15, fontWeight: '900' }]}>
                              {price ? `${price} XOF` : 'Calculando...'}
                            </Text>
                          )}
                          <Text style={{ color: '#10B981', fontSize: 10, fontWeight: '700', marginTop: 2 }}>
                            {driverEta ? `${driverEta} min` : 'Rápido'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {serviceType === 'viagem' && (
                  <SharedRideSelector
                    policy={sharedPolicy}
                    vehicleType={vehicleType}
                    soloPriceXof={
                      backendEstimatesMap[vehicleType]?.priceXOF ??
                      calculateVehiclePrice(vehicleType, estimatedDistance) ??
                      estimatedPrice ??
                      0
                    }
                    isShared={isSharedRide}
                    seatsRequested={seatsRequested}
                    onChangeMode={(shared) => {
                      setIsSharedRide(shared);
                      if (!shared) setSeatsRequested(1);
                    }}
                    onChangeSeats={(seats) => setSeatsRequested(seats)}
                  />
                )}
              </View>
            )}

            {/* 🔴 BARRA INFERIOR DE ESCOLHA DE VEÍCULO COM BOTÃO CANCELAR */}
            <View style={{
              paddingTop: 14,
              paddingBottom: Math.max(insets?.bottom || 0, Platform.OS === 'android' ? 48 : 20),
              borderTopWidth: 1,
              borderTopColor: 'rgba(148, 163, 184, 0.2)',
              backgroundColor: '#070C17',
              flexDirection: 'row',
              gap: 10
            }}>
              <TouchableOpacity
                style={styles.cancelButtonOutline}
                onPress={() => setBookingStep('ADDRESS')}
                activeOpacity={0.8}
              >
                <Text style={styles.cancelButtonOutlineText}>{t('cancel', 'Cancelar')}</Text>
              </TouchableOpacity>

              <View style={{ flex: 1.85 }}>
                <GlowingButton
                  title={t('continue_to_payment', 'Continuar para Pagamento ➔')}
                  onPress={() => setBookingStep('PAYMENT')}
                  isGlowEnabled={isBorderGlowEnabled}
                  style={{ height: 52 }}
                />
              </View>
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      
      {/* 🏠 MODAL DE CADASTRO DE MORADIA / TRABALHO SINCRONIZADO COM ADMIN */}
      <Modal
        visible={favoriteModalType !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setFavoriteModalType(null)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.72)', justifyContent: 'flex-end' }}>
          <View style={{
            backgroundColor: '#0B1220',
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingHorizontal: 18,
            paddingTop: 14,
            paddingBottom: Math.max((insets?.bottom || 0) + 18, 24),
            borderTopWidth: 1.5,
            borderColor: 'rgba(234, 179, 8, 0.35)',
            maxHeight: '88%',
          }}>
            <View style={{ alignItems: 'center', marginBottom: 10 }}>
              <View style={{ width: 42, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.28)' }} />
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: '#EAB308', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={favoriteModalType === 'work' ? 'briefcase' : 'home'} size={18} color="#0F172A" />
                </View>
                <View>
                  <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '900' }}>
                    {favoriteModalType === 'work' ? 'Cadastrar Endereço de Trabalho' : 'Cadastrar Endereço de Moradia'}
                  </Text>
                  <Text style={{ color: '#94A3B8', fontSize: 11 }}>
                    Sincronizado com ruas do Admin e entregas automáticas
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setFavoriteModalType(null)} style={{ padding: 6 }}>
                <Ionicons name="close" size={22} color="#CBD5E1" />
              </TouchableOpacity>
            </View>

            <Text style={{ color: '#E2E8F0', fontSize: 12, fontWeight: '700', marginBottom: 6 }}>
              Rua, Avenida ou Bairro (Catálogo Admin ou Manual)
            </Text>
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: '#162238',
              borderRadius: 14,
              borderWidth: 1,
              borderColor: 'rgba(234, 179, 8, 0.35)',
              paddingHorizontal: 12,
              marginBottom: 10,
            }}>
              <Ionicons name="search" size={16} color="#EAB308" style={{ marginRight: 8 }} />
              <TextInput
                value={favSearchQuery}
                onChangeText={(txt) => {
                  setFavSearchQuery(txt);
                  handleMapboxSearch(txt);
                }}
                placeholder="Ex: Bairro Militar, Av. Amílcar Cabral..."
                placeholderTextColor="#64748B"
                style={{ flex: 1, color: '#FFFFFF', fontSize: 14, paddingVertical: 11 }}
              />
              {favSearchQuery.length > 0 && (
                <TouchableOpacity onPress={() => { setFavSearchQuery(''); setFavSelectedCoords(null); }}>
                  <Ionicons name="close-circle" size={18} color="#64748B" />
                </TouchableOpacity>
              )}
            </View>

            {/* Sugestões sincronizadas do banco oficial de ruas/bairros do Admin */}
            <ScrollView style={{ maxHeight: 150, marginBottom: 10 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {(favSearchQuery.trim().length > 0
                ? (searchResults.length > 0
                    ? searchResults
                    : allBissauPlaces.filter(p => p.description.toLowerCase().includes(favSearchQuery.toLowerCase())))
                : allBissauPlaces.slice(0, 6)
              ).slice(0, 6).map((place) => (
                <TouchableOpacity
                  key={place.id}
                  onPress={() => {
                    setFavSearchQuery(place.description);
                    setFavNeighborhood(place.description);
                    setFavSelectedCoords({ latitude: place.latitude, longitude: place.longitude });
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 9,
                    paddingHorizontal: 10,
                    borderRadius: 12,
                    backgroundColor: favSearchQuery === place.description ? 'rgba(234, 179, 8, 0.16)' : 'rgba(255,255,255,0.04)',
                    marginBottom: 6,
                    gap: 8,
                  }}
                >
                  <Ionicons name="location" size={15} color="#EAB308" />
                  <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                    {place.description}
                  </Text>
                  <Text style={{ color: '#10B981', fontSize: 10, fontWeight: '800' }}>Admin</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={{ color: '#E2E8F0', fontSize: 12, fontWeight: '700', marginBottom: 6 }}>
              Ponto de Referência / Casa / Portão (Opcional)
            </Text>
            <TextInput
              value={favReference}
              onChangeText={setFavReference}
              placeholder="Ex: Perto da Padaria Central, portão verde nº 12"
              placeholderTextColor="#64748B"
              style={{
                backgroundColor: '#162238',
                borderRadius: 14,
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.14)',
                color: '#FFFFFF',
                fontSize: 13.5,
                paddingHorizontal: 12,
                paddingVertical: 10,
                marginBottom: 10,
              }}
            />

            {pickupCoords && (
              <TouchableOpacity
                onPress={() => {
                  setFavSelectedCoords({ latitude: pickupCoords.latitude, longitude: pickupCoords.longitude });
                  if (!favSearchQuery.trim() && pickupAddress) setFavSearchQuery(pickupAddress);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(16, 185, 129, 0.14)',
                  borderWidth: 1,
                  borderColor: 'rgba(16, 185, 129, 0.45)',
                  borderRadius: 12,
                  paddingVertical: 9,
                  marginBottom: 12,
                  gap: 6,
                }}
              >
                <Ionicons name="locate" size={16} color="#34D399" />
                <Text style={{ color: '#34D399', fontSize: 12.5, fontWeight: '800' }}>
                  {favSelectedCoords ? 'Localização GPS vinculada ✓' : 'Vincular minha posição GPS atual'}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={async () => {
                const cleanAddr = favSearchQuery.trim();
                if (!cleanAddr) return;
                const matchedAdmin = allBissauPlaces.find(
                  p => p.description.toLowerCase().includes(cleanAddr.toLowerCase()) || cleanAddr.toLowerCase().includes(p.description.toLowerCase())
                );
                const coords = favSelectedCoords
                  || (matchedAdmin ? { latitude: matchedAdmin.latitude, longitude: matchedAdmin.longitude } : null)
                  || pickupCoords
                  || { latitude: 11.8636, longitude: -15.5977 };

                const targetType = favoriteModalType || 'home';
                await saveFavoritePlace(targetType, {
                  address: cleanAddr,
                  neighborhood: favNeighborhood || matchedAdmin?.description || cleanAddr,
                  referencePoint: favReference.trim() || undefined,
                  latitude: coords.latitude,
                  longitude: coords.longitude,
                });
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                setFavoriteModalType(null);
              }}
              activeOpacity={0.85}
              style={{
                backgroundColor: '#EAB308',
                borderRadius: 16,
                paddingVertical: 14,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: '#0F172A', fontSize: 14.5, fontWeight: '900' }}>
                Salvar e Sincronizar para Entregas
              </Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 🌐 MODAL DE IDIOMAS TRANSLÚCIDO */}
      <Modal visible={langModalVisible} transparent animationType="slide" onRequestClose={() => setLangModalVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View style={styles.modalOverlayInner}>
              <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
                <View style={[styles.modalContainer, { paddingBottom: Math.max((insets?.bottom || 0) + 16, 20) }]}>
                  <Text style={styles.modalTitle}>{t('select_language', 'Selecione o Idioma')}</Text>
                  {LANGUAGES.map((lang) => (
                    <TouchableOpacity
                      key={lang.code}
                      style={styles.langOption}
                      onPress={() => changeLanguage(lang.code)}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.langOptionText}>{lang.label}</Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity
                    style={styles.closeButton}
                    onPress={() => setLangModalVisible(false)}
                    activeOpacity={0.8}
                  >
                    <Text style={{ color: '#EF4444', fontWeight: 'bold' }}>{t('back_btn', 'Fechar')}</Text>
                  </TouchableOpacity>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </Modal>

      {/* 📍 MODAL DE PERMISSÃO DE GPS TRANSLÚCIDO */}
      <Modal visible={isLocationSettingsVisible} animationType="slide" transparent onRequestClose={() => setIsLocationSettingsVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View style={styles.modalOverlayInner}>
              <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
                <View style={[styles.locationModalCard, { paddingBottom: Math.max((insets?.bottom || 0) + 16, 20) }]}>
                  <View style={styles.locationIconBg}>
                    <Ionicons name="location" size={32} color="#EAB308" />
                  </View>
                  <Text style={styles.locationModalTitle}>{t('location_needed_title', 'Localização Necessária')}</Text>
                  <Text style={styles.locationModalText}>
                    {locationError || t('location_needed_desc', 'Para encontrar motoristas rapidamente e garantir sua segurança, precisamos que ative o GPS e permita o acesso no seu celular.')}
                  </Text>

                  <TouchableOpacity
                    style={[styles.requestButton, { width: '100%', marginBottom: 12 }]}
                    onPress={() => Linking.openSettings()}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.requestButtonText}>{t('open_settings', 'Abrir Configurações')}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.cancelButtonOutline}
                    onPress={() => getCurrentLocationWithFallback(true)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.cancelButtonOutlineText}>{t('try_again', 'Já ativei / Tentar novamente')}</Text>
                  </TouchableOpacity>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </Modal>

      {/* 📑 MENU LATERAL DRAWER TRANSLÚCIDO */}
      <Modal visible={isMenuVisible} animationType="fade" transparent statusBarTranslucent onRequestClose={() => setIsMenuVisible(false)}>
        <View style={styles.menuOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setIsMenuVisible(false)} />
          <View style={[styles.menuDrawer, { paddingTop: Math.max((insets?.top || 0) + 16, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 10 : 20), paddingBottom: Math.max((insets?.bottom || 0) + 16, 20) }]}>
            <View style={styles.menuHeader}>
              <TouchableOpacity
                onPress={() => setIsMenuVisible(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={{ position: 'absolute', top: 12, right: 0, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center', zIndex: 10 }}
              >
                <Ionicons name="close" size={20} color="#F8FAFC" />
              </TouchableOpacity>
              <View style={styles.avatarPlaceholderLarge}>
                {user?.profilePicture ? (
                  <Image source={{ uri: formatPhotoUrl(user.profilePicture) }} style={{ width: '100%', height: '100%', borderRadius: 30 }} />
                ) : (
                  <Ionicons name="person" size={32} color="#0F172A" />
                )}
              </View>
              <Text style={styles.menuUserName}>{user?.fullName || t('passenger', 'Passageiro')}</Text>
              <Text style={styles.menuUserPhone}>{user?.phone || ''}</Text>
            </View>

            <View style={styles.menuItems}>
              <TouchableOpacity
                style={styles.menuItem}
                onPress={toggleBorderGlow}
                activeOpacity={0.7}
              >
                <Ionicons
                  name="flash-outline"
                  size={20}
                  color={isBorderGlowEnabled ? "#EAB308" : "#94A3B8"}
                />
                <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingRight: 8 }}>
                  <Text style={styles.menuItemText}>{t('light_beam_effect', 'Efeito Raio Luminoso')}</Text>
                  <View style={{
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                    borderRadius: 10,
                    backgroundColor: isBorderGlowEnabled ? '#EAB308' : '#334155'
                  }}>
                    <Text style={{ fontSize: 10, fontWeight: 'bold', color: isBorderGlowEnabled ? '#0F172A' : '#FFF' }}>
                      {isBorderGlowEnabled ? 'LIGADO' : 'DESLIGADO'}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={toggleVoiceAssist}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={isVoiceAssistEnabled ? "volume-high-outline" : "volume-mute-outline"}
                  size={20}
                  color={isVoiceAssistEnabled ? "#EAB308" : "#94A3B8"}
                />
                <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingRight: 8 }}>
                  <Text style={styles.menuItemText}>{t('voice_assist', 'Assistência por Voz')}</Text>
                  <View style={{
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                    borderRadius: 10,
                    backgroundColor: isVoiceAssistEnabled ? '#EAB308' : '#334155'
                  }}>
                    <Text style={{ fontSize: 10, fontWeight: 'bold', color: isVoiceAssistEnabled ? '#0F172A' : '#FFF' }}>
                      {isVoiceAssistEnabled ? 'LIGADO' : 'DESLIGADO'}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setIsMenuVisible(false);
                  navigation.navigate('Profile');
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="person-outline" size={20} color="#F8FAFC" />
                <Text style={styles.menuItemText}>{t('my_profile', 'Meu Perfil')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setIsMenuVisible(false);
                  navigation.navigate('Wallet');
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="wallet-outline" size={20} color="#EAB308" />
                <Text style={styles.menuItemText}>{t('wallet_and_payments', 'Carteira & Pagamentos')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setIsMenuVisible(false);
                  navigation.navigate('RideHistory');
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="time-outline" size={20} color="#F8FAFC" />
                <Text style={styles.menuItemText}>{t('my_rides', 'Minhas Corridas')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setIsMenuVisible(false);
                  navigation.navigate('EmergencyContacts');
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="shield-checkmark-outline" size={20} color="#F8FAFC" />
                <Text style={styles.menuItemText}>{t('emergency_contacts', 'Contatos de Emergência')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setIsMenuVisible(false);
                  navigation.navigate('HelpCenter');
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="help-buoy-outline" size={20} color="#F8FAFC" />
                <Text style={styles.menuItemText}>{t('help_center', 'Central de Ajuda')}</Text>
              </TouchableOpacity>

              <View style={styles.menuDivider} />

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setIsMenuVisible(false);
                  signOut();
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="log-out-outline" size={20} color="#EF4444" />
                <Text style={[styles.menuItemText, { color: '#EF4444' }]}>{t('logout', 'Sair da Conta')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 🔀 MODAL DE BUSCA PROFISSIONAL DE ENDEREÇOS (PADRÃO UBER/BOLT) */}
      <Modal
        visible={isSearchModalVisible}
        animationType="fade"
        transparent={false}
        onRequestClose={() => {
          Keyboard.dismiss();
          setIsSearchModalVisible(false);
        }}
      >
        <View
          style={[
            styles.searchModalContainer,
            {
              paddingTop: Math.max((insets?.top || 0) + 6, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 16),
            },
          ]}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={{ flex: 1 }}
          >
            {/* CABEÇALHO COMPACTO */}
            <View style={styles.searchHeader}>
              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setIsSearchModalVisible(false);
                }}
                style={styles.backButton}
                activeOpacity={0.75}
              >
                <Ionicons name="arrow-back" size={20} color="#F8FAFC" />
              </TouchableOpacity>

              <View style={styles.searchHeaderCenter}>
                <Text style={styles.searchHeaderTitle}>{t('set_route', 'Definir Trajeto')}</Text>
              </View>

              <TouchableOpacity
                style={styles.passengerSelector}
                onPress={() => setIsGuestModalVisible(true)}
                activeOpacity={0.8}
              >
                <Ionicons name="person" size={12} color="#EAB308" style={{ marginRight: 5 }} />
                <Text style={styles.passengerSelectorText} numberOfLines={1}>
                  {isForAnotherPerson ? (guestName || 'Outra Pessoa') : t('for_me', 'Para mim')}
                </Text>
                <Ionicons name="chevron-down" size={12} color="#EAB308" style={{ marginLeft: 4 }} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              {/* CARTÃO UNIFICADO DE ROTA COMPACTO */}
              <View style={styles.routePlannerCard}>
                <View style={styles.routePlannerBody}>
                  {/* COLUNA DA LINHA DO TRAJETO */}
                  <View style={styles.routeTimelineCol}>
                    <View style={styles.routeDotPickupOuter}>
                      <View style={styles.routeDotPickupInner} />
                    </View>
                    <View
                      style={[
                        styles.routeConnectorLine,
                        { height: showReferenceFields ? 66 : 32 },
                      ]}
                    />
                    {showExtraStop && (
                      <>
                        <View style={styles.routeDotStopOuter}>
                          <View style={styles.routeDotStopInner} />
                        </View>
                        <View
                          style={[
                            styles.routeConnectorLine,
                            { height: showReferenceFields ? 66 : 32 },
                          ]}
                        />
                      </>
                    )}
                    <View style={styles.routeDotDropoffOuter}>
                      <View style={styles.routeDotDropoffInner} />
                    </View>
                  </View>

                  {/* COLUNA DOS CAMPOS DE ENDEREÇO */}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    {/* EMBARQUE */}
                    <View style={styles.routeStepBlock}>
                      <View
                        style={[
                          styles.mapboxSearchInputWrapper,
                          searchType === 'pickup' ? styles.mapboxInputFocusedPickup : styles.mapboxInputIdle,
                        ]}
                      >
                        <TextInput
                          ref={pickupInputRef}
                          style={styles.mapboxSearchInput}
                          placeholder={t('pickup_location', 'Local de partida')}
                          placeholderTextColor="#94A3B8"
                          value={searchType === 'pickup' ? searchQuery : pickupAddress}
                          autoCorrect={false}
                          returnKeyType="next"
                          onFocus={() => {
                            setSearchType('pickup');
                            const isPlaceholder = !pickupAddress || pickupAddress.trim().toLowerCase() === 'local de partida';
                            const cleanVal = isPlaceholder ? '' : pickupAddress;
                            setSearchQuery(cleanVal);
                            if (cleanVal.trim().length > 0) {
                              handleMapboxSearch(cleanVal);
                            }
                          }}
                          onChangeText={(text) => {
                            isManualPickupRef.current = true;
                            setSearchQuery(text);
                            handleMapboxSearch(text);
                          }}
                        />

                        {(searchType === 'pickup' ? searchQuery : pickupAddress) ? (
                          <TouchableOpacity
                            onPress={() => {
                              isManualPickupRef.current = true;
                              setSearchType('pickup');
                              setSearchQuery('');
                              setPickupAddress('');
                              setPickupCoords(null);
                              setSearchResults([]);
                              setTimeout(() => pickupInputRef.current?.focus(), 60);
                            }}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                            style={{ marginLeft: 6 }}
                          >
                            <Ionicons name="close-circle" size={18} color="#94A3B8" />
                          </TouchableOpacity>
                        ) : null}

                        {isSearchingMapbox && searchType === 'pickup' ? (
                          <ActivityIndicator size="small" color="#EAB308" style={{ marginLeft: 6 }} />
                        ) : (
                          <TouchableOpacity
                            onPress={() => {
                              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                              isManualPickupRef.current = false;
                              setSearchQuery('');
                              setSearchResults([]);
                              getCurrentLocationWithFallback(true);
                            }}
                            style={styles.inlineGpsChip}
                            activeOpacity={0.75}
                          >
                            <Ionicons name="locate" size={12} color="#FACC15" />
                            <Text style={styles.inlineGpsChipText}>GPS</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {showReferenceFields && (
                        <View style={styles.referenceInputContainer}>
                          <Ionicons name="compass-outline" size={13} color="#EAB308" style={{ marginRight: 6 }} />
                          <TextInput
                            style={styles.referenceTextInput}
                            placeholder={t('ref_pickup_short_ph', 'Ref. partida (ex: em frente ao mercado)')}
                            placeholderTextColor="#94A3B8"
                            value={pickupReferencePoint}
                            onChangeText={setPickupReferencePoint}
                            maxLength={80}
                          />
                        </View>
                      )}
                    </View>

                    {/* PARADA EXTRA */}
                    {showExtraStop && (
                      <View style={styles.routeStepBlock}>
                        <View
                          style={[
                            styles.mapboxSearchInputWrapper,
                            searchType === 'extraStop' ? styles.mapboxInputFocusedStop : styles.mapboxInputIdle,
                          ]}
                        >
                          <TextInput
                            style={styles.mapboxSearchInput}
                            placeholder={t('intermediate_stop_ph', 'Parada intermediária...')}
                            placeholderTextColor="#94A3B8"
                            value={searchType === 'extraStop' ? searchQuery : extraStopAddress}
                            autoCorrect={false}
                            returnKeyType="next"
                            onFocus={() => {
                              setSearchType('extraStop');
                              setSearchQuery(extraStopAddress);
                            }}
                            onChangeText={(text) => {
                              setSearchQuery(text);
                              handleMapboxSearch(text);
                            }}
                          />
                          {isSearchingMapbox && searchType === 'extraStop' ? (
                            <ActivityIndicator size="small" color="#3B82F6" style={{ marginLeft: 6 }} />
                          ) : (searchType === 'extraStop' ? searchQuery : extraStopAddress) ? (
                            <TouchableOpacity
                              onPress={() => {
                                setSearchQuery('');
                                setExtraStopAddress('');
                                setExtraStopCoords(null);
                              }}
                              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                              style={{ marginLeft: 6 }}
                            >
                              <Ionicons name="close-circle" size={18} color="#94A3B8" />
                            </TouchableOpacity>
                          ) : null}

                          <TouchableOpacity
                            style={styles.inlineRemoveStopBtn}
                            onPress={() => {
                              setShowExtraStop(false);
                              setExtraStopAddress('');
                              setExtraStopCoords(null);
                              setExtraStopReferencePoint('');
                              setSearchType('dropoff');
                            }}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                          >
                            <Ionicons name="trash-outline" size={14} color="#F87171" />
                          </TouchableOpacity>
                        </View>

                        {showReferenceFields && (
                          <View style={styles.referenceInputContainer}>
                            <Ionicons name="compass-outline" size={13} color="#3B82F6" style={{ marginRight: 6 }} />
                            <TextInput
                              style={styles.referenceTextInput}
                              placeholder={t('ref_stop_optional_ph', 'Ref. parada (opcional)')}
                              placeholderTextColor="#94A3B8"
                              value={extraStopReferencePoint}
                              onChangeText={setExtraStopReferencePoint}
                              maxLength={80}
                            />
                          </View>
                        )}
                      </View>
                    )}

                    {/* DESTINO FINAL */}
                    <View style={{ marginBottom: 0 }}>
                      <View
                        style={[
                          styles.mapboxSearchInputWrapper,
                          searchType === 'dropoff' ? styles.mapboxInputFocusedDropoff : styles.mapboxInputIdle,
                        ]}
                      >
                        <TextInput
                          ref={dropoffInputRef}
                          style={styles.mapboxSearchInput}
                          placeholder={t('where_to', 'Para onde vamos?')}
                          placeholderTextColor="#94A3B8"
                          value={searchType === 'dropoff' ? searchQuery : dropoffAddress}
                          autoCorrect={false}
                          returnKeyType="search"
                          onFocus={() => {
                            setSearchType('dropoff');
                            setSearchQuery(dropoffAddress);
                            if (dropoffAddress && dropoffAddress.trim().length > 0) {
                              handleMapboxSearch(dropoffAddress);
                            }
                          }}
                          onChangeText={(text) => {
                            setSearchQuery(text);
                            handleMapboxSearch(text);
                          }}
                        />
                        {isSearchingMapbox && searchType === 'dropoff' ? (
                          <ActivityIndicator size="small" color="#EF4444" style={{ marginLeft: 6 }} />
                        ) : (searchType === 'dropoff' ? searchQuery : dropoffAddress) ? (
                          <TouchableOpacity
                            onPress={() => {
                              setSearchQuery('');
                              setDropoffAddress('');
                              setDropoffCoords(null);
                            }}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                            style={{ marginLeft: 6 }}
                          >
                            <Ionicons name="close-circle" size={18} color="#94A3B8" />
                          </TouchableOpacity>
                        ) : null}
                      </View>

                      {showReferenceFields && (
                        <View style={styles.referenceInputContainer}>
                          <Ionicons name="compass-outline" size={13} color="#EF4444" style={{ marginRight: 6 }} />
                          <TextInput
                            style={styles.referenceTextInput}
                            placeholder={t('ref_dest_short_ph', 'Ref. destino (ex: portão azul)')}
                            placeholderTextColor="#94A3B8"
                            value={dropoffReferencePoint}
                            onChangeText={setDropoffReferencePoint}
                            maxLength={80}
                          />
                        </View>
                      )}
                    </View>
                  </View>
                </View>

                {/* RODAPÉ DO CARTÃO DE ROTA */}
                <View style={styles.routeCardFooter}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {!showExtraStop && (
                      <TouchableOpacity
                        style={styles.addStopPillBtn}
                        activeOpacity={0.8}
                        onPress={() => {
                          setShowExtraStop(true);
                          setSearchType('extraStop');
                          setSearchQuery('');
                        }}
                      >
                        <Ionicons name="add-circle" size={14} color="#FACC15" />
                        <Text style={styles.addStopPillText}>{t('stop_pill', 'Parada')}</Text>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      style={[
                        styles.addStopPillBtn,
                        showReferenceFields && {
                          backgroundColor: 'rgba(234, 179, 8, 0.16)',
                          borderColor: 'rgba(234, 179, 8, 0.4)',
                        },
                      ]}
                      activeOpacity={0.8}
                      onPress={() => setShowReferenceFields((prev) => !prev)}
                    >
                      <Ionicons
                        name={showReferenceFields ? 'chevron-up' : 'compass-outline'}
                        size={14}
                        color={showReferenceFields ? '#FACC15' : '#94A3B8'}
                      />
                      <Text
                        style={[
                          styles.addStopPillText,
                          { color: showReferenceFields ? '#FACC15' : '#E2E8F0' },
                        ]}
                      >
                        {showReferenceFields ? 'Ocultar ref.' : '+ Referência'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {Boolean(pickupCoords && dropoffAddress.trim()) && (
                    <TouchableOpacity
                      style={styles.confirmRouteMiniBtn}
                      activeOpacity={0.85}
                      onPress={() => {
                        Keyboard.dismiss();
                        setIsSearchModalVisible(false);
                        setBookingStep('SERVICE_AND_PRICE');
                      }}
                    >
                      <Text style={styles.confirmRouteMiniBtnText}>{t('confirm', 'Confirmar')}</Text>
                      <Ionicons name="arrow-forward" size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              <ScrollView
                style={{ flex: 1 }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: Math.max((insets?.bottom || 0) + 32, 48) }}
              >
                {searchQuery.trim().length === 0 ? (
                  <View>


                    {recentSearches.length > 0 && (
                      <View style={{ marginBottom: 16 }}>
                        <View style={styles.sectionHeaderRow}>
                          <Text style={styles.sectionHeaderTitle}>{t('recent_searches', 'Pesquisas Recentes')}</Text>
                        </View>
                        <View style={styles.resultsListCard}>
                          {recentSearches.map((item, idx) => (
                            <View
                              key={item.id}
                              style={[
                                styles.recentItemRow,
                                idx < recentSearches.length - 1 && styles.listRowDivider
                              ]}
                            >
                              <TouchableOpacity
                                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 }}
                                activeOpacity={0.75}
                                onPress={() => {
                                  if (searchType === 'pickup') {
                                    isManualPickupRef.current = true;
                                    setPickupAddress(item.description);
                                    setPickupCoords({ latitude: item.latitude, longitude: item.longitude });
                                  } else if (searchType === 'extraStop') {
                                    setExtraStopAddress(item.description);
                                    setExtraStopCoords({ latitude: item.latitude, longitude: item.longitude });
                                  } else {
                                    setDropoffAddress(item.description);
                                    setDropoffCoords({ latitude: item.latitude, longitude: item.longitude });
                                    setIsSearchModalVisible(false);
                                    setBookingStep('SERVICE_AND_PRICE');
                                  }
                                }}
                              >
                                <View style={styles.resultIconBadgeMuted}>
                                  <Ionicons name="time-outline" size={17} color="#94A3B8" />
                                </View>
                                <Text style={styles.recentText} numberOfLines={3}>{item.description}</Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                onPress={() => removeRecentSearch(item.id)}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                style={{ paddingLeft: 8 }}
                              >
                                <Ionicons name="close-circle" size={18} color="#94A3B8" />
                              </TouchableOpacity>
                            </View>
                          ))}
                        </View>
                      </View>
                    )}

                    <View style={{ marginTop: 18 }}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={styles.sectionHeaderTitle}>{t('suggested_neighborhoods', 'Bairros & Pontos Sugeridos')}</Text>
                        <Text style={styles.sectionHeaderHint}>{t('type_above_see_all', 'Digite acima para ver todos')}</Text>
                      </View>
                      <View style={styles.resultsListCard}>
                        {allBissauPlaces.slice(0, 6).map((bairro, idx, arr) => (
                          <TouchableOpacity
                            key={bairro.id}
                            style={[
                              styles.searchResultItem,
                              idx < arr.length - 1 && styles.listRowDivider
                            ]}
                            activeOpacity={0.75}
                            onPress={() => {
                              if (searchType === 'pickup') {
                                isManualPickupRef.current = true;
                                setPickupAddress(bairro.description);
                                setPickupCoords({ latitude: bairro.latitude, longitude: bairro.longitude });
                                if (cameraRef.current) {
                                  cameraRef.current.setCamera({
                                    centerCoordinate: [bairro.longitude, bairro.latitude],
                                    zoomLevel: 15,
                                    animationDuration: 800,
                                  });
                                }
                                setSearchType(showExtraStop && !extraStopCoords ? 'extraStop' : 'dropoff');
                                setSearchQuery('');
                                setSearchResults([]);
                                setTimeout(() => dropoffInputRef.current?.focus(), 120);
                              } else if (searchType === 'extraStop') {
                                setExtraStopAddress(bairro.description);
                                setExtraStopCoords({ latitude: bairro.latitude, longitude: bairro.longitude });
                                setSearchType('dropoff');
                                setSearchQuery('');
                                setSearchResults([]);
                              } else {
                                setDropoffAddress(bairro.description);
                                setDropoffCoords({ latitude: bairro.latitude, longitude: bairro.longitude });
                                setIsSearchModalVisible(false);
                                setBookingStep('SERVICE_AND_PRICE');
                              }
                            }}
                          >
                            <View style={styles.resultIconBadgeGold}>
                              <Ionicons name="location" size={16} color="#EAB308" />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.searchResultText} numberOfLines={3}>{bairro.description}</Text>
                              <Text style={styles.searchResultSub}>Bissau • Guiné-Bissau</Text>
                            </View>
                            <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={{ marginTop: 4 }}>
                    <View style={styles.sectionHeaderRow}>
                      <Text style={styles.sectionHeaderTitle}>{t('search_results', 'Resultados da Busca')}</Text>
                      {isSearchingMapbox && <Text style={styles.sectionHeaderHint}>{t('searching_dots', 'Buscando...')}</Text>}
                    </View>
                    <View style={styles.resultsListCard}>
                      {!isSearchingMapbox && searchResults.length === 0 && (
                        <View style={[styles.searchResultItem, { opacity: 0.85 }]}>
                          <View style={styles.resultIconBadgeMuted}>
                            <Ionicons name="search-outline" size={16} color="#94A3B8" />
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.searchResultText}>{t('no_exact_address', 'Nenhum endereço exato encontrado')}</Text>
                            <Text style={styles.searchResultSub}>{t('try_neighborhood_hint', 'Tente o nome do bairro ou ponto próximo')}</Text>
                          </View>
                        </View>
                      )}
                      {searchResults.map((item, idx) => (
                        <TouchableOpacity
                          key={item.id}
                          style={[
                            styles.searchResultItem,
                            idx < searchResults.length - 1 && styles.listRowDivider
                          ]}
                          activeOpacity={0.75}
                          onPress={() => {
                            if (searchType === 'pickup') {
                              isManualPickupRef.current = true;
                              setPickupAddress(item.description);
                              setPickupCoords({ latitude: item.latitude, longitude: item.longitude });
                              if (cameraRef.current) {
                                cameraRef.current.setCamera({
                                  centerCoordinate: [item.longitude, item.latitude],
                                  zoomLevel: 15,
                                  animationDuration: 800,
                                });
                              }
                              setSearchType(showExtraStop && !extraStopCoords ? 'extraStop' : 'dropoff');
                              setSearchQuery('');
                              setSearchResults([]);
                            } else if (searchType === 'extraStop') {
                              setExtraStopAddress(item.description);
                              setExtraStopCoords({ latitude: item.latitude, longitude: item.longitude });
                              setSearchType('dropoff');
                              setSearchQuery('');
                              setSearchResults([]);
                            } else {
                              const selectedFeature = {
                                id: `recent_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                                description: item.description,
                                latitude: item.latitude,
                                longitude: item.longitude,
                              };
                              saveToRecentSearches(selectedFeature);
                              setDropoffAddress(item.description);
                              setDropoffCoords({ latitude: item.latitude, longitude: item.longitude });
                              setIsSearchModalVisible(false);
                              setBookingStep('SERVICE_AND_PRICE');
                            }
                          }}
                        >
                          <View style={styles.resultIconBadgeGold}>
                            <Ionicons name="location" size={16} color="#EAB308" />
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.searchResultText} numberOfLines={3}>{item.description}</Text>
                          </View>
                          <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* 👤 MODAL: VIAGEM PARA OUTRA PESSOA TRANSLÚCIDO */}
      <Modal
        visible={isGuestModalVisible}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => {
          Keyboard.dismiss();
          setIsGuestModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end' }}
            keyboardShouldPersistTaps="handled"
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            <TouchableOpacity
              style={{ flex: 1, minHeight: 80 }}
              activeOpacity={1}
              onPress={() => {
                Keyboard.dismiss();
                setIsGuestModalVisible(false);
              }}
            />
            <View style={[styles.modalContainer, { paddingBottom: Math.max((insets?.bottom || 0) + 16, 20) }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <Text style={styles.modalTitle}>{t('ride_for_another_person', 'Viagem para Outra Pessoa')}</Text>
                <TouchableOpacity
                  onPress={() => {
                    Keyboard.dismiss();
                    setIsGuestModalVisible(false);
                  }}
                >
                  <Ionicons name="close-circle" size={24} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              <Text style={{ color: '#94A3B8', fontSize: 13, marginBottom: 16 }}>
                O motorista receberá o nome e o número de telefone do passageiro para facilitá-lo no momento do embarque.
              </Text>

              <Text style={styles.inputLabel}>{t('passenger_name_label', 'Nome do Passageiro')}</Text>
              <View style={[styles.phoneInputContainer, { marginBottom: 12 }]}>
                <Ionicons name="person-outline" size={18} color="#94A3B8" style={{ marginLeft: 12 }} />
                <TextInput
                  style={styles.phoneInput}
                  placeholder="Ex: Mamadou Djalo"
                  placeholderTextColor="#94A3B8"
                  returnKeyType="next"
                  autoCapitalize="words"
                  value={guestName}
                  onChangeText={setGuestName}
                />
              </View>

              <Text style={styles.inputLabel}>{t('passenger_phone_gb', 'Telefone do Passageiro (Guiné-Bissau)')}</Text>
              <View style={[styles.phoneInputContainer, { marginBottom: 20 }]}>
                <Ionicons name="call-outline" size={18} color="#94A3B8" style={{ marginLeft: 12 }} />
                <TextInput
                  style={styles.phoneInput}
                  placeholder="Ex: 955000000"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  returnKeyType="done"
                  onSubmitEditing={() => Keyboard.dismiss()}
                  value={guestPhone}
                  onChangeText={(tVal) => setGuestPhone(tVal.replace(/[^0-9]/g, ''))}
                  maxLength={12}
                />
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  style={[styles.cancelButtonOutline, { flex: 1 }]}
                  onPress={() => {
                    Keyboard.dismiss();
                    setIsForAnotherPerson(false);
                    setGuestName('');
                    setGuestPhone('');
                    setIsGuestModalVisible(false);
                  }}
                >
                  <Text style={styles.cancelButtonOutlineText}>{t('remove_btn', 'Remover')}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.requestButton, { flex: 1 }]}
                  onPress={() => {
                    if (guestName.trim() && guestPhone.trim()) {
                      Keyboard.dismiss();
                      setIsForAnotherPerson(true);
                      setIsGuestModalVisible(false);
                    } else {
                      showTopNotice('Preencha os dados', 'Informe o nome e número do passageiro.');
                    }
                  }}
                >
                  <Text style={styles.requestButtonText}>{t('save_btn', 'Salvar')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* 🛡️ CARTÃO DE PERFIL VERIFICADO DO MOTORISTA */}
      {showDriverProfileModal && driverInfo && (
        <Modal
          visible={showDriverProfileModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowDriverProfileModal(false)}
        >
          <View style={{ flex: 1, backgroundColor: 'rgba(6, 11, 20, 0.78)', justifyContent: 'flex-end' }}>
            <View style={{
              backgroundColor: '#111A2E', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.22)',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 24,
              paddingBottom: Math.max((insets?.bottom || 0) + 20, 28),
            }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0E2421', borderWidth: 1, borderColor: 'rgba(0, 224, 164, 0.35)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 }}>
                  <Ionicons name="shield-checkmark" size={15} color="#34D399" />
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#34D399' }}>{t('verified_driver_badge', 'MOTORISTA VERIFICADO NÔ BAI 245')}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowDriverProfileModal(false)}
                  style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#162238', justifyContent: 'center', alignItems: 'center' }}
                >
                  <Ionicons name="close" size={20} color="#CBD5E1" />
                </TouchableOpacity>
              </View>

              <View style={{ alignItems: 'center', marginBottom: 20 }}>
                <Image
                  source={{ uri: driverInfo.photoUrl || driverInfo.profilePicture || 'https://via.placeholder.com/120' }}
                  style={{ width: 88, height: 88, borderRadius: 44, borderWidth: 3, borderColor: '#EAB308', marginBottom: 12 }}
                />
                <Text style={{ fontSize: 20, fontWeight: '900', color: '#F8FAFC' }}>{driverInfo.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#241D0F', borderWidth: 1, borderColor: 'rgba(234, 179, 8, 0.4)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>
                    <Ionicons name="star" size={14} color="#FACC15" />
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#FDE68A' }}>
                      {Number((driverInfo as any)?.rating || 5.0).toFixed(1)} Avaliação
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#162238', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.2)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>
                    <Ionicons name="checkmark-done-circle" size={14} color="#38BDF8" />
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#CBD5E1' }}>{t('active_documents', 'Documentos Ativos')}</Text>
                  </View>
                </View>
              </View>

              <View style={{
                backgroundColor: '#0C1424',
                borderRadius: 18,
                padding: 16,
                borderWidth: 1,
                borderColor: 'rgba(148, 163, 184, 0.2)',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 18,
              }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#94A3B8', textTransform: 'uppercase' }}>{t('registered_vehicle_upper', 'Veículo Cadastrado')}</Text>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#F8FAFC', marginTop: 2 }}>
                    {driverInfo.carModel || 'Veículo Nô Bai 245'}
                  </Text>
                  <Text style={{ fontSize: 13, color: '#CBD5E1', fontWeight: '600', marginTop: 2 }}>
                    Cor: {VEHICLE_COLOR_OPTIONS.find((c) => c.key === resolveVehicleColorKey(driverInfo.carColor))?.label || driverInfo.carColor || 'Padrão'}
                  </Text>
                  <View style={{ alignSelf: 'flex-start', backgroundColor: '#060B14', borderWidth: 1, borderColor: 'rgba(250, 204, 21, 0.45)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, marginTop: 8 }}>
                    <Text style={{ color: '#FACC15', fontSize: 13, fontWeight: '900', letterSpacing: 1.2 }}>
                      {driverInfo.licensePlate?.toUpperCase() || 'SEM PLACA'}
                    </Text>
                  </View>
                </View>
                <Image
                  source={getVehicle3DIconAsset(driverInfo.vehicleType, driverInfo.carColor)}
                  style={{ width: 74, height: 60 }}
                  resizeMode="contain"
                />
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#162238', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.25)', paddingVertical: 14, borderRadius: 14 }}
                  onPress={() => {
                    setShowDriverProfileModal(false);
                    handleShareTrip();
                  }}
                >
                  <Ionicons name="share-social-outline" size={18} color="#F8FAFC" />
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#F8FAFC' }}>{t('share_action', 'Compartilhar')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#EAB308', paddingVertical: 14, borderRadius: 14 }}
                  onPress={() => {
                    setShowDriverProfileModal(false);
                    setUnreadCount(0);
                    setIsChatVisible(true);
                  }}
                >
                  <Ionicons name="chatbubble-ellipses" size={18} color="#0F172A" />
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#0F172A' }}>{t('open_chat', 'Abrir Chat')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* 💬 CHATMODAL DO PASSAGEIRO (montado apenas quando aberto para compatibilidade Web/iOS) */}
      {isChatVisible && (
        <ChatModal
          visible={isChatVisible}
          onClose={() => {
            setIsChatVisible(false);
            setUnreadCount(0); // 🟢 Zera o badge de não lidas ao fechar
          }}
          socket={socket}
          rideId={activeRideId || ''}
          currentRole="passenger"
          currentUserPhoto={user?.profilePicture ? formatPhotoUrl(user.profilePicture) : null}
          otherUserName={driverInfo?.name || 'Motorista'}
          otherUserPhoto={driverInfo?.photoUrl || driverInfo?.profilePicture}
        />
      )}

      {isCallVisible && (
        <InAppCallModal
          visible={isCallVisible}
          onClose={() => setIsCallVisible(false)}
          socket={socket}
          rideId={callRideId || activeRideId || ''}
          currentRole="passenger"
          otherUserName={driverInfo?.name || 'Motorista'}
          otherUserPhoto={driverInfo?.photoUrl || driverInfo?.profilePicture}
          initialDirection={callDirection}
          callLogId={activeCallLogId}
        />
      )}

      {/* 🛡️ CENTRAL DE EMERGÊNCIA SOS */}
      <SOSModal
        visible={showSosModal}
        onClose={() => setShowSosModal(false)}
        currentRideId={activeRideId || undefined}
        rideInfo={{
          driverName: driverInfo?.name,
          licensePlate: driverInfo?.licensePlate,
          carModel: driverInfo?.carModel,
          carColor: driverInfo?.carColor,
          originAddress: pickupAddress,
          destinationAddress: dropoffAddress,
        }}
      />

      {/* 🛑 MODAL DE CANCELAMENTO */}
      <CancelModal
        visible={showCancelModal}
        userType="PASSENGER"
        isPenaltyApplicable={checkPenaltyApplicable()}
        onClose={handleCloseCancelModal}
        onConfirm={handleConfirmCancel}
      />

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

      {/* ⭐ MODAL DE AVALIAÇÃO COM GORJETA */}
      <RatingModal
        visible={showRatingModal}
        targetName={driverInfo?.name || 'Motorista'}
        onSubmit={handleSubmitRating}
      />
    </View>
  );
}

// 🎨 ESTILOS UNIFICADOS COM GLASSMORPHISM E TRANSPARÊNCIA (SISTEMA NÔ BAI 245)
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  loadingText: {
    color: '#F8FAFC',
    fontSize: 15,
    textAlign: 'center',
    marginVertical: 16,
    fontWeight: '500',
  },
  retryLocationBtn: {
    backgroundColor: '#EAB308',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 10,
  },
  floatingHeader: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 20,
  },
  headerBlurWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    borderTopColor: 'rgba(52, 211, 153, 0.35)',
    backgroundColor: 'rgba(8, 15, 29, 0.96)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.62,
    shadowRadius: 20,
    elevation: 14,
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  headerUserInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  avatarPlaceholder: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FACC15',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(254, 249, 195, 0.95)',
    borderBottomWidth: 2,
    borderBottomColor: '#CA8A04',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#EAB308',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 6,
  },
  greetingText: {
    color: '#F8FAFC',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  voiceToggleHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.48,
    shadowRadius: 8,
    elevation: 6,
  },
  langHeaderBtn: {
    backgroundColor: '#162238',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    borderTopColor: 'rgba(248, 250, 252, 0.24)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 7,
    elevation: 5,
  },
  langHeaderBtnText: {
    color: '#EAB308',
    fontSize: 12,
    fontWeight: '800',
  },
  menuIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#162238',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    borderTopColor: 'rgba(248, 250, 252, 0.24)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.48,
    shadowRadius: 8,
    elevation: 6,
  },
  radarWaveCircle: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(234, 179, 8, 0.25)',
    borderWidth: 1.5,
    borderColor: '#EAB308',
  },
  radarCenterPin: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#0B1220',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#EAB308',
    elevation: 6,
  },
  driverMarkerWrapper: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  driverMarkerImage: {
    width: 36,
    height: 36,
  },
  driverEtaBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EAB308',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    marginBottom: 2,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
  },
  driverEtaText: {
    color: '#0F172A',
    fontSize: 10,
    fontWeight: '900',
  },
  pickupMarker: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#0B1220',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#EAB308',
  },
  carMarker: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  centerPinContainer: {
    position: 'absolute',
    top: '42%',
    left: '50%',
    marginLeft: -18,
    marginTop: -36,
    alignItems: 'center',
    zIndex: 10,
  },
  centerPin: {
    alignItems: 'center',
  },
  pinShadow: {
    width: 12,
    height: 4,
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderRadius: 6,
    marginTop: -4,
  },
  floatingSafetyShieldBtn: {
    position: 'absolute',
    right: 16,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0B1220',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#EF4444',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.34,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 15,
  },
  recenterButton: {
    position: 'absolute',
    right: 16,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0B1220',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.3)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.34,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 15,
  },
  favoritesContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    gap: 10,
    zIndex: 15,
  },
  favoriteButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(11, 18, 32, 0.94)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    borderTopColor: 'rgba(248, 250, 252, 0.24)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.55,
    shadowRadius: 12,
    elevation: 8,
    gap: 8,
  },
  favoriteIconBg: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FACC15',
    borderTopWidth: 1,
    borderTopColor: 'rgba(254, 249, 195, 0.95)',
    borderBottomWidth: 1.5,
    borderBottomColor: '#CA8A04',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#EAB308',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.45,
    shadowRadius: 5,
    elevation: 4,
  },
  favoriteText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  pinSecurityBadge: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: '#0B1220',
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#EAB308',
    zIndex: 15,
    gap: 10,
  },
  pinSecurityTextContainer: {
    flex: 1,
  },
  pinSecurityTitle: {
    color: '#EAB308',
    fontSize: 11,
    fontWeight: '800',
  },
  pinSecuritySub: {
    color: '#94A3B8',
    fontSize: 11,
  },
  pinCodeBox: {
    backgroundColor: '#162238',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EAB308',
  },
  pinCodeText: {
    color: '#EAB308',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 2,
  },
  bottomSheetWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 25,
  },
  bottomSheet: {
    backgroundColor: '#080F1D',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 18,
    borderTopWidth: 1.4,
    borderColor: 'rgba(148, 163, 184, 0.20)',
    borderTopColor: 'rgba(52, 211, 153, 0.34)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -14 },
    shadowOpacity: 0.72,
    shadowRadius: 28,
    elevation: 28,
  },
  dragHandlerArea: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 10,
  },
  dragIndicator: {
    width: 36,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.3)',
    borderRadius: 2,
  },
  sheetTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 12,
  },
  mainSearchInput: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131E33',
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderRadius: 20,
    borderWidth: 1.2,
    borderColor: 'rgba(250, 204, 21, 0.46)',
    borderTopColor: 'rgba(248, 250, 252, 0.22)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.52,
    shadowRadius: 14,
    elevation: 8,
  },
  mainSearchText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  referenceInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0C1628',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 40,
    marginTop: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 2,
  },
  referenceTextInput: {
    flex: 1,
    color: '#E2E8F0',
    fontSize: 12.5,
    fontWeight: '500',
    minHeight: 24,
    paddingVertical: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  requestButton: {
    backgroundColor: '#FACC15',
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
    borderTopWidth: 1.4,
    borderTopColor: 'rgba(254, 249, 195, 0.95)',
    borderBottomWidth: 3.5,
    borderBottomColor: '#CA8A04',
    shadowColor: '#EAB308',
    shadowOffset: { width: 0, height: 9 },
    shadowOpacity: 0.6,
    shadowRadius: 18,
    elevation: 12,
  },
  requestButtonText: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '800',
  },
  sectionLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  paymentOptionsContainer: {
    marginBottom: 16,
  },
  paymentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  paymentBtnActive: {
    borderColor: '#10B981',
  },
  paymentBtnText: {
    color: '#F8FAFC',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cancelButtonOutline: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: 'rgba(248, 113, 113, 0.55)',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#26141A',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  cancelButtonOutlineText: {
    color: '#F87171',
    fontSize: 14,
    fontWeight: '800',
  },
  pinCardContainer: {
    backgroundColor: '#0F172A',
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.5)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
    marginBottom: 12,
  },
  pinHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pinTitle: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '800',
  },
  pinSubtitle: {
    color: '#94A3B8',
    fontSize: 11,
    marginVertical: 4,
  },
  pinDigitsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  pinDigitBox: {
    flex: 1,
    height: 50,
    backgroundColor: '#0C1628',
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.4,
    borderColor: '#34D399',
    borderTopColor: 'rgba(167, 243, 208, 0.65)',
    shadowColor: '#00E0A4',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.32,
    shadowRadius: 8,
    elevation: 5,
  },
  pinDigitText: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '900',
  },
  statusBox: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  statusTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  statusSub: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 4,
  },
  activeRideContainer: {
    gap: 12,
  },
  activeRideHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusPulseBox: {
    flex: 1,
  },
  statusPulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10B981',
    marginBottom: 4,
  },
  activeRideStatusTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
  },
  priceBadgeHeader: {
    backgroundColor: '#162238',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'flex-end',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
  },
  priceBadgeLabel: {
    color: '#94A3B8',
    fontSize: 9,
    fontWeight: '800',
  },
  priceBadgeValue: {
    color: '#EAB308',
    fontSize: 14,
    fontWeight: '900',
  },
  routeTimelineContainer: {
    backgroundColor: '#162238',
    borderRadius: 16,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  routeTimelineHeaderTitle: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '800',
  },
  timelineItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timelineIconBg: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timelineTextWrapper: {
    flex: 1,
  },
  timelineLabel: {
    color: '#94A3B8',
    fontSize: 10,
  },
  timelineValue: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  paymentMethodChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
  },
  paymentMethodChipText: {
    color: '#EAB308',
    fontSize: 11,
    fontWeight: '600',
  },
  driverCardCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111A2E',
    padding: 15,
    borderRadius: 22,
    borderWidth: 1.3,
    borderColor: 'rgba(250, 204, 21, 0.38)',
    borderTopColor: 'rgba(254, 249, 195, 0.42)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 9 },
    shadowOpacity: 0.56,
    shadowRadius: 18,
    elevation: 10,
  },
  driverAvatarCompact: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#334155',
  },
  driverNameCompact: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  vehicleModelCompact: {
    color: '#94A3B8',
    fontSize: 12,
  },
  plateBadgeCompact: {
    backgroundColor: '#080F1D',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    alignSelf: 'flex-start',
    marginTop: 4,
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.52)',
    borderTopColor: 'rgba(254, 249, 195, 0.42)',
  },
  plateTextCompact: {
    color: '#EAB308',
    fontSize: 10,
    fontWeight: '800',
  },
  actionRowGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtnSecondary: {
    flex: 1,
    backgroundColor: '#162238',
    paddingVertical: 13,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    borderTopColor: 'rgba(248, 250, 252, 0.26)',
    borderBottomWidth: 2,
    borderBottomColor: 'rgba(2, 6, 23, 0.72)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.48,
    shadowRadius: 9,
    elevation: 6,
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  actionBtnPrimary: {
    flex: 1.2,
    backgroundColor: '#FACC15',
    paddingVertical: 13,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    borderTopWidth: 1.3,
    borderTopColor: 'rgba(254, 249, 195, 0.95)',
    borderBottomWidth: 3,
    borderBottomColor: '#CA8A04',
    shadowColor: '#EAB308',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.52,
    shadowRadius: 12,
    elevation: 9,
  },
  actionBtnPrimaryText: {
    color: '#0F172A',
    fontSize: 12,
    fontWeight: '800',
  },
  chatBadgeContainer: {
    backgroundColor: '#EF4444',
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  chatBadgeText: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: '900',
  },
  cancelRideLink: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelRideLinkText: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '600',
  },
  driverInfoCard: {
    position: 'absolute',
    top: -999,
    left: 0,
  },
  cardTitle: { color: '#FFF' },
  priceText: { color: '#EAB308', fontSize: 16, fontWeight: 'bold' },
  serviceTypesContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  serviceTypeButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#162238',
    paddingVertical: 10,
    borderRadius: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
  },
  serviceTypeActive: {
    backgroundColor: '#EAB308',
    borderColor: '#EAB308',
  },
  serviceTypeText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
  },
  serviceTypeTextActive: {
    color: '#0F172A',
  },
  categoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#162238',
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.26,
    shadowRadius: 6,
    elevation: 4,
  },
  categoryCardActive: {
    borderColor: '#EAB308',
    backgroundColor: '#242317',
    shadowColor: '#EAB308',
    shadowOpacity: 0.18,
    elevation: 5,
  },
  categoryTextWrapper: {
    flex: 1,
  },
  categoryTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  categoryTextActive: {
    color: '#EAB308',
  },
  categorySubtitle: {
    color: '#94A3B8',
    fontSize: 11,
  },
  categoryPriceText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  categoryPriceTextActive: {
    color: '#EAB308',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalOverlayInner: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#0B1220',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    borderTopWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
  },
  modalTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 12,
  },
  langOption: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  langOptionText: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '600',
  },
  closeButton: {
    marginTop: 16,
    alignItems: 'center',
    paddingVertical: 12,
  },
  locationModalCard: {
    backgroundColor: '#0B1220',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    alignItems: 'center',
    borderTopWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
  },
  locationIconBg: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(234, 179, 8, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  locationModalTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 8,
  },
  locationModalText: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 20,
  },
  menuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  menuDrawer: {
    width: '80%',
    height: '100%',
    backgroundColor: '#0B1220',
    paddingHorizontal: 20,
    borderRightWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
  },
  menuHeader: {
    paddingVertical: 20,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  avatarPlaceholderLarge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#EAB308',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  menuUserName: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
  },
  menuUserPhone: {
    color: '#94A3B8',
    fontSize: 12,
  },
  menuItems: {
    marginTop: 16,
    gap: 6,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 14,
  },
  menuItemText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '600',
  },
  menuDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginVertical: 10,
  },
  searchModalContainer: {
    flex: 1,
    backgroundColor: '#060B14',
  },
  searchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#0C1424',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#162238',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    borderTopColor: 'rgba(248, 250, 252, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.48,
    shadowRadius: 8,
    elevation: 6,
  },
  searchHeaderCenter: {
    alignItems: 'center',
  },
  searchHeaderTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  searchHeaderSubtitle: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 1,
  },
  passengerSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#241D0F',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.35)',
    maxWidth: 124,
  },
  passengerSelectorText: {
    color: '#FDE68A',
    fontSize: 12,
    fontWeight: '700',
  },
  modalBody: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  routePlannerCard: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6,
  },
  routePlannerBody: {
    flexDirection: 'row',
  },
  routeTimelineCol: {
    alignItems: 'center',
    marginRight: 10,
    paddingTop: 13,
  },
  routeDotPickupOuter: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(234, 179, 8, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeDotPickupInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EAB308',
  },
  routeDotStopOuter: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(59, 130, 246, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeDotStopInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#3B82F6',
  },
  routeDotDropoffOuter: {
    width: 16,
    height: 16,
    borderRadius: 5,
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeDotDropoffInner: {
    width: 8,
    height: 8,
    borderRadius: 2,
    backgroundColor: '#EF4444',
  },
  routeConnectorLine: {
    width: 2,
    backgroundColor: '#CBD5E1',
    marginVertical: 3,
  },
  routeStepBlock: {
    marginBottom: 8,
  },
  routeStepLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  routeStepLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  activeFieldBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  activeFieldBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  removeStopPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  removeStopPillText: {
    color: '#F87171',
    fontSize: 10,
    fontWeight: '700',
  },
  inlineGpsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.35)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    marginLeft: 6,
  },
  inlineGpsChipText: {
    color: '#FACC15',
    fontSize: 10,
    fontWeight: '800',
  },
  inlineRemoveStopBtn: {
    padding: 4,
    marginLeft: 4,
  },
  mapboxSearchInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    paddingHorizontal: 11,
    minHeight: 42,
    paddingVertical: 6,
  },
  mapboxInputIdle: { backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
  },
  mapboxInputFocusedPickup: {
    backgroundColor: '#111A2E',
    borderWidth: 1.5,
    borderColor: '#EAB308',
  },
  mapboxInputFocusedStop: {
    backgroundColor: '#111A2E',
    borderWidth: 1.5,
    borderColor: '#3B82F6',
  },
  mapboxInputFocusedDropoff: {
    backgroundColor: '#111A2E',
    borderWidth: 1.5,
    borderColor: '#EF4444',
  },
  mapboxSearchInput: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 2,
    textAlignVertical: 'center',
  },
  routeCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.12)',
  },
  addStopPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.3)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    gap: 5,
  },
  addStopPillText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  confirmRouteMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 999,
    gap: 5,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  confirmRouteMiniBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionHeaderTitle: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  sectionHeaderHint: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
  },
  savedPlacesCard: {
    backgroundColor: '#111A2E',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    paddingHorizontal: 14,
  },
  savedPlaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  savedPlaceRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.1)',
  },
  savedIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  savedPlaceTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  savedPlaceSub: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 1,
  },
  resultsListCard: {
    backgroundColor: '#111A2E',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    paddingHorizontal: 14,
  },
  listRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.1)',
  },
  recentItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
  },
  recentText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  searchResultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  resultIconBadgeMuted: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#162238',
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultIconBadgeGold: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(234, 179, 8, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchResultText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '600',
  },
  searchResultSub: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 1,
  },
  phoneInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0C1424',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
  },
  phoneInput: {
    flex: 1,
    color: '#F8FAFC',
    paddingVertical: 10,
    paddingHorizontal: 10,
    fontSize: 14,
  },
  inputLabel: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
});



