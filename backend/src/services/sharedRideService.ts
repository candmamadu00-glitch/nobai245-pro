import { getIo } from '../server';
import { prisma } from '../config/prisma';
import { RideStatus, VehicleType } from '@prisma/client';

export interface SharedRidePolicy {
  enabled: boolean;
  discountPercent: number;
  maxSeatsPerBooking: number;
  maxPickupDetourKm: number;
  maxDetourMinutes: number;
  waitLimitMinutes: number;
  allowedCategories: string[];
}

export const DEFAULT_SHARED_POLICY: SharedRidePolicy = {
  enabled: false,
  discountPercent: 35,
  maxSeatsPerBooking: 3,
  maxPickupDetourKm: 1.8,
  maxDetourMinutes: 10,
  waitLimitMinutes: 3,
  allowedCategories: ['TAXI', 'PARTICULAR'],
};

export function getDefaultVehicleSeats(vehicleType: VehicleType | string): number {
  switch (String(vehicleType).toUpperCase()) {
    case 'TOCA_TOCA':
      return 14;
    case 'MOTO_CARRO':
      return 3;
    case 'MOTO':
      return 1;
    case 'TAXI':
    case 'PARTICULAR':
    default:
      return 4;
  }
}

export async function getSharedRidePolicy(): Promise<SharedRidePolicy> {
  try {
    const cfg = await prisma.systemConfig.findUnique({
      where: { id: 'bai245-system-config' },
      select: {
        sharedRidesEnabled: true,
        sharedDiscountPercent: true,
        sharedMaxSeatsPerBooking: true,
        sharedMaxPickupDetourKm: true,
        sharedMaxDetourMinutes: true,
        sharedWaitLimitMinutes: true,
        sharedAllowedCategories: true,
      },
    });
    if (!cfg) return DEFAULT_SHARED_POLICY;
    return {
      enabled: Boolean(cfg.sharedRidesEnabled),
      discountPercent: Math.min(60, Math.max(5, Number(cfg.sharedDiscountPercent || 35))),
      maxSeatsPerBooking: Math.min(4, Math.max(1, Number(cfg.sharedMaxSeatsPerBooking || 3))),
      maxPickupDetourKm: Math.min(5, Math.max(0.3, Number(cfg.sharedMaxPickupDetourKm || 1.8))),
      maxDetourMinutes: Math.min(25, Math.max(2, Number(cfg.sharedMaxDetourMinutes || 10))),
      waitLimitMinutes: Math.min(10, Math.max(1, Number(cfg.sharedWaitLimitMinutes || 3))),
      allowedCategories: Array.isArray(cfg.sharedAllowedCategories) && cfg.sharedAllowedCategories.length > 0
        ? cfg.sharedAllowedCategories.map((c) => String(c).toUpperCase())
        : DEFAULT_SHARED_POLICY.allowedCategories,
    };
  } catch {
    return DEFAULT_SHARED_POLICY;
  }
}

export function isCategoryEligibleForShared(vehicleType: string, policy: SharedRidePolicy): boolean {
  const cat = String(vehicleType || '').toUpperCase();
  if (cat === 'MOTO') return false;
  return policy.allowedCategories.includes(cat);
}

/**
 * Calcula preço da corrida partilhada com trava para nunca ultrapassar o preço privado.
 */
export function computeSharedPriceXof(
  soloPriceXof: number,
  seatsRequested: number,
  discountPercent: number
): { pricePerSeatXof: number; totalPriceXof: number; discountAmountXof: number; appliedDiscountPercent: number } {
  const seats = Math.max(1, Math.min(4, Math.floor(Number(seatsRequested || 1))));
  const solo = Math.max(0, Number(soloPriceXof || 0));
  const pct = Math.min(60, Math.max(5, Number(discountPercent || 35)));

  const rawSeat = solo * (1 - pct / 100);
  const pricePerSeatXof = Math.max(50, Math.round(rawSeat / 10) * 10);
  const rawTotal = pricePerSeatXof * seats;
  const totalPriceXof = solo > 0 ? Math.min(Math.round(solo), rawTotal) : rawTotal;
  const discountAmountXof = Math.max(0, Math.round(solo - totalPriceXof));

  return {
    pricePerSeatXof,
    totalPriceXof,
    discountAmountXof,
    appliedDiscountPercent: pct,
  };
}

