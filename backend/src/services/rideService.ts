import {
  computeBearingDeg,
  computeSharedPriceXof,
  emitSharedGroupUpdate,
  findCompatibleSharedGroupDrivers,
  getEffectiveMaxSeats,
  getSharedRidePolicy,
  isCategoryEligibleForShared,
  syncSharedGroupAfterRideExit,
} from './sharedRideService';
import { isLaunchPromoActive, ensureDriverLaunchPromoTopUp } from './promoLaunchService';
import { findDgvttOfficialFare } from './dgvttTariffTable';
import {
  VehicleType,
  ServiceType,
  RideStatus,
  PaymentMethod,
  TransactionStatus,
  TransactionType,
  UserType
} from '@prisma/client';
import axios from 'axios';
import { prisma } from '../config/prisma';
import { sendPushNotification, PUSH_CHANNELS } from './pushNotifications';
import { getIo, safeRedis } from '../server';
import { chargePassengerMobileMoney } from './mobileMoneyService';
import { enqueuePayoutJob, enqueueRefundJob } from '../jobs/payoutQueue';

export function normalizePaymentMethod(method?: string | null): PaymentMethod {
  const upper = String(method || 'CASH').trim().toUpperCase();
  if (upper.includes('ORANGE')) return PaymentMethod.ORANGE_MONEY;
  if (upper.includes('MTN') || upper.includes('TELECEL') || upper.includes('MOMO')) return PaymentMethod.MTN_MOMO;
  return PaymentMethod.CASH;
}

export function formatPaymentMethodLabel(method?: PaymentMethod | string | null): string {
  const normalized = normalizePaymentMethod(method as string);
  if (normalized === PaymentMethod.ORANGE_MONEY) return 'Orange Money';
  if (normalized === PaymentMethod.MTN_MOMO) return 'Telecel / MTN MoMo';
  return 'Dinheiro';
}

function detectProviderFromPhone(phone?: string | null): PaymentMethod | null {
  const digits = String(phone || '').replace(/\D/g, '');
  const local9 = digits.startsWith('245') ? digits.slice(3) : digits;
  if (local9.startsWith('95')) return PaymentMethod.ORANGE_MONEY;
  if (local9.startsWith('96') || local9.startsWith('97')) return PaymentMethod.MTN_MOMO;
  return null;
}

const MAPBOX_ACCESS_TOKEN = process.env.MAPBOX_ACCESS_TOKEN || process.env.EXPO_PUBLIC_MAPBOX_TOKEN || 'pk.eyJ1IjoibWFtYWR1Y2FuZGUiLCJhIjoiY211ZTRyc3NmMDBzMTJ5cTA1anJvYjFsOSJ9.pUAoGXwZS8FtYNr85VD1TA';
const CANCELLATION_PENALTY_XOF = 500;
const MIN_DRIVER_BALANCE_FOR_CASH = 1000; // 🟢 Exige saldo mínimo de 1.000 XOF para operar e cobrir comissões
const MIN_DRIVER_BALANCE_FOR_ONLINE = 1000;
const RideOfferStatus = { PENDING: 'PENDING', ACCEPTED: 'ACCEPTED' } as any;

export interface FinalizeRideResult {
  success: boolean;
  fareXOF: number;
  driverEarnings: number;
  platformFee: number;
  distanceKm: number;
  transactionId?: string;
  paymentMethod: string;
  hasQueuedRide: boolean;
  nextRideId: string | null;
  forcedOffline?: boolean;
}

export const FALLBACK_TARIFFS: Record<string, { baseFare: number; perKm: number; perMin: number; commissionRate: number }> = {
  MOTO: { baseFare: 300, perKm: 150, perMin: 25, commissionRate: 15 },
  MOTO_CARRO: { baseFare: 400, perKm: 200, perMin: 35, commissionRate: 15 },
  TAXI: { baseFare: 500, perKm: 250, perMin: 50, commissionRate: 15 },
  PARTICULAR: { baseFare: 700, perKm: 350, perMin: 60, commissionRate: 15 },
  TOCA_TOCA: { baseFare: 500, perKm: 200, perMin: 30, commissionRate: 15 },
};

function safeSocketEmit(room: string, event: string, payload: any): void {
  try {
    const io = getIo();
    if (io) {
      console.log(`🔄 [SOCKET_EMIT] Disparando evento "${event}" -> Sala: [${room}]`);
      io.to(room).emit(event, payload);
    } else {
      console.warn(`⚠️ [SOCKET_EMIT_WARN] Instância do Socket.io não está pronta. Evento omitido: ${event}`);
    }
  } catch (err) {
    console.error(`❌ [SOCKET_EMIT_ERROR] Falha ao disparar ${event} para ${room}:`, err);
  }
}

// -----------------------------------------------------------------------------
// HELPER PARA DISPARO DE NOVAS CORRIDAS PARA MOTORISTAS (APENAS DISPONÍVEIS E COM SALDO)
// -----------------------------------------------------------------------------
async function dispatchRadarWave(rideId: string, radiusKm: number, waveNumber: number, alreadyNotifiedIds: Set<string>): Promise<void> {
  try {
    const ride = await prisma.ride.findUnique({
      where: { id: rideId },
      include: {
        passenger: {
          select: {
            fullName: true,
            ratingAverage: true,
            profilePicture: true,
          }
        }
      }
    });

    if (!ride || ride.status !== 'SEARCHING' || ride.driverId) {
      return;
    }

    // Informa o passageiro sobre a expansão atual do radar (3.0 km -> 3.5 km -> 4.0 km)
    safeSocketEmit(`passenger_${ride.passengerId}`, 'ride:radar_expanded', {
      rideId: ride.id,
      radiusKm,
      wave: waveNumber,
    });

    const pLat = Number(ride.originLat);
    const pLng = Number(ride.originLng);

    const activeDrivers = await prisma.driver.findMany({
      where: {
        isOnline: true,
        status: 'APPROVED',
        vehicleType: ride.requestedVehicleType,
      },
      select: {
        id: true,
        fullName: true,
        deviceToken: true,
        lastLat: true,
        lastLng: true,
        walletBalance: true,
        isAvailable: true,
        currentRideId: true,
        acceptsSharedRides: true,
        vehicleSeats: true,
        licenseExpiresAt: true,
        insuranceExpiresAt: true
      },
    });

    const [sysCfg, dispatchTariff] = await Promise.all([
      prisma.systemConfig.findFirst().catch(() => null),
      prisma.tariffConfig.findFirst({
        where: {
          vehicleType: ride.requestedVehicleType,
          ...((ride as any).serviceType ? { serviceType: (ride as any).serviceType } : {}),
        },
      }).catch(() => null),
    ]);
    const dispatchCommRate = Number(dispatchTariff?.commissionRate ?? (sysCfg as any)?.defaultCommissionRate ?? 15);
    const estimatedPlatformFee = Math.round((Number(ride.priceXof || 0) * dispatchCommRate) / 100);
    const minRequiredForThisRide = isLaunchPromoActive()
      ? Math.max(MIN_DRIVER_BALANCE_FOR_ONLINE, estimatedPlatformFee)
      : (ride.paymentMethod === PaymentMethod.CASH ? Math.max(1, estimatedPlatformFee) : 1);
    const blockExpiredDocs = Boolean((sysCfg as any)?.autoBlockExpiredDocs ?? false);

    const sharedGroupCompatMap = new Map<string, any>();
    const waveIsShared = Boolean((ride as any).isShared);
    const waveSeatsReq = Math.max(1, Number((ride as any).seatsRequested || 1));
    let waveSharedPolicy: any = null;
    if (waveIsShared) {
      waveSharedPolicy = await getSharedRidePolicy();
      const compatList = await findCompatibleSharedGroupDrivers({
        vehicleType: ride.requestedVehicleType,
        originLat: pLat,
        originLng: pLng,
        destinationLat: Number(ride.destinationLat),
        destinationLng: Number(ride.destinationLng),
        seatsRequested: waveSeatsReq,
        policy: waveSharedPolicy,
      }).catch(() => []);
      for (const c of compatList) sharedGroupCompatMap.set(c.driverId, c);
    }

    const qualifiedDrivers: Array<any> = [];

    for (const driver of activeDrivers) {
      if (alreadyNotifiedIds.has(driver.id)) continue;
      const isSharedRideWave = Boolean((ride as any).isShared);
      const sharedSeatsReqWave = Math.max(1, Number((ride as any).seatsRequested || 1));
      let sharedGroupMatch: any = null;
      if (!isSharedRideWave) {
        if (!driver.isAvailable || driver.currentRideId) continue;
      } else {
        if ((driver as any).acceptsSharedRides === false) continue;
        if (!driver.isAvailable || driver.currentRideId) {
          sharedGroupMatch = sharedGroupCompatMap.get(driver.id) || null;
          if (!sharedGroupMatch) continue;
        } else {
          const cap = getEffectiveMaxSeats(ride.requestedVehicleType, (driver as any).vehicleSeats);
          if (sharedSeatsReqWave > cap) continue;
        }
      }

      let driverBal = Number(driver.walletBalance || 0);
      if (driverBal < minRequiredForThisRide && isLaunchPromoActive()) {
        const promoRes = await ensureDriverLaunchPromoTopUp(driver.id, minRequiredForThisRide).catch(() => null);
        if (promoRes) driverBal = promoRes.walletBalance;
      }
      if (driverBal < minRequiredForThisRide) continue;

      if (blockExpiredDocs) {
        const nowMs = Date.now();
        const licExp = driver.licenseExpiresAt ? new Date(driver.licenseExpiresAt).getTime() : null;
        const insExp = driver.insuranceExpiresAt ? new Date(driver.insuranceExpiresAt).getTime() : null;
        if ((licExp && licExp < nowMs) || (insExp && insExp < nowMs)) continue;
      }

      const refLat = driver.lastLat !== null && driver.lastLat !== undefined ? Number(driver.lastLat) : null;
      const refLng = driver.lastLng !== null && driver.lastLng !== undefined ? Number(driver.lastLng) : null;
      if (refLat === null || refLng === null || isNaN(refLat) || isNaN(refLng)) continue;

      const distKm = calculateDistance(pLat, pLng, refLat, refLng);
      const allowedRadius = sharedGroupMatch
        ? Number(waveSharedPolicy?.maxPickupDetourKm || 1.8)
        : radiusKm;
      if (distKm <= allowedRadius) {
        qualifiedDrivers.push({ ...driver, distKm, _sharedMatch: sharedGroupMatch });
      }
    }

    // Ordena do motorista mais próximo para o mais distante
    qualifiedDrivers.sort((a, b) => a.distKm - b.distKm);
    console.log(`📡 [RADAR_ONDA_${waveNumber}] Raio ${radiusKm} km: ${qualifiedDrivers.length} novo(s) motorista(s) qualificado(s) para corrida ${rideId}.`);

    const syncedPrice = Math.round(Number(ride.priceXof || 0));
    const syncedDistance = Number(Number(ride.distanceKm || 0).toFixed(2));
    const syncedDuration = Number(ride.durationMin || 0);

    const ridePayload = {
      rideId: ride.id,
      passengerName: ride.passenger?.fullName || 'Passageiro',
      passengerPhoto: ride.passenger?.profilePicture || null,
      passengerRating: Number(ride.passenger?.ratingAverage || 5.0),
      originAddress: ride.originAddress,
      originLat: Number(ride.originLat),
      originLng: Number(ride.originLng),
      destinationAddress: ride.destinationAddress,
      destinationLat: Number(ride.destinationLat),
      destinationLng: Number(ride.destinationLng),
      pickupReferencePoint: (ride as any).pickupReferencePoint || ride.referencePoint || '',
      dropoffReferencePoint: (ride as any).dropoffReferencePoint || '',
      extraStopReferencePoint: (ride as any).extraStopReferencePoint || '',
      referencePoint: ride.referencePoint || '',
      priceXof: syncedPrice,
      fareXOF: syncedPrice,
      estimatedPrice: syncedPrice,
      distanceKm: syncedDistance,
      durationMin: syncedDuration,
      serviceType: ride.serviceType,
      paymentMethod: ride.paymentMethod,
      stops: ride.stops || [],
      radarRadiusKm: radiusKm,
      isShared: waveIsShared,
      seatsRequested: waveSeatsReq,
      sharedDiscountPercent: Number((ride as any).sharedDiscountPercent || 0),
    };

    const offerExpiresAt = new Date(Date.now() + 25000);

    for (const driver of qualifiedDrivers) {
      alreadyNotifiedIds.add(driver.id);

      await (prisma as any).rideOffer.upsert({
        where: { rideId_driverId: { rideId: ride.id, driverId: driver.id } },
        update: { status: RideOfferStatus.PENDING, expiresAt: offerExpiresAt },
        create: { rideId: ride.id, driverId: driver.id, status: RideOfferStatus.PENDING, expiresAt: offerExpiresAt }
      }).catch((err: any) => console.warn(`⚠️ [RIDE_OFFER_CREATION_FAIL] Motorista: ${driver.id}`, err?.message));

      const sMatch = driver._sharedMatch || null;
      const driverSharedInfo = waveIsShared
        ? {
            isAddingToGroup: Boolean(sMatch),
            seatsRequested: waveSeatsReq,
            currentOccupied: sMatch ? sMatch.currentOccupied : 0,
            maxSeats: sMatch ? sMatch.maxSeats : getEffectiveMaxSeats(ride.requestedVehicleType, driver.vehicleSeats),
            pickupDetourKm: sMatch ? sMatch.pickupDetourKm : Number(driver.distKm.toFixed(2)),
            bearingDiffDeg: sMatch ? sMatch.bearingDiffDeg : 0,
          }
        : null;

      safeSocketEmit(`driver_${driver.id}`, 'ride:new_request', {
        ...ridePayload,
        sharedInfo: driverSharedInfo,
        isQueuedOffer: false,
        expiresAt: offerExpiresAt.getTime()
      });

      if (driver.deviceToken) {
        const pushTitle = waveIsShared
          ? `👥 Corrida Partilhada (+${waveSeatsReq} ${waveSeatsReq === 1 ? 'lugar' : 'lugares'})`
          : '🚗 Nova Corrida Solicitada!';
        const pushBody = waveIsShared
          ? `${sMatch ? 'Na sua rota! ' : ''}Valor deste pedido: ${syncedPrice} XOF (${syncedDistance} km) • ${ride.paymentMethod === 'CASH' ? 'Dinheiro' : formatPaymentMethodLabel(ride.paymentMethod)}.`
          : `Valor: ${syncedPrice} XOF (${syncedDistance} km) • ${ride.paymentMethod === 'CASH' ? 'Pagamento em Dinheiro' : 'Pago via ' + formatPaymentMethodLabel(ride.paymentMethod)}. Toque para aceitar.`;
        sendPushNotification(
          driver.deviceToken,
          pushTitle,
          pushBody,
          { type: 'NEW_RIDE_REQUEST', rideId: ride.id, isShared: waveIsShared, seatsRequested: waveSeatsReq, isQueuedOffer: false },
          PUSH_CHANNELS.NEW_RIDE_ALARM
        ).catch(() => null);
      }
    }
  } catch (error) {
    console.error(`💥 [RADAR_ONDA_${waveNumber}_ERROR] Falha na corrida ${rideId}:`, error);
  }
}

