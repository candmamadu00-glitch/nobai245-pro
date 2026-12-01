import { NativeModules, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as FileSystem from 'expo-file-system/legacy';

const LIVE_RIDE_CHANNEL_ID = 'nobai245_live_ride_pill';
const LIVE_RIDE_NOTIFICATION_ID = 'nobai245-active-ride-pill';
const FloatingRidePill = NativeModules.FloatingRidePill;
const RideNotificationCard = NativeModules.RideNotificationCard;

let channelInitialized = false;
let cachedPhotoUrl: string | null = null;
let cachedPhotoLocalUri: string | null = null;
let lastRenderedSignature = '';
let overlayPromptedThisSession = false;

export interface LiveRidePillPayload {
  rideId: string | number | null;
  rideStatus: string;
  driverName?: string;
  driverPhoto?: string | null;
  licensePlate?: string;
  carModel?: string;
  carColor?: string;
  vehicleType?: string;
  destinationAddress?: string;
  etaMinutes?: number | null;
  startOtp?: string | null;
  showFloatingPill?: boolean;
}

export async function ensureOverlayPermissionOnce(): Promise<boolean> {
  if (Platform.OS !== 'android' || !FloatingRidePill?.canDrawOverlays) return false;
  try {
    const allowed = await FloatingRidePill.canDrawOverlays();
    if (!allowed && !overlayPromptedThisSession) {
      overlayPromptedThisSession = true;
      FloatingRidePill.requestOverlayPermission?.();
    }
    return Boolean(allowed);
  } catch {
    return false;
  }
}

async function ensureLiveRideChannel(): Promise<void> {
  if (Platform.OS !== 'android' || channelInitialized) return;
  try {
    await Notifications.setNotificationChannelAsync(LIVE_RIDE_CHANNEL_ID, {
      name: 'Corrida em Andamento (Nô Bai 245)',
      importance: Notifications.AndroidImportance.HIGH,
      sound: null,
      enableVibrate: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      showBadge: false,
    });
    channelInitialized = true;
  } catch {}
}

async function resolveDriverPhotoAttachment(photoUrl?: string | null): Promise<string | null> {
  if (!photoUrl || typeof photoUrl !== 'string' || !photoUrl.startsWith('http')) {
    return null;
  }
  if (cachedPhotoUrl === photoUrl && cachedPhotoLocalUri) {
    return cachedPhotoLocalUri;
  }
  try {
    const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
    if (!baseDir) return null;
    const ext = photoUrl.toLowerCase().includes('.png') ? 'png' : 'jpg';
    const targetUri = `${baseDir}live_driver_avatar.${ext}`;
    const downloadRes = await FileSystem.downloadAsync(photoUrl, targetUri);
    if (downloadRes?.status === 200 && downloadRes?.uri) {
      cachedPhotoUrl = photoUrl;
      cachedPhotoLocalUri = downloadRes.uri;
      return downloadRes.uri;
    }
  } catch {}
  return null;
}

export async function updatePassengerLiveRidePill(
  payload: LiveRidePillPayload,
  forceRefresh = false
): Promise<void> {
  try {
    const normalizedStatus = String(payload.rideStatus || '').toLowerCase();
    const activeStatuses = ['searching', 'queued', 'accepted', 'arrived', 'in_progress'];
    if (!activeStatuses.includes(normalizedStatus)) {
      await clearPassengerLiveRidePill();
      return;
    }

    const plate = (payload.licensePlate || 'NÔ BAI 245').toUpperCase();
    const carLabel = [payload.carModel, payload.carColor].filter(Boolean).join(' • ');
    const driverFirstName = (payload.driverName || 'Motorista').trim().split(' ')[0];
    const destination = (payload.destinationAddress || 'Bissau').trim();
    const eta = typeof payload.etaMinutes === 'number' && payload.etaMinutes > 0
      ? Math.max(1, Math.round(payload.etaMinutes))
      : null;

    let pillTitle = plate;
    let pillSubtitle = carLabel ? `${driverFirstName} • ${carLabel}` : driverFirstName;
    let notifTitle = plate;
    let notifBody = '';

    if (normalizedStatus === 'searching') {
      pillTitle = 'Solicitando';
      pillSubtitle = 'Buscando motorista...';
      notifTitle = 'Solicitando corrida • Nô Bai 245';
      notifBody = `Destino: ${destination}`;
    } else if (normalizedStatus === 'queued' || normalizedStatus === 'accepted') {
      const etaText = eta ? `Chegando em ${eta} min` : 'Motorista a caminho';
      pillTitle = plate;
      pillSubtitle = etaText;
      notifTitle = `${plate} • ${etaText}`;
      notifBody = `${driverFirstName}${carLabel ? ` (${carLabel})` : ''} • Destino: ${destination}`;
    } else if (normalizedStatus === 'arrived') {
      const otpSuffix = payload.startOtp ? ` • PIN ${payload.startOtp}` : '';
      pillTitle = plate;
      pillSubtitle = `Chegou!${otpSuffix}`;
      notifTitle = `${plate} • Motorista chegou!${otpSuffix}`;
      notifBody = `A caminho de: ${destination}`;
    } else if (normalizedStatus === 'in_progress') {
      const etaText = eta ? `Chegada em ${eta} min` : 'Viagem em andamento';
      pillTitle = plate;
      pillSubtitle = etaText;
      notifTitle = `${plate} • ${etaText}`;
      notifBody = `A caminho de: ${destination}`;
    }

    const showOverlay = payload.showFloatingPill !== false;
    const signature = `${payload.rideId || 'search'}|${normalizedStatus}|${pillTitle}|${pillSubtitle}|${destination}|${payload.driverPhoto || ''}|${showOverlay}`;
    if (!forceRefresh && signature === lastRenderedSignature) {
      return;
    }
    lastRenderedSignature = signature;

    // 1. Pílula flutuante quando app estiver em segundo plano
    if (Platform.OS === 'android' && showOverlay && FloatingRidePill?.showOrUpdate) {
      FloatingRidePill.showOrUpdate(pillTitle, pillSubtitle, payload.driverPhoto || '');
    }

    // 2. Cartão Nativo Estilo Uber na Tela de Bloqueio e Central de Notificações (Compacto + Expandido)
    if (Platform.OS === 'android' && RideNotificationCard?.showOrUpdateRideCard) {
      RideNotificationCard.showOrUpdateRideCard({
        rideStatus: normalizedStatus,
        driverName: payload.driverName || 'Motorista Parceiro',
        driverPhoto: payload.driverPhoto || '',
        licensePlate: plate,
        carModel: payload.carModel || 'Veículo Nô Bai',
        carColor: payload.carColor || '',
        vehicleType: payload.vehicleType || 'CAR',
        destinationAddress: destination,
        etaMinutes: eta,
        startOtp: payload.startOtp || '',
      });
      return;
    }

    // 3. Fallback Expo Notifications caso o módulo nativo ainda não esteja compilado no APK atual
    await ensureLiveRideChannel();
    const localPhotoUri = await resolveDriverPhotoAttachment(payload.driverPhoto);

    await Notifications.scheduleNotificationAsync({
      identifier: LIVE_RIDE_NOTIFICATION_ID,
      content: {
        title: `🇬🇼 ${notifTitle}`,
        subtitle: pillSubtitle,
        body: notifBody,
        sticky: true,
        autoDismiss: false,
        color: '#009E49',
        priority: Notifications.AndroidNotificationPriority.MAX,
        data: {
          type: 'LIVE_RIDE_PILL',
          rideId: String(payload.rideId || ''),
        },
        ...(localPhotoUri
          ? {
              attachments: [
                {
                  identifier: 'driver-photo',
                  url: localPhotoUri,
                  type: 'image/jpeg',
                },
              ],
            }
          : {}),
      },
      trigger:
        Platform.OS === 'android'
          ? { channelId: LIVE_RIDE_CHANNEL_ID }
          : null,
    });
  } catch {}
}

export async function clearPassengerLiveRidePill(): Promise<void> {
  lastRenderedSignature = '';
  try {
    if (Platform.OS === 'android' && FloatingRidePill?.hide) {
      FloatingRidePill.hide();
    }
  } catch {}
  try {
    if (Platform.OS === 'android' && RideNotificationCard?.dismissRideCard) {
      RideNotificationCard.dismissRideCard();
    }
  } catch {}
  try {
    await Notifications.dismissNotificationAsync(LIVE_RIDE_NOTIFICATION_ID);
  } catch {}
  try {
    await Notifications.cancelScheduledNotificationAsync(LIVE_RIDE_NOTIFICATION_ID);
  } catch {}
}