/**
 * Bearing (ângulo de direção 0..360°) de A -> B.
 */
export function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLon = toRad(lng2 - lng1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function bearingDiffDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Verifica compatibilidade de rota: embarque próximo e mesmo sentido (<= 75° de diferença).
 */
export function isRouteCompatibleForShared(
  groupBearingDeg: number | null,
  pickupDistanceToDriverKm: number,
  candidateOriginLat: number,
  candidateOriginLng: number,
  candidateDestLat: number,
  candidateDestLng: number,
  maxPickupDetourKm: number
): { compatible: boolean; bearingDiff: number } {
  if (pickupDistanceToDriverKm > maxPickupDetourKm) {
    return { compatible: false, bearingDiff: 180 };
  }
  const candBearing = computeBearingDeg(
    candidateOriginLat,
    candidateOriginLng,
    candidateDestLat,
    candidateDestLng
  );
  if (groupBearingDeg === null || groupBearingDeg === undefined) {
    return { compatible: true, bearingDiff: 0 };
  }
  const diff = bearingDiffDeg(groupBearingDeg, candBearing);
  return { compatible: diff <= 75, bearingDiff: Math.round(diff) };
}

/**
 * Calcula ou atualiza o estado de um SharedTripGroup dentro de uma transação Prisma.
 * Chame após finalizar/cancelar uma Ride partilhada para devolver assentos e encerrar o grupo se vazio.
 */
export async function syncSharedGroupAfterRideExit(
  tx: any,
  sharedGroupId: string | null | undefined,
  exitedRideId: string
): Promise<{ driverRemainingActiveRideId: string | null; groupCompleted: boolean }> {
  if (!sharedGroupId) {
    return { driverRemainingActiveRideId: null, groupCompleted: true };
  }

  const remainingRides = await tx.ride.findMany({
    where: {
      sharedGroupId,
      id: { not: exitedRideId },
      status: { in: [RideStatus.ACCEPTED, RideStatus.ARRIVED, RideStatus.IN_PROGRESS] },
    },
    orderBy: [{ stopOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, seatsRequested: true },
  });

  const newOccupied = remainingRides.reduce(
    (sum: number, r: { seatsRequested: number }) => sum + Math.max(1, Number(r.seatsRequested || 1)),
    0
  );

  if (remainingRides.length === 0) {
    await tx.sharedTripGroup.update({
      where: { id: sharedGroupId },
      data: {
        seatsOccupied: 0,
        status: 'COMPLETED',
        acceptingMore: false,
        completedAt: new Date(),
      },
    });
    return { driverRemainingActiveRideId: null, groupCompleted: true };
  }

  const group = await tx.sharedTripGroup.findUnique({
    where: { id: sharedGroupId },
    select: { maxSeats: true },
  });
  const maxSeats = Number(group?.maxSeats || 4);

  await tx.sharedTripGroup.update({
    where: { id: sharedGroupId },
    data: {
      seatsOccupied: newOccupied,
      status: newOccupied >= maxSeats ? 'FULL' : 'OPEN',
    },
  });

  return {
    driverRemainingActiveRideId: remainingRides[0].id,
    groupCompleted: false,
  };
}

export interface CompatibleSharedDriverCandidate {
  driverId: string;
  fullName: string;
  deviceToken: string | null;
  lastLat: number;
  lastLng: number;
  walletBalance: number;
  vehicleSeats: number | null;
  vehicleType: VehicleType;
  sharedGroupId: string;
  currentOccupied: number;
  maxSeats: number;
  pickupDetourKm: number;
  bearingDiffDeg: number;
}

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function getEffectiveMaxSeats(vehicleType: VehicleType | string, vehicleSeats?: number | null): number {
  const parsed = Number(vehicleSeats || 0);
  if (Number.isFinite(parsed) && parsed >= 2) {
    return Math.min(30, Math.floor(parsed));
  }
  return getDefaultVehicleSeats(vehicleType);
}

/**
 * Busca motoristas que ja estao em um SharedTripGroup OPEN aceitando mais passageiros,
 * com lugares livres suficientes, embarque proximo e destino no mesmo sentido.
 */
export async function findCompatibleSharedGroupDrivers(params: {
  vehicleType: VehicleType | string;
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
  seatsRequested: number;
  policy?: SharedRidePolicy;
}): Promise<CompatibleSharedDriverCandidate[]> {
  const policy = params.policy || (await getSharedRidePolicy());
  if (!policy.enabled) return [];

  const vType = String(params.vehicleType || '').toUpperCase() as VehicleType;
  if (!isCategoryEligibleForShared(vType, policy)) return [];

  const seatsReq = Math.max(1, Math.min(policy.maxSeatsPerBooking, Math.floor(Number(params.seatsRequested || 1))));

  const openGroups = await prisma.sharedTripGroup.findMany({
    where: {
      status: 'OPEN',
      acceptingMore: true,
      vehicleType: vType,
      driver: {
        isOnline: true,
        status: 'APPROVED',
        acceptsSharedRides: true,
      },
    },
    include: {
      driver: {
        select: {
          id: true,
          fullName: true,
          deviceToken: true,
          lastLat: true,
          lastLng: true,
          walletBalance: true,
          vehicleSeats: true,
          vehicleType: true,
        },
      },
    },
  });

  const candidates: CompatibleSharedDriverCandidate[] = [];

  for (const g of openGroups) {
    const drv = g.driver;
    if (!drv || drv.lastLat === null || drv.lastLng === null) continue;
    const maxSeats = Number(g.maxSeats || getEffectiveMaxSeats(drv.vehicleType, drv.vehicleSeats));
    const currentOccupied = Number(g.seatsOccupied || 0);
    if (currentOccupied + seatsReq > maxSeats) continue;

    const pickupDetourKm = haversineDistanceKm(
      params.originLat,
      params.originLng,
      Number(drv.lastLat),
      Number(drv.lastLng)
    );
    const compat = isRouteCompatibleForShared(
      g.routeBearingDeg,
      pickupDetourKm,
      params.originLat,
      params.originLng,
      params.destinationLat,
      params.destinationLng,
      policy.maxPickupDetourKm
    );
    if (!compat.compatible) continue;

    candidates.push({
      driverId: drv.id,
      fullName: drv.fullName || 'Motorista',
      deviceToken: drv.deviceToken || null,
      lastLat: Number(drv.lastLat),
      lastLng: Number(drv.lastLng),
      walletBalance: Number(drv.walletBalance || 0),
      vehicleSeats: drv.vehicleSeats ?? null,
      vehicleType: drv.vehicleType,
      sharedGroupId: g.id,
      currentOccupied,
      maxSeats,
      pickupDetourKm: Number(pickupDetourKm.toFixed(2)),
      bearingDiffDeg: compat.bearingDiff,
    });
  }

  candidates.sort((a, b) => a.pickupDetourKm - b.pickupDetourKm);
  return candidates;
}

function extractFirstName(fullName?: string | null): string {
  const clean = String(fullName || '').trim();
  if (!clean) return 'Passageiro';
  return clean.split(/\s+/)[0].slice(0, 30);
}

/**
 * Payload completo do grupo para o App Motorista e Web-Admin.
 */
export async function buildDriverSharedGroupPayload(sharedGroupId: string) {
  const group = await prisma.sharedTripGroup.findUnique({
    where: { id: sharedGroupId },
    include: {
      driver: {
        select: { id: true, fullName: true, vehiclePlate: true, vehicleType: true, vehicleSeats: true },
      },
      rides: {
        where: {
          status: { in: [RideStatus.ACCEPTED, RideStatus.ARRIVED, RideStatus.IN_PROGRESS] },
        },
        orderBy: [{ stopOrder: 'asc' }, { createdAt: 'asc' }],
        include: {
          passenger: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              profilePicture: true,
              ratingAverage: true,
            },
          },
        },
      },
    },
  });

  if (!group) return null;
  const maxSeats = Number(group.maxSeats || 4);
  const seatsOccupied = group.rides.reduce((s, r) => s + Math.max(1, Number(r.seatsRequested || 1)), 0);

  return {
    id: group.id,
    driverId: group.driverId,
    vehicleType: group.vehicleType,
    status: group.status,
    maxSeats,
    seatsOccupied,
    availableSeats: Math.max(0, maxSeats - seatsOccupied),
    acceptingMore: Boolean(group.acceptingMore),
    originLat: group.originLat,
    originLng: group.originLng,
    destinationLat: group.destinationLat,
    destinationLng: group.destinationLng,
    passengerCount: group.rides.length,
    rides: group.rides.map((r, idx) => ({
      rideId: r.id,
      stopOrder: r.stopOrder ?? idx + 1,
      status: r.status,
      seatsRequested: Math.max(1, Number(r.seatsRequested || 1)),
      sharedDiscountPercent: Number(r.sharedDiscountPercent || 0),
      priceXof: Math.round(Number(r.priceXof || 0)),
      paymentMethod: r.paymentMethod,
      originAddress: r.originAddress,
      originLat: Number(r.originLat),
      originLng: Number(r.originLng),
      destinationAddress: r.destinationAddress,
      destinationLat: Number(r.destinationLat),
      destinationLng: Number(r.destinationLng),
      referencePoint: r.referencePoint || '',
      hasStartPin: Boolean(r.startOtp),
      passengerId: r.passengerId,
      passengerName: r.passenger?.fullName || 'Passageiro',
      passengerFirstName: extractFirstName(r.passenger?.fullName),
      passengerPhoto: r.passenger?.profilePicture || null,
      passengerRating: Number(r.passenger?.ratingAverage || 5.0),
      passengerPhone: r.passenger?.phone || null,
    })),
  };
}

