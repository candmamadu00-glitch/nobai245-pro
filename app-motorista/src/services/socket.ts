import { api } from './api';
import { io, Socket } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { storage } from './storage';

const BASE_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com').replace(/\/api\/?$/, '');

export const STORAGE_DRIVER_ONLINE_KEY = '@nobai245:driverOnlineIntent';
export const STORAGE_DRIVER_ONLINE_LEGACY_KEY = '@nobai245:isOnline';
export const STORAGE_DRIVER_LAST_COORDS_KEY = '@nobai245:lastDriverCoords';

export const socket: Socket = io(BASE_URL, {
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  transports: ['websocket'],
});

let offlineQueue: Array<{ event: string; data: any; id: string }> = [];
let isProcessingQueue = false;

export const saveDriverLastCoords = async (coords: {
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
}) => {
  try {
    await AsyncStorage.setItem(
      STORAGE_DRIVER_LAST_COORDS_KEY,
      JSON.stringify({
        latitude: coords.latitude,
        longitude: coords.longitude,
        heading: coords.heading ?? 0,
        speed: coords.speed ?? 0,
        updatedAt: Date.now(),
      })
    );
  } catch {}
};

export const getDriverLastCoords = async (): Promise<{
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
} | null> => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_DRIVER_LAST_COORDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.latitude === 'number' && typeof parsed?.longitude === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
};

export const persistDriverOnlineFlags = async (isOnline: boolean) => {
  const val = String(isOnline);
  await Promise.all([
    AsyncStorage.setItem(STORAGE_DRIVER_ONLINE_KEY, val).catch(() => {}),
    AsyncStorage.setItem(STORAGE_DRIVER_ONLINE_LEGACY_KEY, val).catch(() => {}),
  ]);
};

export const isDriverOnlineIntended = async (): Promise<boolean> => {
  const [intent, legacy] = await Promise.all([
    AsyncStorage.getItem(STORAGE_DRIVER_ONLINE_KEY).catch(() => null),
    AsyncStorage.getItem(STORAGE_DRIVER_ONLINE_LEGACY_KEY).catch(() => null),
  ]);
  return intent === 'true' || legacy === 'true';
};

const saveQueue = async () => {
  try {
    await AsyncStorage.setItem('@nobai245:driverSocketQueue', JSON.stringify(offlineQueue));
  } catch (err) {
    console.warn('[SOCKET MOTORISTA] Erro ao salvar fila offline:', err);
  }
};

const loadQueue = async () => {
  try {
    const saved = await AsyncStorage.getItem('@nobai245:driverSocketQueue');
    if (saved) offlineQueue = JSON.parse(saved);
  } catch (err) {
    console.warn('[SOCKET MOTORISTA] Erro ao carregar fila offline:', err);
  }
};

const processOfflineQueue = async () => {
  if (isProcessingQueue) return;
  isProcessingQueue = true;
  await loadQueue();

  const queueToProcess = [...offlineQueue];
  offlineQueue = [];

  for (const item of queueToProcess) {
    if (socket.connected) {
      socket.emit(item.event, item.data);
    } else {
      offlineQueue.push(item);
    }
  }
  await saveQueue();
  isProcessingQueue = false;
};

socket.io.on('reconnect_attempt', async () => {
  try {
    const token = await storage.getAccessToken();
    if (token) socket.auth = { token };
  } catch (err) {
    console.warn('[SOCKET MOTORISTA] Erro ao injetar token no reconnect:', err);
  }
});

socket.on('connect', async () => {
  console.log('🟢 [SOCKET MOTORISTA] Conectado ao servidor');
  await processOfflineQueue();

  try {
    const driver = await storage.getDriver();
    const wantsOnline = await isDriverOnlineIntended();
    const activeRideId = await AsyncStorage.getItem('@nobai245:activeRideId');
    const lastCoords = await getDriverLastCoords();

    if (driver?.id) {
      socket.emit('driver:request_state');
      if (wantsOnline) {
        const onlinePayload: any = {
          driverId: driver.id,
          ...(lastCoords
            ? {
                latitude: lastCoords.latitude,
                longitude: lastCoords.longitude,
                lat: lastCoords.latitude,
                lng: lastCoords.longitude,
                heading: lastCoords.heading ?? 0,
                speed: lastCoords.speed ?? 0,
              }
            : {}),
        };
        socket.emit('driver:online', onlinePayload);
        if (lastCoords) {
          socket.emit('driver:location_update', {
            driverId: driver.id,
            rideId: activeRideId || undefined,
            latitude: lastCoords.latitude,
            longitude: lastCoords.longitude,
            heading: lastCoords.heading ?? 0,
            speed: lastCoords.speed ?? 0,
          });
        }
      }
    }

    if (activeRideId) {
      socket.emit('join_room', activeRideId);
      socket.emit('ride:join', { rideId: activeRideId });
      console.log(`📡 [RECONEXÃO] Motorista reingressou na sala: ${activeRideId}`);
    }
  } catch (err) {
    console.warn('[SOCKET MOTORISTA] Erro ao sincronizar estado inicial:', err);
  }
});

