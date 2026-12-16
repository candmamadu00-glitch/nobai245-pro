import { AppState } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  socket,
  connectDriverSocket,
  saveDriverLastCoords,
  isDriverOnlineIntended,
} from './socket';
import { storage } from './storage';

export const BACKGROUND_LOCATION_TASK = 'BACKGROUND_LOCATION_TASK';

const RAW_URL = process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com';
const CLEAN_BASE = RAW_URL.replace(/\/+$/, '');
const API_URL = CLEAN_BASE.endsWith('/api') ? CLEAN_BASE : `${CLEAN_BASE}/api`;

let cachedDriverId: string | null = null;
let cachedToken: string | null = null;
let cachedRideId: string | undefined = undefined;
let lastCacheUpdate = 0;
let lastBgLocationEmitAt = 0;
let lastBgOnlineHeartbeatAt = 0;

const refreshCache = async () => {
  const now = Date.now();
  if (now - lastCacheUpdate > 30000 || !cachedDriverId) {
    const driver = await storage.getDriver();
    cachedToken = await storage.getAccessToken();
    cachedDriverId = driver?.id || null;
    const currentRide = await AsyncStorage.getItem('@nobai245:activeRideId');
    cachedRideId = currentRide || undefined;
    lastCacheUpdate = now;
  }
};

TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }: any) => {
  if (error || !data) return;

  const { locations } = data;
  const location = locations && locations.length > 0 ? locations[locations.length - 1] : null;

  if (location) {
    try {
      await saveDriverLastCoords({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        heading: location.coords.heading || 0,
        speed: location.coords.speed || 0,
      });

      await refreshCache();
      if (!cachedDriverId) return;

      let bgDurationMinutes: number | undefined = undefined;
      let bgDistanceKm: number | undefined = undefined;
      let bgPhase: string | undefined = undefined;
      try {
        const rawMetrics = await AsyncStorage.getItem('@nobai245:activeRouteMetrics');
        if (rawMetrics) {
          const m = JSON.parse(rawMetrics);
          if (m && m.rideId === cachedRideId) {
            if (typeof m.durationMinutes === 'number' && m.durationMinutes > 0) {
              bgDurationMinutes = m.durationMinutes;
            }
            if (typeof m.distanceKm === 'number' && m.distanceKm >= 0) {
              bgDistanceKm = m.distanceKm;
            }
            if (typeof m.phase === 'string') {
              bgPhase = m.phase;
            }
            if (
              typeof m.targetLat === 'number' &&
              typeof m.targetLng === 'number' &&
              m.targetLat !== 0 &&
              m.targetLng !== 0
            ) {
              const R = 6371;
              const dLat = ((m.targetLat - location.coords.latitude) * Math.PI) / 180;
              const dLng = ((m.targetLng - location.coords.longitude) * Math.PI) / 180;
              const a =
                Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos((location.coords.latitude * Math.PI) / 180) *
                  Math.cos((m.targetLat * Math.PI) / 180) *
                  Math.sin(dLng / 2) *
                  Math.sin(dLng / 2);
              const straightKm = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.25;
              if (Number.isFinite(straightKm) && straightKm > 0) {
                bgDistanceKm = Number(straightKm.toFixed(2));
                const speedKmh =
                  location.coords.speed && location.coords.speed > 2
                    ? Math.max(18, Math.min(70, location.coords.speed * 3.6))
                    : 28;
                bgDurationMinutes = Math.max(1, Math.ceil((straightKm / speedKmh) * 60));
              }
            }
          }
        }
      } catch (_) {}

      const payload = {
        driverId: cachedDriverId,
        rideId: cachedRideId,
        latitude: Number(location.coords.latitude.toFixed(6)),
        longitude: Number(location.coords.longitude.toFixed(6)),
        speed: Number(Math.max(0, location.coords.speed || 0).toFixed(1)),
        heading: Math.round(location.coords.heading || 0),
        durationMinutes: bgDurationMinutes,
        distanceKm: bgDistanceKm,
        phase: bgPhase,
      };

      const sendFallbackHttp = async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);

        try {
          const response = await fetch(`${API_URL}/drivers/location`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cachedToken || ''}`,
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });

          if (response.status === 401) {
            cachedToken = null;
          }
        } catch (fetchErr: any) {
          if (fetchErr.name !== 'AbortError') {
            console.error('❌ HTTP Fallback falhou:', fetchErr.message);
          }
        } finally {
          clearTimeout(timeoutId);
        }
      };

      if (AppState.currentState === 'active') return;

      const nowBg = Date.now();
      if (!socket.connected) {
        connectDriverSocket().catch(() => {});
      }

      const bgInterval = cachedRideId ? 5000 : 20000;
      if (nowBg - lastBgLocationEmitAt >= bgInterval) {
        lastBgLocationEmitAt = nowBg;
        if (socket.connected) {
          socket.emit('driver:location_update', payload);
          const wantsOnline = await isDriverOnlineIntended();
          if (wantsOnline && nowBg - lastBgOnlineHeartbeatAt >= 45000) {
            lastBgOnlineHeartbeatAt = nowBg;
            socket.emit('driver:online', {
              driverId: cachedDriverId,
              latitude: payload.latitude,
              longitude: payload.longitude,
              lat: payload.latitude,
              lng: payload.longitude,
              heading: payload.heading,
              speed: payload.speed,
            });
          }
        } else {
          sendFallbackHttp();
        }
      }
    } catch (err) {
      console.error('⚠️ [BACKGROUND TASK ERR]:', err);
    }
  }
});

export const startLocationTracking = async () => {
  try {
    const hasStarted = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (hasStarted) return;

    const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
    if (foregroundStatus !== 'granted') return;
    lastCacheUpdate = 0;

    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 5000,
      distanceInterval: 5,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'Nô Bai 245 Motorista',
        notificationBody: 'Você está online e visível para receber corridas.',
        notificationColor: '#0E243C',
      },
    });
  } catch (err) {
    console.warn('⚠️ [FOREGROUND SERVICE FALLBACK]:', err);
  }
};

export const stopLocationTracking = async () => {
  try {
    const hasStarted = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (hasStarted) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch {}
  cachedDriverId = null;
  cachedToken = null;
  cachedRideId = undefined;
};