/**
 * Payload anonimizado/seguro para o App Passageiro:
 * exibe apenas primeiro nome, qtd de lugares e status dos colegas de rota.
 */
export async function buildPassengerSharedSummary(sharedGroupId: string, myRideId: string) {
  const [group, policy] = await Promise.all([
    prisma.sharedTripGroup.findUnique({
      where: { id: sharedGroupId },
      include: {
        rides: {
          where: {
            status: { in: [RideStatus.ACCEPTED, RideStatus.ARRIVED, RideStatus.IN_PROGRESS] },
          },
          orderBy: [{ stopOrder: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            status: true,
            seatsRequested: true,
            stopOrder: true,
            passenger: { select: { fullName: true } },
          },
        },
      },
    }),
    getSharedRidePolicy(),
  ]);

  if (!group) return null;
  const maxSeats = Number(group.maxSeats || 4);
  const seatsOccupied = group.rides.reduce((s, r) => s + Math.max(1, Number(r.seatsRequested || 1)), 0);
  const myRide = group.rides.find((r) => r.id === myRideId);
  const coPassengers = group.rides
    .filter((r) => r.id !== myRideId)
    .map((r) => ({
      firstName: extractFirstName(r.passenger?.fullName),
      seatsRequested: Math.max(1, Number(r.seatsRequested || 1)),
      status: r.status,
    }));

  return {
    sharedGroupId: group.id,
    status: group.status,
    maxSeats,
    seatsOccupied,
    availableSeats: Math.max(0, maxSeats - seatsOccupied),
    acceptingMore: Boolean(group.acceptingMore),
    mySeats: Math.max(1, Number(myRide?.seatsRequested || 1)),
    waitLimitMinutes: policy.waitLimitMinutes,
    coPassengers,
  };
}

/**
 * Emite atualizacao em tempo real do SharedTripGroup para motorista, passageiros e painel admin.
 */
export async function emitSharedGroupUpdate(sharedGroupId: string): Promise<void> {
  try {
    const io = typeof getIo === 'function' ? getIo() : null;
    if (!io) return;

    const fullGroup = await buildDriverSharedGroupPayload(sharedGroupId);
    if (!fullGroup) {
      return;
    }

    io.to(`driver_${fullGroup.driverId}`).to(fullGroup.driverId).emit('shared_group:updated', fullGroup);
    io.to('admin_dashboard').emit('admin:shared_group_updated', {
      sharedGroupId: fullGroup.id,
      driverId: fullGroup.driverId,
      status: fullGroup.status,
      seatsOccupied: fullGroup.seatsOccupied,
      maxSeats: fullGroup.maxSeats,
      acceptingMore: fullGroup.acceptingMore,
      passengerCount: fullGroup.passengerCount,
    });

    for (const r of fullGroup.rides) {
      const paxSummary = await buildPassengerSharedSummary(sharedGroupId, r.rideId).catch(() => null);
      if (paxSummary) {
        io.to(`passenger_${r.passengerId}`).to(r.passengerId).to(r.rideId).emit('shared_group:updated', paxSummary);
      }
    }
  } catch (err: any) {
    console.warn('[SHARED_GROUP_EMIT_WARN]', err?.message || err);
  }
}