let isRefreshingDriverSocket = false;

const refreshDriverSocketToken = async (): Promise<string | null> => {
  if (isRefreshingDriverSocket) return null;
  isRefreshingDriverSocket = true;
  try {
    const refreshToken = await storage.getRefreshToken();
    if (!refreshToken) return null;
    const res = await fetch(`${BASE_URL}/api/drivers/refresh-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.accessToken) {
      await storage.setAccessToken(data.accessToken);
      socket.auth = { token: data.accessToken };
      return data.accessToken;
    }
    return null;
  } catch {
    return null;
  } finally {
    isRefreshingDriverSocket = false;
  }
};

socket.on('connect_error', async (err) => {
  const msg = String(err?.message || '');
  if (msg.includes('Token') || msg.includes('expirado') || msg.includes('Acesso negado')) {
    const refreshed = await refreshDriverSocketToken();
    if (refreshed) {
      if (!socket.connected) socket.connect();
      return;
    }
    console.warn('⚠️ [SOCKET MOTORISTA] Acesso negado pelo servidor:', msg);
    socket.disconnect();
  }
});

export const connectDriverSocket = async () => {
  if (socket.connected || socket.active) return socket;
  let token = await storage.getAccessToken();
  if (!token) {
    token = await refreshDriverSocketToken();
  }
  if (token) {
    socket.auth = { token };
    if (!socket.connected) {
      socket.connect();
    }
  }
  return socket;
};

export const waitForDriverSocketConnected = async (timeoutMs = 4500): Promise<boolean> => {
  await connectDriverSocket();
  if (socket.connected) return true;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('connect', onConnect);
      resolve(ok);
    };
    const onConnect = () => finish(true);
    const timer = setTimeout(() => finish(socket.connected), timeoutMs);
    socket.once('connect', onConnect);
  });
};

export const disconnectDriverSocket = () => {
  if (socket.connected) {
    socket.disconnect();
    socket.auth = {};
  }
};

export const updateSocketToken = (newToken: string) => {
  socket.auth = { token: newToken };
  if (socket.connected) {
    socket.disconnect();
    socket.connect();
  }
};

export const setDriverOnlineStatus = async (
  isOnline: boolean,
  driverId: string,
  coords?: { latitude: number; longitude: number; heading?: number; speed?: number }
) => {
  await persistDriverOnlineFlags(isOnline);
  if (coords) {
    await saveDriverLastCoords(coords);
  }
  const resolvedCoords = coords || (await getDriverLastCoords());
  const payload = isOnline
    ? {
        driverId,
        ...(resolvedCoords
          ? {
              latitude: resolvedCoords.latitude,
              longitude: resolvedCoords.longitude,
              lat: resolvedCoords.latitude,
              lng: resolvedCoords.longitude,
              heading: resolvedCoords.heading ?? 0,
              speed: resolvedCoords.speed ?? 0,
            }
          : {}),
      }
    : { driverId };

  if (socket.connected) {
    socket.emit(isOnline ? 'driver:online' : 'driver:offline', payload);
  } else if (isOnline) {
    await connectDriverSocket();
  }
};

const emitCriticoDriver = async (event: string, data: any) => {
  if (socket.connected) {
    socket.emit(event, data);
  } else {
    offlineQueue.push({ event, data, id: Date.now().toString() });
    await saveQueue();
  }
};

export const acceptRide = (rideId: string, driverId: string, driverLat: number, driverLng: number) =>
  emitCriticoDriver('driver:accept_ride', { rideId, driverId, driverLat, driverLng });

export const notifyArrival = (rideId: string) =>
  emitCriticoDriver('driver:arrived', { rideId });

export const startRideWithOtp = (rideId: string, otp: string) =>
  emitCriticoDriver('driver:start_ride', { rideId, otp });

export const finishRide = (rideId: string, dropoffLat: number, dropoffLng: number) =>
  emitCriticoDriver('driver:finish_ride', { rideId, dropoffLat, dropoffLng });

export const cancelRideByDriver = (rideId: string, userId: string, reason?: string) => {
  const cleanReason = reason || 'Cancelado pelo motorista';
  emitCriticoDriver('ride:cancel', { rideId, userId, userType: 'DRIVER', reason: cleanReason });
  api.post('/drivers/rides/cancel', { rideId, reason: cleanReason }).catch(() => {});
};

export const sendLocationUpdate = (payload: { rideId: string; latitude: number; longitude: number; heading?: number }) => {
  if (socket.connected) socket.emit('driver:location_update', payload);
};
