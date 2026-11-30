import { UserType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { buildAndBroadcastSos } from '../controllers/AdminSosController';

export async function getSafetySettings() {
  let config = await prisma.systemConfig.findFirst().catch(() => null);
  if (!config) {
    config = await prisma.systemConfig.create({ data: {} }).catch(() => null);
  }
  return {
    rideCheckEnabled: config?.rideCheckEnabled !== undefined ? Boolean(config.rideCheckEnabled) : true,
    rideCheckDeviationMeters: Number(config?.rideCheckDeviationMeters || 450),
    rideCheckStopMinutes: Number(config?.rideCheckStopMinutes || 3),
    rideCheckEscalationSec: Number(config?.rideCheckEscalationSec || 45),
    requirePinByDefault: config?.requirePinByDefault !== undefined ? Boolean(config.requirePinByDefault) : true,
  };
}

export async function blockUserPairing(params: {
  blockerId: string;
  blockerType: 'PASSENGER' | 'DRIVER';
  blockedId: string;
  blockedType: 'PASSENGER' | 'DRIVER';
  rideId?: string | null;
  reason?: string | null;
}) {
  const { blockerId, blockerType, blockedId, blockedType, rideId, reason } = params;
  if (!blockerId || !blockedId || blockerId === blockedId) {
    throw new Error('Identificadores inválidos para bloqueio de pareamento.');
  }

  return prisma.userBlock.upsert({
    where: {
      blockerId_blockedId: { blockerId, blockedId },
    },
    create: {
      blockerId,
      blockerType: blockerType as UserType,
      blockedId,
      blockedType: blockedType as UserType,
      rideId: rideId || null,
      reason: reason ? String(reason).trim().slice(0, 250) : null,
      isActive: true,
    },
    update: {
      isActive: true,
      rideId: rideId || undefined,
      reason: reason ? String(reason).trim().slice(0, 250) : undefined,
    },
  });
}

export async function unblockUserPairing(blockerId: string, blockedId: string) {
  return prisma.userBlock.updateMany({
    where: { blockerId, blockedId, isActive: true },
    data: { isActive: false },
  });
}

export async function getBlockedCounterpartIds(userId: string): Promise<Set<string>> {
  if (!userId) return new Set();
  const rows = await prisma.userBlock.findMany({
    where: {
      isActive: true,
      OR: [{ blockerId: userId }, { blockedId: userId }],
    },
    select: { blockerId: true, blockedId: true },
  });
  const set = new Set<string>();
  for (const r of rows) {
    if (r.blockerId !== userId) set.add(r.blockerId);
    if (r.blockedId !== userId) set.add(r.blockedId);
  }
  return set;
}

export async function listMyBlockedUsers(blockerId: string, blockerType: 'PASSENGER' | 'DRIVER') {
  const blocks = await prisma.userBlock.findMany({
    where: { blockerId, isActive: true },
    orderBy: { updatedAt: 'desc' },
  });

  const targetIds = blocks.map((b) => b.blockedId);
  if (targetIds.length === 0) return [];

  if (blockerType === 'PASSENGER') {
    const drivers = await prisma.driver.findMany({
      where: { id: { in: targetIds } },
      select: {
        id: true,
        fullName: true,
        profilePicture: true,
        vehiclePlate: true,
        vehicleBrand: true,
        vehicleColor: true,
        vehicleType: true,
      },
    });
    const map = new Map(drivers.map((d) => [d.id, d]));
    return blocks.map((b) => ({
      ...b,
      target: map.get(b.blockedId) || null,
    }));
  } else {
    const passengers = await prisma.passenger.findMany({
      where: { id: { in: targetIds } },
      select: {
        id: true,
        fullName: true,
        profilePicture: true,
      },
    });
    const map = new Map(passengers.map((p) => [p.id, p]));
    return blocks.map((b) => ({
      ...b,
      target: map.get(b.blockedId) || null,
    }));
  }
}

export async function reportRideCheckIncident(params: {
  io?: any;
  rideId?: string | null;
  userId: string;
  userType: 'PASSENGER' | 'DRIVER';
  alertType: 'RIDECHECK_DEVIATION' | 'RIDECHECK_STOP' | 'RIDECHECK_UNANSWERED' | 'MANUAL_SOS';
  lat: number;
  lng: number;
  details?: string;
}) {
  const { io, rideId, userId, userType, alertType, lat, lng, details } = params;

  let resolvedRideId = rideId && /^[0-9a-fA-F-]{36}$/.test(rideId) ? rideId : null;
  let passengerId: string | null = userType === 'PASSENGER' ? userId : null;
  let driverId: string | null = userType === 'DRIVER' ? userId : null;

  if (resolvedRideId) {
    const ride = await prisma.ride.findUnique({
      where: { id: resolvedRideId },
      select: { passengerId: true, driverId: true },
    });
    if (ride) {
      if (!passengerId) passengerId = ride.passengerId;
      if (!driverId) driverId = ride.driverId;
    }
  } else {
    const activeRide = await prisma.ride.findFirst({
      where: {
        status: { in: ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'] },
        ...(userType === 'PASSENGER' ? { passengerId: userId } : { driverId: userId }),
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, passengerId: true, driverId: true },
    });
    if (activeRide) {
      resolvedRideId = activeRide.id;
      if (!passengerId) passengerId = activeRide.passengerId;
      if (!driverId) driverId = activeRide.driverId;
    }
  }

  const alert = await prisma.sosAlert.create({
    data: {
      rideId: resolvedRideId,
      userType: userType as UserType,
      passengerId,
      driverId,
      alertType: alertType || 'RIDECHECK_DEVIATION',
      details: details ? String(details).slice(0, 600) : null,
      lat: Number(lat || 0),
      lng: Number(lng || 0),
      status: 'ACTIVE',
    },
  });

  if (io) {
    await buildAndBroadcastSos(io, alert.id);
  }

  return alert;
}

export async function recalculateAllRatings() {
  try {
    const driverGroups = await prisma.rating.groupBy({
      by: ['receiverId'],
      where: { reviewerType: UserType.PASSENGER, isApproved: true },
      _avg: { stars: true },
      _count: { id: true },
    });

    for (const g of driverGroups) {
      await prisma.driver.updateMany({
        where: { id: g.receiverId },
        data: {
          ratingAverage: Number((g._avg.stars || 5.0).toFixed(2)),
          totalRatings: g._count.id,
        },
      });
    }

    const passengerGroups = await prisma.rating.groupBy({
      by: ['receiverId'],
      where: { reviewerType: UserType.DRIVER, isApproved: true },
      _avg: { stars: true },
      _count: { id: true },
    });

    for (const g of passengerGroups) {
      await prisma.passenger.updateMany({
        where: { id: g.receiverId },
        data: {
          ratingAverage: Number((g._avg.stars || 5.0).toFixed(2)),
          totalRatings: g._count.id,
        },
      });
    }
    console.log(`⭐ [RATINGS_SYNC] Médias sincronizadas (${driverGroups.length} motoristas, ${passengerGroups.length} passageiros).`);
  } catch (err) {
    console.warn('⚠️ [RATINGS_SYNC] Aviso ao sincronizar avaliações:', err);
  }
}