export async function notifyDriversNewRide(rideId: string): Promise<void> {
  console.log(`
🚨 [RIDE_DISPATCH_RADAR] Iniciando busca progressiva (3.0 km -> 3.5 km -> 4.0 km) para corrida ID: ${rideId}`);
  const notifiedSet = new Set<string>();

  // Onda 1 (0s): Raio de 3.0 km
  await dispatchRadarWave(rideId, 3.0, 1, notifiedSet);

  // Onda 2 (+15s): Se não encontrou motorista, expande para 3.5 km
  setTimeout(() => {
    dispatchRadarWave(rideId, 3.5, 2, notifiedSet).catch(() => {});
  }, 15000);

  // Onda 3 (+30s): Se ainda não encontrou motorista, expande até 4.0 km
  setTimeout(() => {
    dispatchRadarWave(rideId, 4.0, 3, notifiedSet).catch(() => {});
  }, 30000);
}




export function isWithinGuineaBissau(lat: number, lng: number): boolean {
  const MIN_LAT = 10.8;
  const MAX_LAT = 12.8;
  const MIN_LNG = -16.8;
  const MAX_LNG = -13.6;

  return lat >= MIN_LAT && lat <= MAX_LAT && lng >= MIN_LNG && lng <= MAX_LNG;
}

export function maskPhoneNumber(phone?: string | null): string {
  if (!phone) return '****';
  const cleaned = phone.trim();
  if (cleaned.length <= 4) return '****';
  return cleaned.slice(0, 4) + ' **** ' + cleaned.slice(-3);
}

export function isValidCoordinate(lat: number, lng: number): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && !isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) return 0.5;
  const R = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.max(0.1, Number((R * c * 1.35).toFixed(2)));
}

export function calculateHaversineFallback(lat1: number, lon1: number, lat2: number, lon2: number) {
  if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) {
    throw new Error('INVALID_COORDINATES: Coordenadas geográficas inválidas.');
  }
  const distanceKm = calculateDistance(lat1, lon1, lat2, lon2);
  const durationMin = Math.max(1, Math.ceil((distanceKm / 30) * 60));
  return { distanceKm, durationMin };
}

export async function getRouteDistanceAndDuration(
  lat1: number, lon1: number,
  lat2: number, lon2: number,
  waypoints: Array<{lat: number, lng: number}> = []
) {
  if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) {
    throw new Error('INVALID_COORDINATES: Coordenadas de origem ou destino inválidas.');
  }

  const points = [{ lat: lat1, lng: lon1 }, ...waypoints, { lat: lat2, lng: lon2 }];

  if (!MAPBOX_ACCESS_TOKEN) {
    let totalDist = 0;
    for (let i = 0; i < points.length - 1; i++) {
      totalDist += calculateDistance(points[i].lat, points[i].lng, points[i + 1].lat, points[i + 1].lng);
    }
    return { distanceKm: Number(totalDist.toFixed(2)), durationMin: Math.max(1, Math.ceil((totalDist / 30) * 60)) };
  }

  try {
    const coordsStr = points.map(p => `${p.lng},${p.lat}`).join(';');
    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordsStr}?geometries=geojson&overview=simplified&access_token=${MAPBOX_ACCESS_TOKEN}`;
    const response = await axios.get(url, { timeout: 5000 });

    if (response.data?.code === 'Ok' && Array.isArray(response.data.routes) && response.data.routes.length > 0) {
      const route = response.data.routes[0];
      const totalDistanceMeters = Number(route.distance || 0);
      const totalDurationSeconds = Number(route.duration || 0);

      if (totalDistanceMeters > 0) {
        return {
          distanceKm: Math.max(0.1, Number((totalDistanceMeters / 1000).toFixed(2))),
          durationMin: Math.max(1, Math.ceil(totalDurationSeconds / 60))
        };
      }
    }
  } catch (error) {
    console.warn('⚠️ [MAPBOX] API externa indisponível. Utilizando Haversine de contingência.');
  }

  let fallbackTotalDist = 0;
  for (let i = 0; i < points.length - 1; i++) {
    fallbackTotalDist += calculateDistance(points[i].lat, points[i].lng, points[i + 1].lat, points[i + 1].lng);
  }
  return {
    distanceKm: Math.max(0.1, Number(fallbackTotalDist.toFixed(2))),
    durationMin: Math.max(1, Math.ceil((fallbackTotalDist / 30) * 60))
  };
}

export async function calculateRidePrice(
  distanceKm: number,
  durationMin: number,
  vehicleType: VehicleType | string,
  serviceType: ServiceType | string,
  coords?: {
    originLat?: number;
    originLng?: number;
    destinationLat?: number;
    destinationLng?: number;
    originAddress?: string;
    destinationAddress?: string;
  }
) {
  const vType = (vehicleType || 'PARTICULAR') as VehicleType;
  const sType = (serviceType || 'RIDE') as ServiceType;

  const [dbTariff, sysSettings, activeZones, dbNeighborhoods, dbCustomPlaces] = await Promise.all([
    prisma.tariffConfig.findUnique({
      where: { vehicleType_serviceType: { vehicleType: vType, serviceType: sType } }
    }).catch(() => null),
    prisma.systemConfig.findFirst().catch(() => null),
    prisma.tariffZone.findMany({ where: { isActive: true } }).catch(() => []),
    (prisma as any).neighborhood?.findMany?.().catch(() => []) ?? Promise.resolve([]),
    (prisma as any).customPlace?.findMany?.().catch(() => []) ?? Promise.resolve([]),
  ]);

  const fallback = FALLBACK_TARIFFS[vType] || FALLBACK_TARIFFS.PARTICULAR;

  const baseFare = dbTariff ? Number(dbTariff.baseFare) : fallback.baseFare;
  const perKm = dbTariff ? Number(dbTariff.perKmFare) : fallback.perKm;
  const perMin = dbTariff ? Number(dbTariff.perMinuteFare) : fallback.perMin;
  const minimumFare = dbTariff && Number(dbTariff.minimumFare) > 0 ? Number(dbTariff.minimumFare) : baseFare;
  const commissionRate = dbTariff ? Number(dbTariff.commissionRate) : fallback.commissionRate;
  const tariffSurge = dbTariff ? Number((dbTariff as any)?.surgeMultiplier || 1.00) : 1.00;
  const globalSurge = (sysSettings as any)?.globalSurgeActive
    ? Math.max(1.0, Number((sysSettings as any)?.globalSurgeMultiplier || 1.00))
    : 1.00;

  let effectiveSurge = Math.max(tariffSurge, globalSurge);
  let appliedRuleLabel: string | null = globalSurge > 1.0 ? `Pico (${globalSurge.toFixed(1)}x)` : null;
  let fixedZonePrice: number | null = null;

  // 1. Verificar zonas fixas / multiplicadores configurados no Painel Admin
  if (coords && coords.originLat !== undefined && coords.originLng !== undefined && activeZones.length > 0) {
    for (const z of activeZones) {
      if (z.centerLat !== null && z.centerLng !== null) {
        const zLat = Number(z.centerLat);
        const zLng = Number(z.centerLng);
        const radius = Number(z.radiusKm || 2.0);
        const distOrigin = calculateDistance(coords.originLat, coords.originLng, zLat, zLng);
        const distDest = (coords.destinationLat !== undefined && coords.destinationLng !== undefined)
          ? calculateDistance(coords.destinationLat, coords.destinationLng, zLat, zLng)
          : 999;

        if (distOrigin <= radius || distDest <= radius) {
          if (z.zoneType === 'FIXED_ROUTE' && z.fixedPriceXof && Number(z.fixedPriceXof) > 0) {
            fixedZonePrice = Math.round(Number(z.fixedPriceXof));
            appliedRuleLabel = `Tarifa Fixa Admin: ${z.name}`;
            break;
          } else if (Number(z.multiplier) > effectiveSurge) {
            effectiveSurge = Number(z.multiplier);
            appliedRuleLabel = `Zona ${z.name} (${effectiveSurge.toFixed(1)}x)`;
          }
        }
      }
    }
  }

  // 2. Para TÁXI e TOCA-TOCA (viagem urbana): consultar Tabela Oficial Ponto-a-Ponto DGVTT de Bissau
  if (fixedZonePrice === null && sType === ServiceType.RIDE && (vType === 'TAXI' || vType === 'TOCA_TOCA') && coords) {
    const dgvttMatch = findDgvttOfficialFare({
      originAddress: coords.originAddress,
      destinationAddress: coords.destinationAddress,
      originLat: coords.originLat,
      originLng: coords.originLng,
      destinationLat: coords.destinationLat,
      destinationLng: coords.destinationLng,
      extraZones: [
        ...activeZones.map((z: any) => ({ name: z.name, lat: Number(z.centerLat), lng: Number(z.centerLng) })),
        ...(Array.isArray(dbNeighborhoods) ? dbNeighborhoods : [])
          .filter((n: any) => n && n.isActive !== false)
          .map((n: any) => ({ name: n.name, lat: Number(n.latitude ?? n.lat ?? n.centerLat), lng: Number(n.longitude ?? n.lng ?? n.centerLng) })),
        ...(Array.isArray(dbCustomPlaces) ? dbCustomPlaces : [])
          .filter((p: any) => p && p.isActive !== false)
          .map((p: any) => ({ name: p.name, lat: Number(p.latitude ?? p.lat ?? p.centerLat), lng: Number(p.longitude ?? p.lng ?? p.centerLng) })),
      ].filter((item) => item.name && !isNaN(item.lat) && !isNaN(item.lng)),
    });
    if (dgvttMatch) {
      fixedZonePrice = dgvttMatch.priceXof;
      appliedRuleLabel = dgvttMatch.routeLabel;
    }
  }

  // 3. Cálculo dinâmico profissional (Moto, Moto-Carro, Particular, Entregas e rotas fora da tabela fixa)
  const rawVariable = Math.max(minimumFare, baseFare + (distanceKm * perKm) + (durationMin * perMin)) * effectiveSurge;
  const deliveryAdjusted = (sType === ServiceType.DELIVERY && fixedZonePrice === null) ? rawVariable * 1.15 : rawVariable;

  // Arredonda para múltiplo de 25 XOF para facilitar troco em dinheiro vivo em Bissau
  const roundedVariablePrice = Math.max(200, Math.round(deliveryAdjusted / 25) * 25);
  const finalPrice = fixedZonePrice !== null ? fixedZonePrice : roundedVariablePrice;

  return {
    totalPrice: Math.round(finalPrice),
    commissionRate,
    surgeMultiplier: effectiveSurge,
    appliedRuleLabel,
    isOfficialDgvtt: Boolean(appliedRuleLabel && appliedRuleLabel.includes('DGVTT')),
  };
}

export async function createRideAndInitiateEscrow(passengerId: string, data: {
  originLat: number; originLng: number; destinationLat: number; destinationLng: number;
  requestedVehicleType: VehicleType | string; serviceType: ServiceType | string;
  originAddress?: string; destinationAddress?: string;
  referencePoint?: string;
  pickupReferencePoint?: string;
  dropoffReferencePoint?: string;
  stops?: Array<{ address: string; lat: number; lng: number; status?: string; referencePoint?: string }>;
  paymentMethod?: PaymentMethod | string;
  payerPhone?: string;
  idempotencyKey?: string;
  estimatedPrice?: number;
  distanceKm?: number;
  estimatedDistanceKm?: number;
  durationMin?: number;
  estimatedDurationMin?: number;
  couponCode?: string;
  useCorporateAccount?: boolean;
    requireStartPin?: boolean;
    requireFinishPin?: boolean;
    isShared?: boolean;
    seatsRequested?: number;
}) {
  console.log(`📡 [CREATE_RIDE] Iniciando criação de corrida para Passageiro ID: ${passengerId}`);
  const {
    originLat, originLng, destinationLat, destinationLng,
    requestedVehicleType, serviceType, originAddress, destinationAddress,
    referencePoint, pickupReferencePoint, dropoffReferencePoint,
    stops = [], estimatedPrice
  } = data;

  if (!isValidCoordinate(originLat, originLng) || !isValidCoordinate(destinationLat, destinationLng)) {
    console.error(`❌ [CREATE_RIDE_ERROR] Coordenadas inválidas: Origem (${originLat}, ${originLng}) Destino (${destinationLat}, ${destinationLng})`);
    throw new Error('BAD_REQUEST: Coordenadas geográficas de origem ou destino inválidas.');
  }

  if (!isWithinGuineaBissau(originLat, originLng)) {
    console.error(`❌ [CREATE_RIDE_ERROR] Fora de Guiné-Bissau: (${originLat}, ${originLng})`);
    throw new Error('OUT_OF_SERVICE_AREA: O serviço Nô Bai 245 está disponível apenas no território da Guiné-Bissau.');
  }

  const passenger = await prisma.passenger.findUnique({
    where: { id: passengerId },
    select: { id: true, status: true, currentRideId: true, phone: true, paymentAccountNumber: true }
  });

  if (!passenger || passenger.status !== 'ACTIVE') {
    console.error(`❌ [CREATE_RIDE_ERROR] Passageiro inativo ou inexistente: ID ${passengerId}`);
    throw new Error('UNAUTHORIZED: Conta de passageiro inexistente, inativa ou suspensa.');
  }

  // 🛡️ Verificação Antifraude (Lista Negra / Blacklist)
  const cleanPPhone = (passenger.phone || '').replace(/\D/g, '');
  const blacklisted = await prisma.blacklistEntry.findFirst({
    where: {
      isActive: true,
      OR: [
        { identifierValue: passengerId },
        ...(cleanPPhone ? [{ identifierValue: { contains: cleanPPhone.slice(-9) } }] : []),
      ],
    },
  }).catch(() => null);

  if (blacklisted) {
    throw new Error(`FORBIDDEN: Conta bloqueada pela segurança (${blacklisted.reason}).`);
  }

  if (passenger.currentRideId) {
    const activeRide = await prisma.ride.findUnique({
      where: { id: passenger.currentRideId },
      select: { id: true, status: true, createdAt: true }
    });

    const isFinished = !activeRide || ['CANCELLED', 'COMPLETED'].includes(activeRide.status);
    const isStaleSearching = activeRide && ['SEARCHING', 'AWAITING_PAYMENT'].includes(activeRide.status) &&
      (Date.now() - new Date(activeRide.createdAt).getTime() > 3 * 60 * 1000);

    if (isFinished || isStaleSearching) {
      if (isStaleSearching && activeRide) {
        await prisma.ride.update({
          where: { id: activeRide.id },
          data: { status: RideStatus.CANCELLED, cancellationReason: 'TIMEOUT_EXPIRED' }
        }).catch(() => null);
      }

      await prisma.passenger.update({
        where: { id: passengerId },
        data: { currentRideId: null }
      });
    } else {
      console.warn(`⚠️ [CREATE_RIDE_WARN] Passageiro ${passengerId} tentou criar corrida mas já possui a corrida ativa: ${passenger.currentRideId}`);
      throw new Error('ACTIVE_RIDE_EXISTS: Passageiro já possui corrida ativa em andamento.');
    }
  }

  const chosenMethod = normalizePaymentMethod(data.paymentMethod);
  const isMobileMoney = chosenMethod === PaymentMethod.ORANGE_MONEY || chosenMethod === PaymentMethod.MTN_MOMO;
  const targetPayerPhone = String(data.payerPhone || passenger.paymentAccountNumber || passenger.phone || '').trim();
  if (isMobileMoney && !targetPayerPhone) {
    throw new Error('MISSING_PAYER_PHONE: Informe o número de telefone Mobile Money para concluir o pagamento.');
  }

  const routeWaypoints = stops.map(s => ({ lat: s.lat, lng: s.lng }));
  const fallbackRoute = await getRouteDistanceAndDuration(
    originLat, originLng, destinationLat, destinationLng, routeWaypoints
  );

  // 🟢 USA A QUILOMETRAGEM E DURAÇÃO EXATAS CALCULADAS NO APP DO PASSAGEIRO (MAPBOX) SE ENVIADAS
  const incomingDist = Number(data.distanceKm ?? data.estimatedDistanceKm ?? 0);
  const incomingDur = Number(data.durationMin ?? data.estimatedDurationMin ?? 0);

  const distanceKm = incomingDist > 0 ? Number(incomingDist.toFixed(2)) : fallbackRoute.distanceKm;
  const durationMin = incomingDur > 0 ? Math.max(1, Math.round(incomingDur)) : fallbackRoute.durationMin;

  const { totalPrice: calculatedPrice } = await calculateRidePrice(
    distanceKm,
    durationMin,
    requestedVehicleType as VehicleType,
    serviceType as ServiceType,
    { originLat, originLng, destinationLat, destinationLng, originAddress, destinationAddress }
  );

  const isSharedRequest = Boolean(data.isShared) && String(serviceType || 'RIDE').toUpperCase() === 'RIDE';
  let sharedSeatsRequested = 1;
  let appliedSharedDiscountPercent = 0;
  let rawBasePriceXof = (estimatedPrice && Number(estimatedPrice) > 0)
    ? Math.round(Number(estimatedPrice))
    : calculatedPrice;

  if (isSharedRequest) {
    const sharedPolicy = await getSharedRidePolicy();
    if (!sharedPolicy.enabled) {
      throw new Error('SHARED_DISABLED: Corridas partilhadas estao temporariamente desativadas.');
    }
    if (!isCategoryEligibleForShared(String(requestedVehicleType), sharedPolicy)) {
      throw new Error('SHARED_CATEGORY_NOT_ALLOWED: Esta categoria nao suporta corrida partilhada.');
    }
    sharedSeatsRequested = Math.floor(Number(data.seatsRequested || 1));
    if (!Number.isFinite(sharedSeatsRequested) || sharedSeatsRequested < 1 || sharedSeatsRequested > sharedPolicy.maxSeatsPerBooking) {
      throw new Error(`SHARED_INVALID_SEATS: Escolha entre 1 e ${sharedPolicy.maxSeatsPerBooking} lugares.`);
    }
    const sharedCalc = computeSharedPriceXof(calculatedPrice, sharedSeatsRequested, sharedPolicy.discountPercent);
    rawBasePriceXof = sharedCalc.totalPriceXof;
    appliedSharedDiscountPercent = sharedCalc.appliedDiscountPercent;
  }

  // 🎟️ Validação e Aplicação de Cupom Promocional (quando enviado pelo App)
  let appliedPromoId: string | null = null;
  let discountAmountXof = 0;
  if (data.couponCode && String(data.couponCode).trim().length > 0) {
    const cleanCode = String(data.couponCode).trim().toUpperCase();
    const promo = await prisma.promoCode.findUnique({ where: { code: cleanCode } }).catch(() => null);
    const now = new Date();
    const isPromoValid = promo && promo.isActive &&
      (!promo.expiresAt || now <= new Date(promo.expiresAt)) &&
      (promo.maxUsageTotal === null || promo.currentUsage < promo.maxUsageTotal) &&
      (!promo.minRideAmount || rawBasePriceXof >= Number(promo.minRideAmount));

    if (isPromoValid && promo) {
      const isPercent = promo.discountPercentage !== null && Number(promo.discountPercentage) > 0;
      if (isPercent) {
        discountAmountXof = Math.round((rawBasePriceXof * Number(promo.discountPercentage)) / 100);
        if (promo.maxDiscountAmount && discountAmountXof > Number(promo.maxDiscountAmount)) {
          discountAmountXof = Math.round(Number(promo.maxDiscountAmount));
        }
      } else if (promo.discountFixed !== null && Number(promo.discountFixed) > 0) {
        discountAmountXof = Math.round(Number(promo.discountFixed));
      }
      discountAmountXof = Math.min(rawBasePriceXof, Math.max(0, discountAmountXof));
      appliedPromoId = promo.id;
    }
  }

  let priceXof = Math.max(0, rawBasePriceXof - discountAmountXof);

  // 🏢 Verificação de Faturamento Corporativo B2B (quando solicitado pelo colaborador)
  let corporateAccountToCharge: { id: string; name: string } | null = null;
  if (data.useCorporateAccount && passenger.phone) {
    const digits = passenger.phone.replace(/\D/g, '');
    const last9 = digits.slice(-9);
    const emp = await (prisma as any).corporateEmployee.findFirst({
      where: {
        isActive: true,
        phone: { contains: last9 || digits },
        corporate: { isActive: true }
      },
      include: { corporate: true }
    }).catch(() => null);

    if (!emp || !emp.corporate) {
      throw new Error('CORPORATE_NOT_FOUND: Seu telefone não possui vínculo corporativo ativo.');
    }

    const creditLimit = Number(emp.corporate.creditLimitXof || 0);
    const currentBalance = Number(emp.corporate.currentBalanceXof || 0);
    const availableCredit = Math.max(0, creditLimit - currentBalance);

    if (availableCredit < priceXof) {
      throw new Error('CORPORATE_INSUFFICIENT_CREDIT: Saldo corporativo da empresa insuficiente para esta viagem.');
    }

    corporateAccountToCharge = { id: emp.corporate.id, name: emp.corporate.name };
  }

  const effectiveMethod = corporateAccountToCharge ? PaymentMethod.CASH : chosenMethod;
  const effectiveIsMobileMoney = !corporateAccountToCharge && isMobileMoney;
  const initialStatus = effectiveIsMobileMoney ? RideStatus.AWAITING_PAYMENT : RideStatus.SEARCHING;
  const initialTxStatus = TransactionStatus.PENDING;

  const isDeliveryService = String(serviceType || '').toUpperCase() === 'DELIVERY';
  const useStartPin = data.requireStartPin !== undefined ? Boolean(data.requireStartPin) : true;
  const useFinishPin = isDeliveryService ? (data.requireFinishPin !== undefined ? Boolean(data.requireFinishPin) : true) : false;
  const startOtp = useStartPin ? Math.floor(1000 + Math.random() * 9000).toString() : null;
  const finishOtp = useFinishPin ? Math.floor(1000 + Math.random() * 9000).toString() : null;

  const formattedStops = stops.map((s, idx) => ({
    ...s,
    order: idx + 1,
    status: s.status || 'PENDING',
    referencePoint: s.referencePoint || (idx === stops.length - 1 ? dropoffReferencePoint : null)
  }));

  const { ride } = await prisma.$transaction(async (tx) => {
    const newRide = await tx.ride.create({
      data: {
        passengerId,
        serviceType: (serviceType || 'RIDE') as ServiceType,
        requestedVehicleType: (requestedVehicleType || 'PARTICULAR') as VehicleType,
        paymentMethod: effectiveMethod,
        originAddress: originAddress || '',
        originLat,
        originLng,
        destinationAddress: destinationAddress || '',
        destinationLat,
        destinationLng,
        referencePoint: corporateAccountToCharge
          ? `[B2B: ${corporateAccountToCharge.name}] ${referencePoint || pickupReferencePoint || ''}`.trim()
          : (referencePoint || pickupReferencePoint || null),
        stops: formattedStops.length > 0 ? formattedStops : undefined,
        distanceKm,
        durationMin,
        estimatedPriceXof: rawBasePriceXof,
        priceXof,
        promoCodeId: appliedPromoId,
        discountAmount: discountAmountXof,
        status: initialStatus,
        startOtp,
        finishOtp,
        isShared: isSharedRequest,
        seatsRequested: sharedSeatsRequested,
        sharedDiscountPercent: appliedSharedDiscountPercent,
      }
    });

    if (appliedPromoId) {
      await tx.promoCode.update({
        where: { id: appliedPromoId },
        data: { currentUsage: { increment: 1 } }
      }).catch(() => null);
    }

    if (corporateAccountToCharge && priceXof > 0) {
      await (tx as any).corporateAccount.update({
        where: { id: corporateAccountToCharge.id },
        data: { currentBalanceXof: { increment: priceXof } }
      });
    }

    await tx.passenger.update({
      where: { id: passengerId },
      data: { currentRideId: newRide.id }
    });

    const payRef = `PAY-${newRide.id.slice(0, 8)}-${Date.now()}`;
    (newRide as any)._payRef = payRef;
    if (!isMobileMoney) {
      await tx.transaction.create({
        data: {
          passengerId,
          rideId: newRide.id,
          type: TransactionType.RIDE_PAYMENT,
          status: initialTxStatus,
          amount: priceXof,
          reference: payRef,
          paymentMethod: chosenMethod,
          idempotencyKey: data.idempotencyKey
        }
      });
    }

    await tx.rideEventLog.create({
      data: {
        rideId: newRide.id,
        status: initialStatus,
        triggeredBy: UserType.PASSENGER,
        userId: passengerId,
        lat: originLat,
        lng: originLng
      }
    });

    return { ride: newRide };
  });

  if (isMobileMoney) {
    const paymentReference = (ride as any)._payRef || `PAY-${ride.id.slice(0, 8)}-${Date.now()}`;
    const chargeResult = await chargePassengerMobileMoney({
      passengerId,
      rideId: ride.id,
      transactionId: paymentReference,
      phone: targetPayerPhone,
      amount: priceXof,
      provider: chosenMethod,
    });

    if (!chargeResult.success) {
      await prisma.$transaction(async (tx) => {
        await tx.ride.update({
          where: { id: ride.id },
          data: { status: RideStatus.CANCELLED, cancellationReason: `PAYMENT_INIT_FAILED: ${chargeResult.details || chargeResult.error || 'Falha na operadora'}` },
        });
        await tx.passenger.update({ where: { id: passengerId }, data: { currentRideId: null } });
      }).catch(() => null);
      throw new Error(`PAYMENT_INIT_FAILED: ${chargeResult.details || 'Não foi possível iniciar o pagamento Mobile Money.'}`);
    }

    return {
      success: true,
      pendingVerification: true,
      ride,
      payment: {
        provider: chosenMethod,
        providerLabel: formatPaymentMethodLabel(chosenMethod),
        reference: paymentReference,
        providerRef: chargeResult.providerRef || paymentReference,
        paymentUrl: chargeResult.paymentUrl || null,
        phone: targetPayerPhone,
        amountXOF: priceXof,
      },
    };
  }

  console.log(`✅ [CREATE_RIDE_SUCCESS] Corrida ${ride.id} criada! Distância: ${distanceKm} km | Valor: ${ride.priceXof} XOF`);
  return { success: true, pendingVerification: false, ride };
}

export async function searchLandmarks(query: string) {
  if (!query || query.trim().length < 2) return [];

  const cleanQuery = query.trim().toLowerCase();

  const places = await prisma.customPlace.findMany({
    where: {
      isActive: true,
      OR: [
        { name: { contains: cleanQuery, mode: 'insensitive' } },
        { popularName: { contains: cleanQuery, mode: 'insensitive' } },
        { searchKeywords: { has: cleanQuery } },
        { neighborhood: { name: { contains: cleanQuery, mode: 'insensitive' } } }
      ]
    },
    include: {
      neighborhood: {
        select: { name: true }
      }
    },
    take: 10
  });

  return places.map(place => {
    const neighborhood = place.neighborhood?.name || 'Bissau';
    const mainTitle = place.name;
    const subTitle = `${neighborhood}${place.referenceNotes ? ` • ${place.referenceNotes}` : ''}`;
    const display = place.popularName
      ? `${place.name} (${place.popularName}) - ${neighborhood}`
      : `${place.name} - ${neighborhood}`;

    return {
      id: place.id,
      name: place.name,
      popularName: place.popularName,
      neighborhoodName: neighborhood,
      neighborhood: neighborhood,
      latitude: place.latitude,
      longitude: place.longitude,
      referenceNotes: place.referenceNotes,
      title: mainTitle,
      subtitle: subTitle,
      displayText: display
    };
  });
}

// -----------------------------------------------------------------------------
// ACEITAR CORRIDA
// -----------------------------------------------------------------------------
export async function acceptRideLogic(rideId: string, driverId: string) {
  console.log(`📡 [ACCEPT_RIDE] Motorista ${driverId} solicitou aceite da corrida ${rideId}`);
  const driver = await prisma.driver.findUnique({ where: { id: driverId } });
  if (!driver || !driver.isOnline || driver.status !== 'APPROVED') {
    console.error(`❌ [ACCEPT_RIDE_ERROR] Motorista ${driverId} não está aprovado ou online.`);
    throw new Error('DRIVER_UNAVAILABLE: Motorista indisponível ou conta não aprovada.');
  }

  const ride = await prisma.ride.findUnique({ where: { id: rideId } });
  if (!ride || ride.status !== RideStatus.SEARCHING) {
    console.warn(`⚠️ [ACCEPT_RIDE_WARN] Corrida ${rideId} não está mais em SEARCHING (Status atual: ${ride?.status})`);
    throw new Error('RIDE_UNAVAILABLE: Corrida indisponível ou já aceita por outro motorista.');
  }

  const acceptingSharedRide = Boolean((ride as any).isShared);
  if (acceptingSharedRide && (driver as any).acceptsSharedRides === false) {
    throw new Error('SHARED_DISABLED_BY_DRIVER: Ative "Corridas Partilhadas" nas configuracoes do veiculo para aceitar.');
  }

  if (driver.currentRideId) {
    const currentActiveRide = await prisma.ride.findUnique({
      where: { id: driver.currentRideId },
      select: { status: true, isShared: true, sharedGroupId: true }
    });

    if (!currentActiveRide || ['CANCELLED', 'COMPLETED'].includes(currentActiveRide.status)) {
      await prisma.driver.update({
        where: { id: driverId },
        data: { currentRideId: null, isAvailable: true }
      });
    } else if (!acceptingSharedRide || !currentActiveRide.isShared || !currentActiveRide.sharedGroupId) {
      console.warn(`⚠️ [ACCEPT_RIDE_WARN] Motorista ${driverId} já possui a corrida ativa: ${driver.currentRideId}`);
      throw new Error('DRIVER_BUSY: Você já possui uma corrida em andamento. Conclua-a antes de aceitar uma nova.');
    }
  }

  const currentBalance = Number(driver.walletBalance || 0);
  const [acceptSysCfg, acceptTariff] = await Promise.all([
    prisma.systemConfig.findFirst().catch(() => null),
    prisma.tariffConfig.findFirst({
      where: {
        vehicleType: ride.requestedVehicleType,
        ...((ride as any).serviceType ? { serviceType: (ride as any).serviceType } : {}),
      },
    }).catch(() => null),
  ]);
  const minOnlineReq = Math.max(MIN_DRIVER_BALANCE_FOR_ONLINE, Number((acceptSysCfg as any)?.minDriverBalanceXof ?? 0));
  const acceptCommRate = Number(acceptTariff?.commissionRate ?? (acceptSysCfg as any)?.defaultCommissionRate ?? 15);
  const requiredCommissionFee = Math.round((Number(ride.priceXof || 0) * acceptCommRate) / 100);

  let effectiveAcceptBalance = currentBalance;
  const promoAcceptActive = isLaunchPromoActive();
  const acceptTargetReq = promoAcceptActive
    ? Math.max(minOnlineReq, requiredCommissionFee)
    : (ride.paymentMethod === PaymentMethod.CASH ? Math.max(1, requiredCommissionFee) : 1);

  if (effectiveAcceptBalance < acceptTargetReq && promoAcceptActive) {
    const promoAccept = await ensureDriverLaunchPromoTopUp(driverId, acceptTargetReq).catch(() => null);
    if (promoAccept) effectiveAcceptBalance = promoAccept.walletBalance;
  }

  if (effectiveAcceptBalance <= 0) {
    await prisma.driver.update({
      where: { id: driverId },
      data: { isOnline: false, isAvailable: false }
    }).catch(() => null);
    console.warn(`⚠️ [ACCEPT_RIDE_WARN] Motorista ${driverId} com saldo zerado (${effectiveAcceptBalance} XOF) — desconectado automaticamente.`);
    throw new Error(`INSUFFICIENT_DRIVER_BALANCE: Seu saldo está zerado (${effectiveAcceptBalance.toLocaleString('pt-GW')} XOF). Recarregue sua carteira para continuar operando.`);
  }

  if (ride.paymentMethod === PaymentMethod.CASH && effectiveAcceptBalance < requiredCommissionFee) {
    console.warn(`⚠️ [ACCEPT_RIDE_WARN] Motorista ${driverId} sem saldo para cobrir a comissão (${effectiveAcceptBalance} XOF < ${requiredCommissionFee} XOF)`);
    throw new Error(`INSUFFICIENT_DRIVER_BALANCE: Seu saldo (${effectiveAcceptBalance.toLocaleString('pt-GW')} XOF) não cobre a comissão desta corrida em dinheiro (${requiredCommissionFee.toLocaleString('pt-GW')} XOF). Recarregue sua carteira ou aceite corridas pagas antecipadamente.`);
  }

  const targetStatus: RideStatus = RideStatus.ACCEPTED;

  const result = await prisma.$transaction(async (tx) => {
    let assignedSharedGroupId: string | null = null;
    let assignedStopOrder: number | null = null;

    if (acceptingSharedRide) {
      // Lock de linha no motorista para impedir race condition entre dois aceites simultaneos
      await tx.$queryRaw`SELECT id FROM "Driver" WHERE id = ${driverId}::uuid FOR UPDATE`;

      const seatsReq = Math.max(1, Number((ride as any).seatsRequested || 1));
      const existingDriverInTx = await tx.driver.findUnique({
        where: { id: driverId },
        select: { currentRideId: true, vehicleType: true, vehicleSeats: true },
      });

      if (existingDriverInTx?.currentRideId) {
        const curRideTx = await tx.ride.findUnique({
          where: { id: existingDriverInTx.currentRideId },
          select: { status: true, isShared: true },
        });
        if (curRideTx && !['CANCELLED', 'COMPLETED'].includes(curRideTx.status) && !curRideTx.isShared) {
          throw new Error('DRIVER_BUSY: Você já possui uma corrida privada em andamento.');
        }
      }

      const activeGroup = await tx.sharedTripGroup.findFirst({
        where: { driverId, status: { in: ['OPEN', 'FULL'] } },
        orderBy: { createdAt: 'desc' },
      });

      if (activeGroup) {
        await tx.$queryRaw`SELECT id FROM "SharedTripGroup" WHERE id = ${activeGroup.id}::uuid FOR UPDATE`;
        const lockedGroup = await tx.sharedTripGroup.findUnique({
          where: { id: activeGroup.id },
          include: {
            rides: {
              where: { status: { in: [RideStatus.ACCEPTED, RideStatus.ARRIVED, RideStatus.IN_PROGRESS] } },
              select: { seatsRequested: true, stopOrder: true },
            },
          },
        });
        if (!lockedGroup || !['OPEN', 'FULL'].includes(lockedGroup.status)) {
          throw new Error('SHARED_GROUP_CLOSED: Este grupo partilhado ja foi encerrado.');
        }
        if (!lockedGroup.acceptingMore) {
          throw new Error('SHARED_PAUSED: Voce pausou novos embarques nesta viagem.');
        }
        if (lockedGroup.vehicleType !== ride.requestedVehicleType) {
          throw new Error('SHARED_CATEGORY_MISMATCH: Categoria diferente da viagem partilhada atual.');
        }
        const occupiedNow = lockedGroup.rides.reduce((s, r) => s + Math.max(1, Number(r.seatsRequested || 1)), 0);
        const maxSeatsNow = Number(lockedGroup.maxSeats || getEffectiveMaxSeats(driver.vehicleType, driver.vehicleSeats));
        if (occupiedNow + seatsReq > maxSeatsNow) {
          throw new Error(`SHARED_FULL: Restam apenas ${Math.max(0, maxSeatsNow - occupiedNow)} lugar(es) disponiveis.`);
        }
        const newOccupied = occupiedNow + seatsReq;
        const maxOrder = lockedGroup.rides.reduce((m, r) => Math.max(m, Number(r.stopOrder || 0)), 0);
        assignedSharedGroupId = lockedGroup.id;
        assignedStopOrder = maxOrder + 1;

        await tx.sharedTripGroup.update({
          where: { id: lockedGroup.id },
          data: {
            seatsOccupied: newOccupied,
            status: newOccupied >= maxSeatsNow ? 'FULL' : 'OPEN',
          },
        });

        await tx.driver.update({
          where: { id: driverId },
          data: {
            currentRideId: existingDriverInTx?.currentRideId || rideId,
            isAvailable: false,
          },
        });
      } else {
        const maxSeatsNew = getEffectiveMaxSeats(driver.vehicleType, driver.vehicleSeats);
        if (seatsReq > maxSeatsNew) {
          throw new Error(`SHARED_CAPACITY_EXCEEDED: Seu veiculo comporta ate ${maxSeatsNew} lugares.`);
        }
        const routeBearingDeg = computeBearingDeg(
          Number(ride.originLat),
          Number(ride.originLng),
          Number(ride.destinationLat),
          Number(ride.destinationLng)
        );
        const newGroup = await tx.sharedTripGroup.create({
          data: {
            driverId,
            vehicleType: driver.vehicleType,
            status: seatsReq >= maxSeatsNew ? 'FULL' : 'OPEN',
            maxSeats: maxSeatsNew,
            seatsOccupied: seatsReq,
            acceptingMore: true,
            originLat: Number(ride.originLat),
            originLng: Number(ride.originLng),
            destinationLat: Number(ride.destinationLat),
            destinationLng: Number(ride.destinationLng),
            routeBearingDeg,
          },
        });
        assignedSharedGroupId = newGroup.id;
        assignedStopOrder = 1;

        await tx.driver.update({
          where: { id: driverId },
          data: { currentRideId: rideId, isAvailable: false },
        });
      }
    } else {
      await tx.driver.update({
        where: { id: driverId },
        data: { currentRideId: rideId, isAvailable: false }
      });
    }

    const updatedRide = await tx.ride.updateMany({
      where: { id: rideId, status: RideStatus.SEARCHING },
      data: {
        driverId,
        status: targetStatus,
        acceptedAt: new Date(),
        driverVehiclePlate: driver.vehiclePlate,
        driverVehicleType: driver.vehicleType,
        ...(assignedSharedGroupId ? { sharedGroupId: assignedSharedGroupId, stopOrder: assignedStopOrder } : {}),
        version: { increment: 1 }
      }
    });

    if (updatedRide.count === 0) {
      throw new Error('RIDE_ALREADY_TAKEN: Esta corrida acabou de ser aceita por outro colega.');
    }

    await (tx as any).rideOffer.updateMany({
      where: { rideId, driverId },
      data: { status: RideOfferStatus.ACCEPTED }
    }).catch(() => null);

    await (tx as any).rideEventLog.create({
      data: {
        rideId,
        status: targetStatus,
        triggeredBy: UserType.DRIVER,
        userId: driverId
      }
    });

    const res = await tx.ride.findUnique({
      where: { id: rideId },
      include: {
        passenger: {
          select: { id: true, fullName: true, profilePicture: true, ratingAverage: true, phone: true, deviceToken: true }
        },
        driver: {
          select: { id: true, fullName: true, profilePicture: true, vehicleBrand: true, vehicleColor: true, vehiclePlate: true, vehicleType: true, ratingAverage: true, phone: true }
        }
      }
    });

    if (!res) throw new Error('NOT_FOUND: Corrida não encontrada no banco de dados.');

    return res;
  });

  console.log(`🚗 [RIDE_LOG_ACCEPT] Motorista "${result.driver?.fullName}" aceitou a corrida ID: ${result.id}`);

  const syncedPrice = Math.round(Number(result.priceXof || 0));
  const syncedDistance = Number(Number(result.distanceKm || 0).toFixed(2));
  const syncedDuration = Number(result.durationMin || 0);

  const passengerAcceptedPayload = {
    rideId: result.id,
    status: targetStatus,
    driverId: result.driverId,
    driverName: result.driver?.fullName || 'Motorista',
    driverPhone: null,
    driverPhoto: result.driver?.profilePicture || null,
    carModel: result.driver?.vehicleBrand || 'Veículo Padrão',
    carColor: result.driver?.vehicleColor || 'BRANCO',
    licensePlate: result.driver?.vehiclePlate || 'N/A',
    vehicleType: result.driver?.vehicleType || 'PARTICULAR',
    driverRating: Number(result.driver?.ratingAverage || 5.0),
    startOtp: result.startOtp || null,
    priceXof: syncedPrice,
    fareXOF: syncedPrice,
    distanceKm: syncedDistance,
    durationMin: syncedDuration,
    originAddress: result.originAddress,
    destinationAddress: result.destinationAddress,
    pickupReferencePoint: (result as any).pickupReferencePoint || result.referencePoint || '',
    dropoffReferencePoint: (result as any).dropoffReferencePoint || '',
    isQueuedRide: false,
    isShared: Boolean((result as any).isShared),
    seatsRequested: Math.max(1, Number((result as any).seatsRequested || 1)),
    sharedGroupId: (result as any).sharedGroupId || null,
  };

  const notifyDedupeKey = `ride_accepted_notified:${result.id}`;
  const alreadyNotified = await safeRedis.get(notifyDedupeKey).catch(() => null);
  if (!alreadyNotified) {
    await safeRedis.set(notifyDedupeKey, '1', 120).catch(() => null);

    const uniquePassengerRooms = Array.from(new Set([
      result.id,
      result.passengerId,
      `passenger_${result.passengerId}`,
      `passenger:${result.passengerId}`,
      `user_${result.passengerId}`
    ].filter(Boolean)));

    const ioInstance = getIo();
    if (ioInstance && uniquePassengerRooms.length > 0) {
      ioInstance.to(uniquePassengerRooms).emit('ride:accepted', passengerAcceptedPayload);
    } else {
      safeSocketEmit(`passenger_${result.passengerId}`, 'ride:accepted', passengerAcceptedPayload);
    }

    if (result.passenger?.deviceToken) {
      sendPushNotification(
        result.passenger.deviceToken,
        '✅ Corrida Aceita!',
        `O motorista ${result.driver?.fullName || 'parceiro'} aceitou sua corrida e está a caminho!`,
        { type: 'RIDE_ACCEPTED', rideId: result.id, status: targetStatus },
        PUSH_CHANNELS.RIDE_UPDATE
      ).catch(err => console.error('❌ Erro no Push de Aceite:', err));
    }
  }

  if ((result as any).sharedGroupId) {
    emitSharedGroupUpdate((result as any).sharedGroupId).catch(() => null);
  }

  return {
    ...result,
    priceXof: syncedPrice,
    fareXOF: syncedPrice,
    distanceKm: syncedDistance,
    durationMin: syncedDuration,
    passenger: result.passenger ? { ...result.passenger, phone: maskPhoneNumber(result.passenger.phone) } : null,
    driver: result.driver ? { ...result.driver, phone: maskPhoneNumber(result.driver.phone) } : null
  };
}

export const acceptRide = acceptRideLogic;

// -----------------------------------------------------------------------------
// CHEGADA DO MOTORISTA
// -----------------------------------------------------------------------------
export async function driverArrivedLogic(rideId: string, driverId: string) {
  console.log(`📡 [ARRIVED_RIDE] Motorista ${driverId} informou chegada ao local na corrida ${rideId}`);
  const ride = await prisma.ride.findUnique({
    where: { id: rideId },
    include: {
      passenger: {
        select: { id: true, fullName: true, profilePicture: true, ratingAverage: true, phone: true, deviceToken: true }
      }
    }
  });
  if (!ride || ride.driverId !== driverId) throw new Error('UNAUTHORIZED: Motorista não associado a esta viagem.');
  if (ride.status === RideStatus.ARRIVED || ride.status === RideStatus.IN_PROGRESS) {
    console.log(`ℹ️ [ARRIVED_IDEMPOTENT] Corrida ${rideId} já estava em status ${ride.status}.`);
    return {
      ...ride,
      passenger: ride.passenger ? { ...ride.passenger, phone: maskPhoneNumber(ride.passenger.phone) } : null
    };
  }
  if (ride.status !== RideStatus.ACCEPTED) throw new Error('INVALID_STATUS: A corrida não está em estado aceito.');

  const updated = await prisma.$transaction(async (tx) => {
    const updatedRide = await tx.ride.update({
      where: { id: rideId },
      data: { status: RideStatus.ARRIVED, arrivedAt: new Date(), version: { increment: 1 } },
      include: {
        passenger: {
          select: { id: true, fullName: true, profilePicture: true, ratingAverage: true, phone: true, deviceToken: true }
        }
      }
    });

    await (tx as any).rideEventLog.create({
      data: {
        rideId,
        status: RideStatus.ARRIVED,
        triggeredBy: UserType.DRIVER,
        userId: driverId
      }
    });

    return updatedRide;
  });

  console.log(`📍 [RIDE_LOG_ARRIVED] Motorista chegou ao local de embarque da corrida ID: ${rideId}`);

  const arrivedPayload = {
    rideId: updated.id,
    status: 'ARRIVED',
    startOtp: updated.startOtp
  };

  const passengerRooms = [
    updated.id,
    updated.passengerId,
    `passenger_${updated.passengerId}`,
    `passenger:${updated.passengerId}`,
    `user_${updated.passengerId}`
  ];

  passengerRooms.forEach(room => {
    safeSocketEmit(room, 'ride:arrived', arrivedPayload);
    safeSocketEmit(room, 'ride:driver_arrived', arrivedPayload);
  });

  if (updated.passenger?.deviceToken) {
    sendPushNotification(
      updated.passenger.deviceToken,
      '📍 Motorista Chegou!',
      `Seu motorista está no local. Informe o código PIN ${updated.startOtp} ao embarcar.`,
      { type: 'DRIVER_ARRIVED', rideId: updated.id, startOtp: updated.startOtp, status: 'ARRIVED' },
      PUSH_CHANNELS.RIDE_UPDATE
    ).catch(err => console.error('⚠️ Falha ao enviar push de chegada ao passageiro:', err));
  }

  if ((updated as any).sharedGroupId) {
    emitSharedGroupUpdate(String((updated as any).sharedGroupId)).catch(() => null);
  }

  return {
    ...updated,
    passenger: updated.passenger ? { ...updated.passenger, phone: maskPhoneNumber(updated.passenger.phone) } : null
  };
}

// -----------------------------------------------------------------------------
// INÍCIO DA VIAGEM
// -----------------------------------------------------------------------------
export async function startRideLogic(rideId: string, driverId: string, otpInput: string) {
  console.log(`📡 [START_RIDE] Motorista ${driverId} solicitou início da corrida ${rideId} com OTP: "${otpInput}"`);
  const ride = await prisma.ride.findUnique({
    where: { id: rideId },
    include: { passenger: { select: { id: true, deviceToken: true } } }
  });
  if (!ride || ride.driverId !== driverId) throw new Error('UNAUTHORIZED: Operação não autorizada.');
  if (ride.status === RideStatus.IN_PROGRESS) {
    console.log(`ℹ️ [START_IDEMPOTENT] Corrida ${rideId} já estava em andamento.`);
    return ride;
  }
  if (ride.status === RideStatus.COMPLETED || ride.status === RideStatus.CANCELLED) {
    throw new Error('STATE_CONFLICT: Esta corrida já foi encerrada.');
  }

  if (ride.startOtp) {
    const cleanInputRaw = String(otpInput || '').trim();
    if (!cleanInputRaw) {
      throw new Error('INVALID_OTP: O código PIN de embarque/coleta é obrigatório.');
    }
    const cleanOtpInput = cleanInputRaw.padStart(4, '0');
    const cleanStartOtp = String(ride.startOtp).trim().padStart(4, '0');

    if (cleanStartOtp !== cleanOtpInput) {
      console.error(`❌ [START_RIDE_ERROR] PIN incorreto! Esperado: "${cleanStartOtp}", Recebido: "${cleanOtpInput}"`);
      throw new Error('INVALID_OTP: O código PIN informado está incorreto.');
    }
  }

  const updatedRide = await prisma.$transaction(async (tx) => {
    const updatedRes = await tx.ride.update({
      where: { id: rideId },
      data: { status: RideStatus.IN_PROGRESS, startedAt: new Date(), version: { increment: 1 } }
    });

    await (tx as any).rideEventLog.create({
      data: {
        rideId,
        status: RideStatus.IN_PROGRESS,
        triggeredBy: UserType.DRIVER,
        userId: driverId
      }
    });

    return updatedRes;
  });

  console.log(`🟢 [START_RIDE_SUCCESS] Corrida ${rideId} iniciada com sucesso!`);

  const startPayload = {
    rideId: ride.id,
    status: 'IN_PROGRESS',
    originAddress: ride.originAddress,
    destinationAddress: ride.destinationAddress,
    priceXof: Math.round(Number(ride.priceXof || 0)),
    distanceKm: Number(Number(ride.distanceKm || 0).toFixed(2))
  };

  const passengerRooms = [
    ride.id,
    ride.passengerId,
    `passenger_${ride.passengerId}`,
    `passenger:${ride.passengerId}`,
    `user_${ride.passengerId}`
  ];

  passengerRooms.forEach(room => {
    safeSocketEmit(room, 'ride:started', startPayload);
  });

  if (ride.passenger?.deviceToken) {
    sendPushNotification(
      ride.passenger.deviceToken,
      '🚕 Viagem Iniciada!',
      'Sua viagem com o Nô Bai 245 começou. Tenha uma excelente viagem!',
      { type: 'RIDE_STARTED', rideId: ride.id, status: 'IN_PROGRESS' },
      PUSH_CHANNELS.RIDE_UPDATE
    ).catch(err => console.error('❌ Erro no Push de início:', err));
  }

  if ((updatedRide as any).sharedGroupId) {
    emitSharedGroupUpdate(String((updatedRide as any).sharedGroupId)).catch(() => null);
  }

  return updatedRide;
}

// -----------------------------------------------------------------------------
// 4. PROXIMIDADE DO MOTORISTA
// -----------------------------------------------------------------------------
export async function notifyDriverNearbyIfClose(rideId: string, distanceMeters: number) {
  if (distanceMeters > 300) return;

  console.log(`📍 [NEARBY_DEBUG] Motorista a ${Math.round(distanceMeters)}m do embarque na corrida ID: ${rideId}`);

  const ride = await prisma.ride.findUnique({
    where: { id: rideId },
    include: { passenger: { select: { deviceToken: true } } }
  });
  if (!ride || ride.status !== 'ACCEPTED') return;

  const nearbyPayload = { rideId: ride.id };

  const passengerRooms = [
    ride.id,
    ride.passengerId,
    `passenger_${ride.passengerId}`,
    `passenger:${ride.passengerId}`
  ];

  passengerRooms.forEach(room => {
    safeSocketEmit(room, 'ride:driver_nearby', nearbyPayload);
  });

  if (ride.passenger?.deviceToken) {
    sendPushNotification(
      ride.passenger.deviceToken,
      '📍 Motorista Chegando!',
      'Seu motorista está a menos de 300 metros do local de embarque.',
      { type: 'DRIVER_NEARBY', rideId: ride.id },
      PUSH_CHANNELS.RIDE_UPDATE
    ).catch(err => console.error('❌ Erro no Push de proximidade:', err));
  }
}

// -----------------------------------------------------------------------------
// 5. FINALIZAÇÃO DA CORRIDA E LIQUIDAÇÃO (COM DÉBITO AUTOMÁTICO DE COMISSÃO)
// -----------------------------------------------------------------------------
export async function finalizeRideAndCharge(
  rideId: string,
  finalLat: number,
  finalLng: number,
  finishOtpInput?: string,
  expectedDriverId?: string
): Promise<FinalizeRideResult> {
  console.log(`🏁 [FINALIZE_DEBUG] Iniciando finalização da corrida ${rideId}. Destino final: (${finalLat}, ${finalLng})`);

  if (!isValidCoordinate(finalLat, finalLng)) {
    console.error(`❌ [FINALIZE_ERROR] Coordenadas de desembarque inválidas: (${finalLat}, ${finalLng})`);
    throw new Error('INVALID_COORDINATES: Coordenadas finais de desembarque inválidas.');
  }

  const ride = await prisma.ride.findUnique({
    where: { id: rideId },
    include: { driver: true, passenger: true }
  });

  if (!ride || !ride.driver || !ride.passenger) {
    console.error(`❌ [FINALIZE_ERROR] Dados incompletos para a corrida ID ${rideId}`);
    throw new Error('NOT_FOUND: Dados completos da corrida não localizados.');
  }

  if (expectedDriverId && ride.driverId && ride.driverId !== expectedDriverId) {
    console.warn(`🛑 [FINALIZE_AUTH_WARN] Motorista ${expectedDriverId} tentou finalizar corrida ${rideId} de ${ride.driverId}`);
    throw new Error('UNAUTHORIZED_DRIVER: Esta corrida pertence a outro motorista.');
  }

  if (ride.status === RideStatus.COMPLETED) {
    console.log(`ℹ️ [FINALIZE_IDEMPOTENT] Corrida ID ${rideId} já foi finalizada anteriormente. Retornando recibo consolidado.`);
    const existingDriver = await prisma.driver.findUnique({ where: { id: ride.driverId! }, select: { walletBalance: true, currentRideId: true } });
    return {
      success: true,
      fareXOF: Math.round(Number(ride.priceXof || 0)),
      driverEarnings: Math.round(Number(ride.driverEarnings || 0)),
      platformFee: Math.round(Number(ride.platformFee || 0)),
      distanceKm: Number(ride.distanceKm || 0),
      paymentMethod: ride.paymentMethod,
      hasQueuedRide: Boolean(existingDriver?.currentRideId),
      nextRideId: existingDriver?.currentRideId || null,
      alreadyCompleted: true,
    } as any;
  }

  if (ride.status === RideStatus.CANCELLED) {
    console.warn(`⚠️ [FINALIZE_WARN] Corrida ID ${rideId} já estava cancelada.`);
    throw new Error('RIDE_CANCELLED: Esta corrida foi cancelada anteriormente.');
  }

  const isDeliveryRide = String((ride as any).serviceType || '').toUpperCase() === 'DELIVERY';
  const rideFinishOtp = isDeliveryRide ? (ride as any).finishOtp : null;
  if (rideFinishOtp) {
    const cleanInputRaw = String(finishOtpInput || '').trim();
    if (!cleanInputRaw) {
      throw new Error('FINISH_OTP_REQUIRED: Informe o código PIN de 4 dígitos de entrega/chegada para concluir.');
    }
    const cleanInput = cleanInputRaw.padStart(4, '0');
    const cleanDbOtp = String(rideFinishOtp).trim().padStart(4, '0');

    if (cleanDbOtp !== cleanInput) {
      console.error(`❌ [FINALIZE_ERROR] PIN de confirmação incorreto! Esperado: "${cleanDbOtp}", Informado: "${cleanInput}"`);
      throw new Error('INVALID_OTP: O código PIN de entrega/chegada informado está incorreto.');
    }
  }

  // 🟢 PRESERVA O VALOR E A QUILOMETRAGEM ACORDADOS NA CORRIDA PARA EVITAR DIVERGÊNCIA ENTRE APPS
  const calculatedFare = Math.round(Number(ride.priceXof || 0));
  const savedDistanceKm = Number(ride.distanceKm || 0);
  let distanceKm = savedDistanceKm > 0
    ? Number(savedDistanceKm.toFixed(2))
    : (await getRouteDistanceAndDuration(Number(ride.originLat), Number(ride.originLng), finalLat, finalLng)).distanceKm;

  // 🛡️ PROTEÇÃO ANTI-SALTO DE GPS (SANIDADE DE DISTÂNCIA URBANA)
  if (savedDistanceKm <= 0 && distanceKm > 0) {
    const elapsedMinutes = ride.startedAt
      ? Math.max(10, (Date.now() - new Date(ride.startedAt).getTime()) / 60000)
      : 60;
    const maxPlausibleKm = Number(((elapsedMinutes / 60) * 110).toFixed(2));
    if (distanceKm > maxPlausibleKm) {
      console.warn(`⚠️ [ANTI_GPS_JUMP] Distância anômala (${distanceKm} km em ${Math.round(elapsedMinutes)} min) limitada a ${maxPlausibleKm} km na corrida ${rideId}.`);
      distanceKm = maxPlausibleKm;
    }
  }

  const tariff = await prisma.tariffConfig.findUnique({
    where: { vehicleType_serviceType: { vehicleType: ride.requestedVehicleType, serviceType: ride.serviceType } }
  }).catch(() => null);

  const commissionRate = tariff ? Number(tariff.commissionRate) / 100 : 0.15;
  const platformFee = Math.round(calculatedFare * commissionRate);
  const driverEarnings = calculatedFare - platformFee;

  const isWalletRide = ride.paymentMethod === PaymentMethod.WALLET;
  const isDigitalRide =
    ride.paymentMethod === PaymentMethod.ORANGE_MONEY ||
    ride.paymentMethod === PaymentMethod.MTN_MOMO ||
    isWalletRide;
  let driverPayoutPhone = '';
  let driverPayoutProvider: PaymentMethod = ride.paymentMethod === PaymentMethod.MTN_MOMO ? PaymentMethod.MTN_MOMO : PaymentMethod.ORANGE_MONEY;

  if (isDigitalRide && ride.driver) {
    const cleanAcc = String(ride.driver.paymentAccountNumber || '').replace(/\D/g, '');
    const cleanPhone = String(ride.driver.phone || '').replace(/\D/g, '');
    const isAccOrange = cleanAcc.startsWith("95") || cleanAcc.startsWith("24595");
    const isPhoneOrange = cleanPhone.startsWith("95") || cleanPhone.startsWith("24595");

    if (ride.paymentMethod === PaymentMethod.MTN_MOMO && ride.driver.mtnNumber) {
      driverPayoutPhone = ride.driver.mtnNumber;
      driverPayoutProvider = PaymentMethod.MTN_MOMO;
    } else if (ride.driver.orangeNumber) {
      driverPayoutPhone = ride.driver.orangeNumber;
      driverPayoutProvider = PaymentMethod.ORANGE_MONEY;
    } else if (isAccOrange) {
      driverPayoutPhone = ride.driver.paymentAccountNumber!;
      driverPayoutProvider = PaymentMethod.ORANGE_MONEY;
    } else if (isPhoneOrange) {
      driverPayoutPhone = ride.driver.phone!;
      driverPayoutProvider = PaymentMethod.ORANGE_MONEY;
    } else if (ride.driver.mtnNumber) {
      driverPayoutPhone = ride.driver.mtnNumber;
      driverPayoutProvider = PaymentMethod.MTN_MOMO;
    } else {
      const fb = ride.driver.paymentAccountNumber || ride.driver.phone || '';
      driverPayoutPhone = fb;
      driverPayoutProvider = isWalletRide ? PaymentMethod.ORANGE_MONEY : (detectProviderFromPhone(fb) || driverPayoutProvider);
    }
  }

  let commissionTransactionId = '';
  let payoutTransactionId = '';
  let queuedRideToPromote: any = null;
  let finalDriverBalance = Number(ride.driver.walletBalance || 0);
  let wasForcedOfflineDueToBalance = false;

  await prisma.$transaction(async (tx) => {
    const updatedRide = await tx.ride.updateMany({
      where: {
        id: rideId,
        version: ride.version,
        status: { in: [RideStatus.ACCEPTED, RideStatus.ARRIVED, RideStatus.IN_PROGRESS] }
      },
      data: {
        status: RideStatus.COMPLETED,
        finishedAt: new Date(),
        destinationLat: finalLat,
        destinationLng: finalLng,
        distanceKm,
        platformFee,
        driverEarnings,
        version: { increment: 1 }
      }
    });

    if (updatedRide.count === 0) {
      throw new Error('CONCURRENCY_ERROR: Ocorreu um conflito ao tentar finalizar a corrida. Tente novamente.');
    }

    await (tx as any).rideEventLog.create({
      data: {
        rideId,
        status: RideStatus.COMPLETED,
        triggeredBy: UserType.DRIVER,
        userId: ride.driverId!,
        lat: finalLat,
        lng: finalLng
      }
    });

    await tx.passenger.update({ where: { id: ride.passengerId }, data: { currentRideId: null } });

    let hasRemainingSharedRides = false;
    let nextCurrentRideId: string | null = null;
    let isDriverAvailable = true;

    if ((ride as any).sharedGroupId) {
      const syncRes = await syncSharedGroupAfterRideExit(tx, (ride as any).sharedGroupId, ride.id);
      if (!syncRes.groupCompleted && syncRes.driverRemainingActiveRideId) {
        hasRemainingSharedRides = true;
        nextCurrentRideId = syncRes.driverRemainingActiveRideId;
        isDriverAvailable = false;
      }
    }

    if (!hasRemainingSharedRides) {
      queuedRideToPromote = await tx.ride.findFirst({
        where: {
          driverId: ride.driverId!,
          status: { in: [RideStatus.ACCEPTED, ('QUEUED' as any)] },
          id: { not: ride.id }
        }
      });

      nextCurrentRideId = queuedRideToPromote ? queuedRideToPromote.id : null;
      isDriverAvailable = !queuedRideToPromote;

      if (queuedRideToPromote && queuedRideToPromote.status === ('QUEUED' as any)) {
        await tx.ride.update({
          where: { id: queuedRideToPromote.id },
          data: { status: RideStatus.ACCEPTED }
        });
      }
    }

    const corpRideRecord = await (tx as any).corporateRide.findUnique({
      where: { rideId: ride.id }
    }).catch(() => null);
    const isCorporateRide = Boolean(corpRideRecord) || String(ride.referencePoint || '').startsWith('[B2B:');

    const currentDriverBalance = Number(ride.driver?.walletBalance || 0);
    finalDriverBalance = isCorporateRide
      ? (currentDriverBalance + driverEarnings)
      : isDigitalRide
        ? currentDriverBalance
        : (currentDriverBalance - platformFee);

    if (isLaunchPromoActive() && finalDriverBalance < MIN_DRIVER_BALANCE_FOR_ONLINE) {
      const balanceBeforePromo = finalDriverBalance;
      const promoReplenish = Math.ceil((MIN_DRIVER_BALANCE_FOR_ONLINE - balanceBeforePromo) * 100) / 100;
      finalDriverBalance = Number((balanceBeforePromo + promoReplenish).toFixed(2));

      await tx.transaction.create({
        data: {
          rideId: ride.id,
          driverId: ride.driverId,
          type: TransactionType.PROMO_CREDIT,
          status: TransactionStatus.COMPLETED,
          paymentMethod: ride.paymentMethod,
          amount: promoReplenish,
          balanceBefore: balanceBeforePromo,
          balanceAfter: finalDriverBalance,
          reference: `PROMO-AUTO-${ride.id.slice(0, 8)}-${Date.now()}`,
          description: 'Recarga automática promocional de lançamento (Válida até 05/01/2027)'
        }
      });
    }

    const minBalanceToRemainOnline = isLaunchPromoActive() ? MIN_DRIVER_BALANCE_FOR_ONLINE : 1;
    const shouldStayOnline = finalDriverBalance >= minBalanceToRemainOnline;
    wasForcedOfflineDueToBalance = !shouldStayOnline && !hasRemainingSharedRides;

    await tx.driver.update({
      where: { id: ride.driverId! },
      data: {
        walletBalance: finalDriverBalance,
        currentRideId: nextCurrentRideId,
        isAvailable: isDriverAvailable && shouldStayOnline,
        isOnline: shouldStayOnline || hasRemainingSharedRides
      }
    });

    if ((ride as any).sharedGroupId) {
      const grpIdToEmit = String((ride as any).sharedGroupId);
      setTimeout(() => { emitSharedGroupUpdate(grpIdToEmit).catch(() => null); }, 350);
    }

    await tx.transaction.updateMany({
      where: { rideId: ride.id, type: TransactionType.RIDE_PAYMENT },
      data: { status: TransactionStatus.COMPLETED }
    });

    const commTx = await tx.transaction.create({
      data: {
        rideId: ride.id,
        driverId: ride.driverId,
        type: TransactionType.COMMISSION_FEE,
        status: TransactionStatus.COMPLETED,
        paymentMethod: ride.paymentMethod,
        amount: platformFee,
        balanceBefore: currentDriverBalance,
        balanceAfter: finalDriverBalance,
        reference: `COMM-${ride.paymentMethod}-${ride.id.slice(0, 8)}-${Date.now()}`,
        description: `Taxa da plataforma (${Math.round(commissionRate * 100)}%) sobre corrida (${formatPaymentMethodLabel(ride.paymentMethod)}) de ${calculatedFare} XOF`
      }
    });
    commissionTransactionId = commTx.id;

    if (isCorporateRide) {
      if (corpRideRecord) {
        await (tx as any).corporateRide.update({
          where: { id: corpRideRecord.id },
          data: { status: 'COMPLETED', fareXof: calculatedFare }
        }).catch(() => null);
      }
      if (driverEarnings > 0) {
        await tx.transaction.create({
          data: {
            rideId: ride.id,
            driverId: ride.driverId,
            type: TransactionType.DRIVER_PAYOUT,
            status: TransactionStatus.COMPLETED,
            paymentMethod: ride.paymentMethod,
            amount: driverEarnings,
            balanceBefore: currentDriverBalance,
            balanceAfter: finalDriverBalance,
            reference: `B2B-PAYOUT-${ride.id.slice(0, 8)}-${Date.now()}`,
            description: `Repasse B2B Corporativo/Hotelaria (${driverEarnings} XOF creditados na carteira)`
          }
        });
      }
    }

    if (isDigitalRide && !isCorporateRide && driverEarnings > 0) {
      const hasValidPhone = Boolean(driverPayoutPhone && driverPayoutPhone.replace(/\D/g, '').length >= 9);
      const payoutLabel = isWalletRide
        ? `Repasse Carteira -> ${formatPaymentMethodLabel(driverPayoutProvider)} (${driverPayoutPhone})`
        : `Split automático (${formatPaymentMethodLabel(driverPayoutProvider)}) para ${driverPayoutPhone}`;
      const payoutTx = await tx.transaction.create({
        data: {
          rideId: ride.id,
          driverId: ride.driverId,
          type: TransactionType.DRIVER_PAYOUT,
          status: hasValidPhone ? TransactionStatus.PENDING : TransactionStatus.FAILED_MANUAL_REVIEW,
          paymentMethod: driverPayoutProvider,
          amount: driverEarnings,
          reference: `PAYOUT-${ride.id.slice(0, 8)}-${Date.now()}`,
          description: hasValidPhone ? payoutLabel : 'Motorista sem conta Orange Money cadastrada',
          failureReason: hasValidPhone ? null : 'MISSING_DRIVER_MOBILE_MONEY_PHONE',
        }
      });
      if (hasValidPhone) payoutTransactionId = payoutTx.id;
    }

    if (isWalletRide) {
      await tx.companyWallet.upsert({
        where: { id: 'bai245-main-wallet' },
        update: {
          balance: { decrement: driverEarnings },
          version: { increment: 1 }
        },
        create: {
          id: 'bai245-main-wallet',
          balance: 0,
          totalCollected: 0
        }
      });
    } else {
      await tx.companyWallet.upsert({
        where: { id: 'bai245-main-wallet' },
        update: {
          balance: { increment: platformFee },
          totalCollected: { increment: calculatedFare },
          version: { increment: 1 }
        },
        create: {
          id: 'bai245-main-wallet',
          balance: platformFee,
          totalCollected: calculatedFare
        }
      });
    }
  });

  if (isDigitalRide && payoutTransactionId && driverPayoutPhone) {
    enqueuePayoutJob({
      transactionId: payoutTransactionId,
      rideId: ride.id,
      driverId: ride.driverId!,
      amountXOF: driverEarnings,
      phone: driverPayoutPhone,
      provider: driverPayoutProvider,
    }).catch((err) => console.error('❌ [SPLIT_PAYOUT_ERR]:', err));
  } else if (isDigitalRide && !payoutTransactionId) {
    safeSocketEmit('admin_dashboard', 'admin:payout_alert', { rideId: ride.id, driverId: ride.driverId, amount: driverEarnings, provider: driverPayoutProvider, reason: 'Motorista sem número Mobile Money cadastrado.' });
  }
  console.log(`🏁 [RIDE_LOG_COMPLETED] Corrida ID: ${rideId} (${ride.paymentMethod}) finalizada! Total: ${calculatedFare} XOF | Líquido: ${driverEarnings} XOF`);

  const completedPayload = {
    rideId: ride.id,
    status: 'COMPLETED',
    priceXof: calculatedFare,
    fareXOF: calculatedFare,
    totalAmount: calculatedFare,
    driverEarnings,
    platformFee,
    distanceKm,
    transactionId: commissionTransactionId || `TRX-${ride.id.slice(0, 6).toUpperCase()}`,
    driverWalletBalance: finalDriverBalance,
    forcedOffline: wasForcedOfflineDueToBalance
  };

  const passengerRooms = [
    ride.id,
    ride.passengerId,
    `passenger_${ride.passengerId}`,
    `passenger:${ride.passengerId}`,
    `user_${ride.passengerId}`
  ];

  passengerRooms.forEach(room => {
    safeSocketEmit(room, 'ride:completed', completedPayload);
    safeSocketEmit(room, 'ride:finished', completedPayload);
  });

  const driverRooms = [ride.driverId!, `driver_${ride.driverId}`, `driver:${ride.driverId}`];
  driverRooms.forEach(room => {
    safeSocketEmit(room, 'driver:ride_finished_confirm', completedPayload);
    safeSocketEmit(room, 'wallet:updated', { balance: finalDriverBalance });
    if (wasForcedOfflineDueToBalance) {
      safeSocketEmit(room, 'driver:forced_offline', {
        reason: 'INSUFFICIENT_BALANCE',
        currentBalance: finalDriverBalance,
        minRequired: MIN_DRIVER_BALANCE_FOR_ONLINE,
        message: `Seu saldo atual (${finalDriverBalance.toLocaleString('pt-GW')} XOF) ficou abaixo do mínimo obrigatório de 1.000 XOF. Recarregue sua carteira para voltar a ficar online.`
      });
    }
  });

  if (ride.driverId) {
    const driverAfterFinish = await prisma.driver.findUnique({
      where: { id: ride.driverId },
      select: { currentRideId: true, lastLat: true, lastLng: true }
    }).catch(() => null);

    if (driverAfterFinish?.currentRideId) {
      await safeRedis.set(`driver_active_ride:${ride.driverId}`, driverAfterFinish.currentRideId).catch(() => {});
    } else {
      await safeRedis.del(`driver_active_ride:${ride.driverId}`).catch(() => {});
      const ioInstance = getIo();
      if (ioInstance) {
        if (wasForcedOfflineDueToBalance) {
          driverRooms.forEach(room => ioInstance.in(room).socketsLeave('available_drivers'));
          await safeRedis.zRem('drivers:locations', ride.driverId).catch(() => {});
        } else {
          driverRooms.forEach(room => ioInstance.in(room).socketsJoin('available_drivers'));
          const dLat = Number(driverAfterFinish?.lastLat);
          const dLng = Number(driverAfterFinish?.lastLng);
          if (isValidCoordinate(dLat, dLng)) {
            await safeRedis.geoAdd('drivers:locations', {
              longitude: dLng,
              latitude: dLat,
              member: ride.driverId
            }).catch(() => {});
          }
        }
      }
    }
  }

  if (ride.passenger?.deviceToken) {
    const finishBody = isDigitalRide
      ? `Você chegou ao seu destino. Pagamento de ${calculatedFare} XOF via ${formatPaymentMethodLabel(ride.paymentMethod)} confirmado! Avalie seu motorista!`
      : `Você chegou ao seu destino. Pague ${calculatedFare} XOF em dinheiro ao motorista. Avalie seu motorista!`;
    sendPushNotification(
      ride.passenger.deviceToken,
      '🏁 Viagem Concluída!',
      finishBody,
      { type: 'RIDE_COMPLETED', rideId: ride.id, priceXof: calculatedFare, fareXOF: calculatedFare, paymentMethod: ride.paymentMethod, status: 'COMPLETED' },
      PUSH_CHANNELS.RIDE_UPDATE
    ).catch(err => console.error('❌ Erro no Push de finalização:', err));
  }

  return {
    success: true,
    fareXOF: calculatedFare,
    driverEarnings,
    platformFee,
    distanceKm,
    transactionId: commissionTransactionId || `TRX-${ride.id.slice(0, 6).toUpperCase()}`,
    paymentMethod: ride.paymentMethod,
    hasQueuedRide: !!queuedRideToPromote,
    nextRideId: queuedRideToPromote?.id || null,
    forcedOffline: wasForcedOfflineDueToBalance
  };
}

// -----------------------------------------------------------------------------
// 6. CANCELAMENTO DE CORRIDA
// -----------------------------------------------------------------------------
export async function cancelRideLogic(
  rideId: string,
  userId: string,
  userType: 'PASSENGER' | 'DRIVER',
  reason?: string,
  isReportedProblem: boolean = false
) {
  console.log(`❌ [CANCEL_DEBUG] Solicitado cancelamento da corrida ${rideId} por ${userType} (ID: ${userId})`);
  const ride = await prisma.ride.findUnique({ where: { id: rideId }, include: { passenger: true, driver: true } });
  if (!ride) throw new Error('NOT_FOUND: Corrida não encontrada.');

  // 🛡️ IDEMPOTÊNCIA ENTERPRISE: Se já foi cancelada por requisição concorrente (Socket vs HTTP), retorna sucesso sem duplicar Push/Socket
  if (ride.status === RideStatus.CANCELLED) {
    console.log(`ℹ️ [CANCEL_IDEMPOTENT] Corrida ${rideId} já estava cancelada. Ignorando duplicata.`);
    return { appliedPenalty: false, penaltyAmount: 0, refundTxId: null, refundAmount: 0, refundProvider: PaymentMethod.ORANGE_MONEY, alreadyCancelled: true };
  }

  if (ride.status === RideStatus.COMPLETED) {
    throw new Error('STATE_CONFLICT: Esta viagem já foi concluída e não pode ser cancelada.');
  }

  if (ride.status === RideStatus.IN_PROGRESS) {
    console.warn(`⚠️ [CANCEL_INFO] Corrida em andamento (ID: ${rideId}) cancelada por ${userType}.`);
  }

  const originalPayment = await prisma.transaction.findFirst({
    where: {
      rideId,
      type: TransactionType.RIDE_PAYMENT,
      status: { in: [TransactionStatus.HELD_IN_ESCROW, TransactionStatus.COMPLETED, TransactionStatus.PENDING] }
    }
  });

  const cleanReason = reason || 'Sem justificativa informada';

  // 🛡️ POLÍTICA ENTERPRISE DE CANCELAMENTO (500 XOF APÓS 2 MINUTOS DO ACEITE OU NO-SHOW)
  const CANCELLATION_FEE_XOF = CANCELLATION_PENALTY_XOF; // 500 XOF
  const FREE_CANCEL_GRACE_MS = 2 * 60 * 1000; // 2 minutos gratuitos após o motorista aceitar
  const nowMs = Date.now();
  const acceptedAtMs = ride.acceptedAt ? new Date(ride.acceptedAt).getTime() : null;
  const arrivedAtMs = ride.arrivedAt ? new Date(ride.arrivedAt).getTime() : null;

  const passedTwoMinutesSinceAccept =
    acceptedAtMs !== null && (nowMs - acceptedAtMs) >= FREE_CANCEL_GRACE_MS;
  const waitedLongEnoughAtPickup =
    ride.status === RideStatus.ARRIVED &&
    arrivedAtMs !== null &&
    (nowMs - arrivedAtMs) >= FREE_CANCEL_GRACE_MS;

  const normalizedReason = cleanReason.toLowerCase();
  const isDriverNoShowClaim =
    userType === 'DRIVER' &&
    (normalizedReason.includes('no-show') ||
      normalizedReason.includes('no show') ||
      normalizedReason.includes('não apareceu') ||
      normalizedReason.includes('nao apareceu') ||
      normalizedReason.includes('passageiro não compareceu') ||
      normalizedReason.includes('passageiro nao compareceu'));

  const passengerCancelledAfterGrace =
    userType === 'PASSENGER' &&
    Boolean(ride.driverId) &&
    (passedTwoMinutesSinceAccept ||
      waitedLongEnoughAtPickup ||
      ride.status === RideStatus.IN_PROGRESS);

  const driverCancelledNoShow =
    Boolean(ride.driverId) && waitedLongEnoughAtPickup && isDriverNoShowClaim;

  const shouldApplyNoShowPenalty = Boolean(
    passengerCancelledAfterGrace || driverCancelledNoShow
  );

  let dbResult: any;
  try {
    dbResult = await prisma.$transaction(async (tx) => {
    const updatedRide = await tx.ride.updateMany({
      where: { id: rideId, version: ride.version, status: { notIn: [RideStatus.COMPLETED, RideStatus.CANCELLED] } },
      data: { status: RideStatus.CANCELLED, cancellationReason: cleanReason, cancelledBy: userType as UserType, version: { increment: 1 } }
    });

    if (updatedRide.count === 0) {
      const latestRide = await tx.ride.findUnique({ where: { id: rideId }, select: { status: true } });
      if (latestRide?.status === RideStatus.CANCELLED) {
        throw new Error('ALREADY_CANCELLED_CONCURRENT');
      }
      throw new Error('STATE_CONFLICT: A corrida já foi alterada por outra operação.');
    }

    await tx.passenger.update({ where: { id: ride.passengerId }, data: { currentRideId: null } });

    let refundTxId: string | null = null;
    let refundAmount = 0;
    let refundProvider: PaymentMethod = PaymentMethod.ORANGE_MONEY;
    let appliedPenalty = false;
    let penaltyAmount = 0;
    let driverCompensationTxId: string | null = null;

    const corpCancelRecord = await (tx as any).corporateRide.findUnique({
      where: { rideId: ride.id }
    }).catch(() => null);

    if (corpCancelRecord && corpCancelRecord.status !== 'CANCELLED') {
      const reservedXof = Math.max(0, Math.round(Number(corpCancelRecord.fareXof || ride.priceXof || 0)));
      await (tx as any).corporateRide.update({
        where: { id: corpCancelRecord.id },
        data: { status: 'CANCELLED' }
      }).catch(() => null);

      if (reservedXof > 0) {
        await (tx as any).corporateAccount.update({
          where: { id: corpCancelRecord.corporateId },
          data: { currentBalanceXof: { decrement: reservedXof } }
        }).catch(() => null);
      }
    }

    if (originalPayment) {
      const isPaidDigital = (originalPayment.paymentMethod === PaymentMethod.ORANGE_MONEY || originalPayment.paymentMethod === PaymentMethod.MTN_MOMO) &&
        (originalPayment.status === TransactionStatus.HELD_IN_ESCROW || originalPayment.status === TransactionStatus.COMPLETED);

      if (isPaidDigital) {
        await tx.transaction.update({ where: { id: originalPayment.id }, data: { status: TransactionStatus.REVERSED } });
        const totalPaid = Math.round(Number(originalPayment.amount));
        refundProvider = originalPayment.paymentMethod || PaymentMethod.ORANGE_MONEY;

        if (shouldApplyNoShowPenalty && totalPaid > 0 && ride.driverId) {
          appliedPenalty = true;
          penaltyAmount = Math.min(CANCELLATION_FEE_XOF, totalPaid);
          refundAmount = Math.max(0, totalPaid - penaltyAmount);

          const driverRecord = await tx.driver.findUnique({
            where: { id: ride.driverId },
            select: { walletBalance: true }
          });
          const balanceBefore = Number(driverRecord?.walletBalance || 0);
          const balanceAfter = Number((balanceBefore + penaltyAmount).toFixed(2));

          await tx.driver.update({
            where: { id: ride.driverId },
            data: { walletBalance: balanceAfter }
          });

          const compTx = await tx.transaction.create({
            data: {
              rideId: ride.id,
              driverId: ride.driverId,
              passengerId: ride.passengerId,
              type: TransactionType.DRIVER_PAYOUT,
              status: TransactionStatus.COMPLETED,
              paymentMethod: refundProvider,
              amount: penaltyAmount,
              balanceBefore,
              balanceAfter,
              reference: `CANCEL-COMP-${ride.id.slice(0, 8)}-${Date.now()}`,
              idempotencyKey: `cancel-comp-${ride.id}`,
              description: `Compensação por cancelamento após 2 min (${penaltyAmount} XOF)`
            }
          });
          driverCompensationTxId = compTx.id;
        } else {
          refundAmount = totalPaid;
        }

        if (refundAmount > 0) {
          const rTx = await tx.transaction.create({
            data: {
              rideId: ride.id,
              passengerId: ride.passengerId,
              type: TransactionType.REFUND,
              status: TransactionStatus.PENDING,
              paymentMethod: refundProvider,
              amount: refundAmount,
              reference: `REFUND-${ride.id.slice(0, 8)}-${Date.now()}`,
              idempotencyKey: `refund-cancel-${ride.id}`,
              description: appliedPenalty
                ? `Estorno parcial pós-taxa de cancelamento (${refundAmount} XOF de ${totalPaid} XOF)`
                : `Estorno automático (${formatPaymentMethodLabel(refundProvider)})`
            }
          });
          refundTxId = rTx.id;
        }
      } else {
        await tx.transaction.update({ where: { id: originalPayment.id }, data: { status: TransactionStatus.CANCELLED } });
        if (shouldApplyNoShowPenalty && ride.driverId) {
          appliedPenalty = true;
          penaltyAmount = CANCELLATION_FEE_XOF;

          const passengerRecord = await tx.passenger.findUnique({
            where: { id: ride.passengerId },
            select: { walletBalance: true }
          });
          const pBefore = Number(passengerRecord?.walletBalance || 0);
          const pAfter = Number((pBefore - penaltyAmount).toFixed(2));
          await tx.passenger.update({
            where: { id: ride.passengerId },
            data: { walletBalance: pAfter }
          });
          await tx.transaction.create({
            data: {
              rideId: ride.id,
              passengerId: ride.passengerId,
              type: TransactionType.COMMISSION_FEE,
              status: TransactionStatus.COMPLETED,
              paymentMethod: PaymentMethod.WALLET,
              amount: penaltyAmount,
              balanceBefore: pBefore,
              balanceAfter: pAfter,
              reference: `CANCEL-FEE-${ride.id.slice(0, 8)}-${Date.now()}`,
              idempotencyKey: `cancel-fee-${ride.id}`,
              description: `Taxa de cancelamento após 2 minutos (${penaltyAmount} XOF)`
            }
          });

          const driverRecord = await tx.driver.findUnique({
            where: { id: ride.driverId },
            select: { walletBalance: true }
          });
          const dBefore = Number(driverRecord?.walletBalance || 0);
          const dAfter = Number((dBefore + penaltyAmount).toFixed(2));
          await tx.driver.update({
            where: { id: ride.driverId },
            data: { walletBalance: dAfter }
          });
          const compTx = await tx.transaction.create({
            data: {
              rideId: ride.id,
              driverId: ride.driverId,
              passengerId: ride.passengerId,
              type: TransactionType.DRIVER_PAYOUT,
              status: TransactionStatus.COMPLETED,
              paymentMethod: PaymentMethod.WALLET,
              amount: penaltyAmount,
              balanceBefore: dBefore,
              balanceAfter: dAfter,
              reference: `CANCEL-COMP-${ride.id.slice(0, 8)}-${Date.now()}`,
              idempotencyKey: `cancel-comp-${ride.id}`,
              description: `Compensação por cancelamento após 2 min (${penaltyAmount} XOF)`
            }
          });
          driverCompensationTxId = compTx.id;
        }
      }
    } else if (shouldApplyNoShowPenalty && ride.driverId) {
      appliedPenalty = true;
      penaltyAmount = CANCELLATION_FEE_XOF;

      const passengerRecord = await tx.passenger.findUnique({
        where: { id: ride.passengerId },
        select: { walletBalance: true }
      });
      const pBefore = Number(passengerRecord?.walletBalance || 0);
      const pAfter = Number((pBefore - penaltyAmount).toFixed(2));
      await tx.passenger.update({
        where: { id: ride.passengerId },
        data: { walletBalance: pAfter }
      });
      await tx.transaction.create({
        data: {
          rideId: ride.id,
          passengerId: ride.passengerId,
          type: TransactionType.COMMISSION_FEE,
          status: TransactionStatus.COMPLETED,
          paymentMethod: PaymentMethod.WALLET,
          amount: penaltyAmount,
          balanceBefore: pBefore,
          balanceAfter: pAfter,
          reference: `CANCEL-FEE-${ride.id.slice(0, 8)}-${Date.now()}`,
          idempotencyKey: `cancel-fee-${ride.id}`,
          description: `Taxa de cancelamento após 2 minutos (${penaltyAmount} XOF)`
        }
      });

      const driverRecord = await tx.driver.findUnique({
        where: { id: ride.driverId },
        select: { walletBalance: true }
      });
      const dBefore = Number(driverRecord?.walletBalance || 0);
      const dAfter = Number((dBefore + penaltyAmount).toFixed(2));
      await tx.driver.update({
        where: { id: ride.driverId },
        data: { walletBalance: dAfter }
      });
      const compTx = await tx.transaction.create({
        data: {
          rideId: ride.id,
          driverId: ride.driverId,
          passengerId: ride.passengerId,
          type: TransactionType.DRIVER_PAYOUT,
          status: TransactionStatus.COMPLETED,
          paymentMethod: PaymentMethod.WALLET,
          amount: penaltyAmount,
          balanceBefore: dBefore,
          balanceAfter: dAfter,
          reference: `CANCEL-COMP-${ride.id.slice(0, 8)}-${Date.now()}`,
          idempotencyKey: `cancel-comp-${ride.id}`,
          description: `Compensação por cancelamento após 2 min (${penaltyAmount} XOF)`
        }
      });
      driverCompensationTxId = compTx.id;
    }

    if (ride.driverId) {
      let nextRideIdCancel: string | null = null;
      let driverAvailAfterCancel = true;

      if ((ride as any).sharedGroupId) {
        const syncCancel = await syncSharedGroupAfterRideExit(tx, (ride as any).sharedGroupId, ride.id);
        if (!syncCancel.groupCompleted && syncCancel.driverRemainingActiveRideId) {
          nextRideIdCancel = syncCancel.driverRemainingActiveRideId;
          driverAvailAfterCancel = false;
        }
      }

      if (driverAvailAfterCancel) {
        const remainingQueuedRide = await tx.ride.findFirst({
          where: {
            driverId: ride.driverId,
            status: { in: [RideStatus.ACCEPTED, 'QUEUED' as any] },
            id: { not: ride.id }
          }
        });
        nextRideIdCancel = remainingQueuedRide ? remainingQueuedRide.id : null;
        driverAvailAfterCancel = !remainingQueuedRide;
      }

      await tx.driver.update({
        where: { id: ride.driverId },
        data: {
          currentRideId: nextRideIdCancel,
          isAvailable: driverAvailAfterCancel
        }
      });
    }

    await (tx as any).rideEventLog.create({
      data: {
        rideId,
        status: RideStatus.CANCELLED,
        triggeredBy: userType as UserType,
        userId,
        metadata: {
          reason: cleanReason,
          appliedPenalty,
          penaltyAmount,
          refundAmount,
          driverCompensationTxId
        }
      }
    });

    return { appliedPenalty, penaltyAmount, refundTxId, refundAmount, refundProvider, driverCompensationTxId };
    });
  } catch (txErr: any) {
    if (String(txErr?.message || '').includes('ALREADY_CANCELLED_CONCURRENT')) {
      return { appliedPenalty: false, penaltyAmount: 0, refundTxId: null, refundAmount: 0, refundProvider: PaymentMethod.ORANGE_MONEY, alreadyCancelled: true };
    }
    throw txErr;
  }

  if ((ride as any).sharedGroupId) {
    emitSharedGroupUpdate(String((ride as any).sharedGroupId)).catch(() => null);
  }

  if (dbResult.refundTxId && dbResult.refundAmount > 0) {
    const pPhone = ride.passenger?.paymentAccountNumber || ride.passenger?.phone || '';
    if (pPhone) {
      enqueueRefundJob({ transactionId: dbResult.refundTxId, rideId: ride.id, passengerId: ride.passengerId, phone: pPhone, amountXOF: dbResult.refundAmount, provider: dbResult.refundProvider })
        .catch((err) => console.error('❌ [REFUND_ENQUEUE_ERR]:', err));
    }
  }

  console.log(`⚠️ [RIDE_LOG_CANCEL] Corrida ID: ${rideId} cancelada por ${userType}. Motivo: ${cleanReason}`);

  await safeRedis.del(`active_ride:${ride.id}`).catch(() => {});
  if (ride.driverId) {
    await safeRedis.del(`driver_active_ride:${ride.driverId}`).catch(() => {});
    const driverAfterCancel = await prisma.driver.findUnique({
      where: { id: ride.driverId },
      select: { isOnline: true, isAvailable: true, currentRideId: true }
    }).catch(() => null);
    const ioCancel = getIo();
    if (ioCancel && driverAfterCancel?.isOnline && driverAfterCancel?.isAvailable && !driverAfterCancel?.currentRideId) {
      [ride.driverId, `driver_${ride.driverId}`, `driver:${ride.driverId}`].forEach(room => {
        ioCancel.in(room).socketsJoin('available_drivers');
      });
    }
  }

  const cancelPayload = {
    rideId: ride.id,
    status: 'CANCELLED',
    cancelledBy: userType,
    reason: cleanReason,
    appliedPenalty: Boolean(dbResult?.appliedPenalty),
    penaltyAmount: Number(dbResult?.penaltyAmount || 0)
  };

  safeSocketEmit(ride.id, 'ride:cancelled', cancelPayload);
  safeSocketEmit(`passenger_${ride.passengerId}`, 'ride:cancelled', cancelPayload);
  safeSocketEmit(`passenger:${ride.passengerId}`, 'ride:cancelled', cancelPayload);

  if (ride.driverId) {
    safeSocketEmit(`driver_${ride.driverId}`, 'ride:cancelled', cancelPayload);
    safeSocketEmit(`driver:${ride.driverId}`, 'ride:cancelled', cancelPayload);
  }

  if (ride.status === RideStatus.SEARCHING || ride.status === RideStatus.PENDING) {
    safeSocketEmit('available_drivers', 'ride:cancelled_by_passenger', { rideId: ride.id });
  }

  if (userType === 'PASSENGER' && dbResult.appliedPenalty && ride.passenger?.deviceToken) {
    const feeMsg = dbResult.refundAmount > 0
      ? `Cancelamento realizado após 2 minutos: taxa de ${dbResult.penaltyAmount} XOF aplicada e estorno de ${dbResult.refundAmount} XOF em processamento.`
      : `Cancelamento realizado após 2 minutos: taxa de ${dbResult.penaltyAmount} XOF debitada na sua carteira.`;
    sendPushNotification(
      ride.passenger.deviceToken,
      '⚠️ Taxa de Cancelamento Aplicada',
      feeMsg,
      { type: 'RIDE_CANCELLED', rideId: ride.id, appliedPenalty: true, penaltyAmount: dbResult.penaltyAmount },
      PUSH_CHANNELS.RIDE_UPDATE
    ).catch(err => console.error('❌ Erro no push de taxa ao passageiro:', err));
  }

  if (userType === 'DRIVER' && ride.passenger?.deviceToken) {
    const passengerCancelBody = dbResult.appliedPenalty
      ? `Corrida encerrada por tempo de espera no embarque (taxa de ${dbResult.penaltyAmount} XOF aplicada).${dbResult.refundAmount > 0 ? ` Estorno de ${dbResult.refundAmount} XOF em processamento.` : ''}`
      : `O motorista precisou cancelar a corrida. Motivo: ${cleanReason}`;

    sendPushNotification(
      ride.passenger.deviceToken,
      dbResult.appliedPenalty ? '⚠️ Corrida Cancelada (No-Show)' : '⚠️ Corrida Cancelada pelo Motorista',
      passengerCancelBody,
      { type: 'RIDE_CANCELLED', rideId: ride.id, appliedPenalty: dbResult.appliedPenalty, penaltyAmount: dbResult.penaltyAmount },
      PUSH_CHANNELS.RIDE_UPDATE
    ).catch(err => console.error('❌ Erro no push de cancelamento:', err));
  }

  if (userType === 'PASSENGER' && ride.driver?.deviceToken) {
    sendPushNotification(
      ride.driver.deviceToken,
      '⚠️ Corrida Cancelada pelo Passageiro',
      `O passageiro cancelou a corrida. Motivo: ${cleanReason}`,
      { type: 'RIDE_CANCELLED', rideId: ride.id },
      PUSH_CHANNELS.RIDE_UPDATE
    ).catch(err => console.error('❌ Erro no push de cancelamento:', err));
  }

  return dbResult;
}

// -----------------------------------------------------------------------------
// 7. NOTIFICAÇÕES DE CHAT E AVALIAÇÕES (VERSÃO PRODUÇÃO)
// -----------------------------------------------------------------------------
export async function notifyNewChatMessage(data: {
  rideId: string;
  senderId: string;
  senderType: 'PASSENGER' | 'DRIVER';
  senderName: string;
  message: string;
  audioUrl?: string | null;
  audioDuration?: number;
}) {
  try {
    const { rideId, senderId, senderType, senderName, message, audioUrl, audioDuration } = data;

    console.log(`💬 [CHAT_DEBUG] Nova mensagem na corrida ${rideId} de ${senderName} (${senderType})`);

    const ride = await prisma.ride.findUnique({
      where: { id: rideId },
      include: {
        passenger: { select: { id: true, fullName: true, deviceToken: true, pushToken: true, profilePicture: true } },
        driver: { select: { id: true, fullName: true, deviceToken: true, pushToken: true, profilePicture: true } }
      }
    });

    if (!ride) {
      console.warn(`⚠️ [CHAT_WARN] Corrida ${rideId} não encontrada ao enviar mensagem.`);
      return;
    }

    const isPassenger = senderType === 'PASSENGER';
    const targetUserId = isPassenger ? ride.driverId : ride.passengerId;

    const targetToken = isPassenger
      ? (ride.driver?.deviceToken || (ride.driver as any)?.pushToken)
      : (ride.passenger?.deviceToken || (ride.passenger as any)?.pushToken);

    const isAudioMsg = Boolean(audioUrl || message?.startsWith('data:audio') || message?.length > 300);
    const pushBodyText = isAudioMsg ? '🎙️ Mensagem de áudio' : message;

    const chatPayload = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      rideId,
      senderId,
      sender: isPassenger ? 'passenger' : 'driver',
      senderType,
      senderName,
      message: isAudioMsg ? '' : message,
      text: isAudioMsg ? '' : message,
      audioUrl: audioUrl || (message?.startsWith('data:audio') ? message : null),
      audioDuration: audioDuration || 0,
      createdAt: new Date().toISOString()
    };

    const targetRooms = [
      rideId,
      `ride_${rideId}`,
      targetUserId,
      `passenger_${ride.passengerId}`,
      `passenger:${ride.passengerId}`,
      `driver_${ride.driverId}`,
      `driver:${ride.driverId}`
    ].filter(Boolean) as string[];

    targetRooms.forEach(room => {
      safeSocketEmit(room, 'chat:receive_message', chatPayload);
      safeSocketEmit(room, 'chat:new_message', chatPayload);
    });

    if (targetToken) {
      sendPushNotification(
        targetToken,
        `💬 ${senderName}`,
        pushBodyText,
        {
          type: 'CHAT_MESSAGE',
          rideId,
          sender: isPassenger ? 'passenger' : 'driver',
          channelId: PUSH_CHANNELS.CHAT
        },
        PUSH_CHANNELS.CHAT
      ).catch(err => console.warn('⚠️ [PUSH CHAT ERR]:', err?.message));
    }
  } catch (err) {
    console.error('💥 [CHAT_NOTIFY_ERROR]:', err);
  }
}

export async function submitRatingLogic(data: {
  rideId: string;
  reviewerId: string;
  reviewerType: 'PASSENGER' | 'DRIVER' | 'ADMIN';
  receiverId: string;
  stars: number;
  tags?: string[];
  comment?: string;
}) {
  const { rideId, reviewerId, reviewerType, receiverId, stars, tags = [], comment } = data;
  console.log(`⭐ [RATING_DEBUG] Avaliação submetida para corrida ${rideId}. De: ${reviewerType} (${reviewerId}) Para: ${receiverId} Nota: ${stars}★`);

  const newRating = await prisma.$transaction(async (tx) => {
    const rating = await tx.rating.upsert({
      where: {
        rideId_reviewerId: { rideId, reviewerId }
      },
      create: {
        rideId,
        reviewerId,
        reviewerType: reviewerType as UserType,
        receiverId,
        stars,
        tags,
        comment
      },
      update: {
        stars,
        tags,
        comment
      }
    });

    if (reviewerType === 'PASSENGER') {
      const agg = await tx.rating.aggregate({
        where: { receiverId, reviewerType: UserType.PASSENGER },
        _avg: { stars: true },
        _count: { stars: true }
      });

      const avgStars = Number((agg._avg.stars ?? stars ?? 5.0).toFixed(2));
      const countStars = Number(agg._count.stars || 0);

      await tx.driver.update({
        where: { id: receiverId },
        data: {
          ratingAverage: avgStars,
          totalRatings: countStars
        }
      });
    } else if (reviewerType === 'DRIVER') {
      const agg = await tx.rating.aggregate({
        where: { receiverId, reviewerType: UserType.DRIVER },
        _avg: { stars: true },
        _count: { stars: true }
      });

      const avgStars = Number((agg._avg.stars ?? stars ?? 5.0).toFixed(2));
      const countStars = Number(agg._count.stars || 0);

      await tx.passenger.update({
        where: { id: receiverId },
        data: {
          ratingAverage: avgStars,
          totalRatings: countStars
        }
      });
    }

    return rating;
  });

  return newRating;
}


