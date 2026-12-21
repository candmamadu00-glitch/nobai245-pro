import { finalizeRentalSettlement } from '../services/rentalSettlementService';
import { generatePickupPin, isRentalUnlocked, maskContactAttempts } from '../services/rentalSafetyService';
import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { getIo } from '../server';
import { sendPushNotification, PUSH_CHANNELS } from '../services/pushNotifications';

export const RENTAL_CONFIG_ID = 'nobai245-rental-config';
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export const BODY_STYLE_META: Array<{
  key: string;
  label: string;
  shortLabel: string;
  defaultSeats: number;
  legacyVehicleType: string;
  description: string;
}> = [
  { key: 'SEDAN', label: 'Sedan / Táxi', shortLabel: 'Sedan', defaultSeats: 4, legacyVehicleType: 'PARTICULAR', description: 'Conforto executivo e urbano (4 lugares)' },
  { key: 'SUV_4X4', label: 'SUV / 4x4', shortLabel: 'SUV 4x4', defaultSeats: 7, legacyVehicleType: 'PARTICULAR', description: 'Ideal para viagens ao interior e estradas' },
  { key: 'VAN', label: 'Van / Carrinha', shortLabel: 'Van', defaultSeats: 14, legacyVehicleType: 'TOCA_TOCA', description: 'Grupos, empresas, aeroporto e excursões' },
  { key: 'MINIBUS', label: 'Minibus / Autocarro', shortLabel: 'Minibus', defaultSeats: 25, legacyVehicleType: 'TOCA_TOCA', description: 'Eventos, delegações e grandes grupos' },
  { key: 'PICKUP', label: 'Pickup 4x4 / Frete', shortLabel: 'Pickup', defaultSeats: 5, legacyVehicleType: 'PARTICULAR', description: 'Cabine dupla para passageiros e carga leve' },
  { key: 'TOCA_TOCA', label: 'Toca-Toca', shortLabel: 'Toca-Toca', defaultSeats: 14, legacyVehicleType: 'TOCA_TOCA', description: 'Transporte coletivo urbano e fretes locais' },
  { key: 'MOTO_CARRO', label: 'Moto-Carro', shortLabel: 'Moto-Carro', defaultSeats: 3, legacyVehicleType: 'MOTO_CARRO', description: 'Curta distância econômica em Bissau' },
  { key: 'MOTO', label: 'Moto', shortLabel: 'Moto', defaultSeats: 1, legacyVehicleType: 'MOTO', description: 'Mobilidade rápida individual' },
];

export const VALID_BODY_STYLES = new Set(BODY_STYLE_META.map((b) => b.key));
export const REGIONS_LIST = [
  { key: 'BISSAU', label: 'Bissau Capital', scope: 'BISSAU', description: 'Setor Autónomo de Bissau' },
  { key: 'BIOMBO_PRABIS', label: 'Biombo / Prabis', scope: 'REGIONS', description: 'Saída regional próxima' },
  { key: 'QUINHAMEL', label: 'Quinhamel', scope: 'REGIONS', description: 'Região de Biombo' },
  { key: 'CACHEU', label: 'Cacheu', scope: 'REGIONS', description: 'Norte / Cacheu' },
  { key: 'CANCHUNGO', label: 'Canchungo', scope: 'REGIONS', description: 'Norte / Canchungo' },
  { key: 'OIO_FARIM', label: 'Oio / Farim', scope: 'REGIONS', description: 'Região de Oio' },
  { key: 'BAFATA', label: 'Bafatá', scope: 'REGIONS', description: 'Leste / Bafatá' },
  { key: 'GABU', label: 'Gabú', scope: 'REGIONS', description: 'Leste / Gabú' },
  { key: 'BUBA', label: 'Buba', scope: 'REGIONS', description: 'Sul / Quinara' },
  { key: 'CATIO', label: 'Catió', scope: 'REGIONS', description: 'Sul / Tombali' },
  { key: 'BOLAMA', label: 'Bolama / Bubaque', scope: 'REGIONS', description: 'Bijagós / Porto' },
  { key: 'OUTRA', label: 'Outra Região', scope: 'REGIONS', description: 'Destino fora de Bissau' },
];

const SEED_CATALOG: Array<{
  brand: string;
  model: string;
  bodyStyle: string;
  legacyVehicleType: string;
  defaultSeats: number;
  defaultAirConditioned: boolean;
  sortOrder: number;
}> = [
  { brand: 'Toyota', model: 'Corolla', bodyStyle: 'SEDAN', legacyVehicleType: 'TAXI', defaultSeats: 4, defaultAirConditioned: true, sortOrder: 10 },
  { brand: 'Toyota', model: 'Camry', bodyStyle: 'SEDAN', legacyVehicleType: 'PARTICULAR', defaultSeats: 4, defaultAirConditioned: true, sortOrder: 12 },
  { brand: 'Mercedes-Benz', model: 'Classe C / 190', bodyStyle: 'SEDAN', legacyVehicleType: 'TAXI', defaultSeats: 4, defaultAirConditioned: true, sortOrder: 14 },
  { brand: 'Hyundai', model: 'Elantra', bodyStyle: 'SEDAN', legacyVehicleType: 'PARTICULAR', defaultSeats: 4, defaultAirConditioned: true, sortOrder: 16 },
  { brand: 'Peugeot', model: '406', bodyStyle: 'SEDAN', legacyVehicleType: 'TAXI', defaultSeats: 4, defaultAirConditioned: false, sortOrder: 18 },
  { brand: 'Honda', model: 'Civic', bodyStyle: 'SEDAN', legacyVehicleType: 'PARTICULAR', defaultSeats: 4, defaultAirConditioned: true, sortOrder: 20 },
  { brand: 'Volkswagen', model: 'Jetta', bodyStyle: 'SEDAN', legacyVehicleType: 'PARTICULAR', defaultSeats: 4, defaultAirConditioned: true, sortOrder: 22 },
  { brand: 'Toyota', model: 'Land Cruiser Prado', bodyStyle: 'SUV_4X4', legacyVehicleType: 'PARTICULAR', defaultSeats: 7, defaultAirConditioned: true, sortOrder: 30 },
  { brand: 'Toyota', model: 'RAV4', bodyStyle: 'SUV_4X4', legacyVehicleType: 'PARTICULAR', defaultSeats: 5, defaultAirConditioned: true, sortOrder: 32 },
  { brand: 'Toyota', model: 'Fortuner', bodyStyle: 'SUV_4X4', legacyVehicleType: 'PARTICULAR', defaultSeats: 7, defaultAirConditioned: true, sortOrder: 34 },
  { brand: 'Mitsubishi', model: 'Pajero', bodyStyle: 'SUV_4X4', legacyVehicleType: 'PARTICULAR', defaultSeats: 7, defaultAirConditioned: true, sortOrder: 36 },
  { brand: 'Nissan', model: 'Patrol', bodyStyle: 'SUV_4X4', legacyVehicleType: 'PARTICULAR', defaultSeats: 7, defaultAirConditioned: true, sortOrder: 38 },
  { brand: 'Hyundai', model: 'Tucson', bodyStyle: 'SUV_4X4', legacyVehicleType: 'PARTICULAR', defaultSeats: 5, defaultAirConditioned: true, sortOrder: 40 },
  { brand: 'Toyota', model: 'Hiace', bodyStyle: 'VAN', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 15, defaultAirConditioned: true, sortOrder: 50 },
  { brand: 'Mitsubishi', model: 'L300', bodyStyle: 'VAN', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 12, defaultAirConditioned: false, sortOrder: 52 },
  { brand: 'Hyundai', model: 'H-1 Starex', bodyStyle: 'VAN', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 11, defaultAirConditioned: true, sortOrder: 54 },
  { brand: 'Mercedes-Benz', model: 'Vito', bodyStyle: 'VAN', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 9, defaultAirConditioned: true, sortOrder: 56 },
  { brand: 'Toyota', model: 'Coaster', bodyStyle: 'MINIBUS', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 25, defaultAirConditioned: true, sortOrder: 60 },
  { brand: 'Mercedes-Benz', model: 'Sprinter', bodyStyle: 'MINIBUS', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 20, defaultAirConditioned: true, sortOrder: 62 },
  { brand: 'Hyundai', model: 'County', bodyStyle: 'MINIBUS', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 25, defaultAirConditioned: false, sortOrder: 64 },
  { brand: 'Nissan', model: 'Civilian', bodyStyle: 'MINIBUS', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 26, defaultAirConditioned: false, sortOrder: 66 },
  { brand: 'Toyota', model: 'Hilux Cabine Dupla', bodyStyle: 'PICKUP', legacyVehicleType: 'PARTICULAR', defaultSeats: 5, defaultAirConditioned: true, sortOrder: 70 },
  { brand: 'Nissan', model: 'Navara', bodyStyle: 'PICKUP', legacyVehicleType: 'PARTICULAR', defaultSeats: 5, defaultAirConditioned: true, sortOrder: 72 },
  { brand: 'Mitsubishi', model: 'L200', bodyStyle: 'PICKUP', legacyVehicleType: 'PARTICULAR', defaultSeats: 5, defaultAirConditioned: true, sortOrder: 74 },
  { brand: 'Toyota', model: 'Hiace Toca-Toca', bodyStyle: 'TOCA_TOCA', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 14, defaultAirConditioned: false, sortOrder: 80 },
  { brand: 'Mercedes-Benz', model: '207D / 308D', bodyStyle: 'TOCA_TOCA', legacyVehicleType: 'TOCA_TOCA', defaultSeats: 16, defaultAirConditioned: false, sortOrder: 82 },
  { brand: 'Bajaj', model: 'RE Moto-Carro', bodyStyle: 'MOTO_CARRO', legacyVehicleType: 'MOTO_CARRO', defaultSeats: 3, defaultAirConditioned: false, sortOrder: 90 },
  { brand: 'Haojue', model: '125 / 150', bodyStyle: 'MOTO', legacyVehicleType: 'MOTO', defaultSeats: 1, defaultAirConditioned: false, sortOrder: 95 },
];

export function normalizeBodyStyle(raw?: unknown, fallbackLegacy?: string): string {
  const clean = String(raw || '').toUpperCase().replace(/[-\s]+/g, '_').trim();
  if (VALID_BODY_STYLES.has(clean)) return clean;
  if (clean.includes('SUV') || clean.includes('4X4') || clean.includes('JEEP') || clean.includes('PRADO')) return 'SUV_4X4';
  if (clean.includes('MINI') || clean.includes('BUS') || clean.includes('COASTER') || clean.includes('AUTOCARRO')) return 'MINIBUS';
  if (clean.includes('VAN') || clean.includes('HIACE') || clean.includes('CARRINHA')) return 'VAN';
  if (clean.includes('PICK') || clean.includes('HILUX') || clean.includes('FRETE')) return 'PICKUP';
  if (clean.includes('MOTOCARRO') || clean.includes('MOTO_CARRO') || clean.includes('KEKE') || clean.includes('TRICICLO')) return 'MOTO_CARRO';
  if (clean.includes('MOTO')) return 'MOTO';
  if (clean.includes('TOCA')) return 'TOCA_TOCA';

  const legacy = String(fallbackLegacy || '').toUpperCase();
  if (legacy === 'MOTO') return 'MOTO';
  if (legacy === 'MOTO_CARRO') return 'MOTO_CARRO';
  if (legacy === 'TOCA_TOCA') return 'TOCA_TOCA';
  return 'SEDAN';
}

export function defaultSeatsForBody(bodyStyle: string): number {
  return BODY_STYLE_META.find((b) => b.key === bodyStyle)?.defaultSeats || 4;
}

function legacyTypeForBody(bodyStyle: string, requested?: string): string {
  const valid = new Set(['PARTICULAR', 'TAXI', 'MOTO', 'MOTO_CARRO', 'TOCA_TOCA']);
  const reqUp = String(requested || '').toUpperCase();
  if (valid.has(reqUp)) return reqUp;
  return BODY_STYLE_META.find((b) => b.key === bodyStyle)?.legacyVehicleType || 'PARTICULAR';
}

function maskPlate(plate?: string | null): string {
  if (!plate) return '---';
  const clean = plate.trim();
  if (clean.length <= 4) return '••••';
  return `•••-${clean.slice(-4)}`;
}

function roundTo500(val: number): number {
  return Math.max(500, Math.round(val / 500) * 500);
}

function makeCode(): string {
  const rand = Math.floor(10000 + Math.random() * 90000);
  return `ALG-${rand}`;
}

function emitSocket(room: string, event: string, payload: any) {
  try {
    const io = getIo();
    if (io) io.to(room).emit(event, payload);
  } catch {}
}

function emitRentalSocket(
  role: 'DRIVER' | 'PASSENGER',
  userId: string,
  event: string,
  payload: any
) {
  if (!userId) return;
  const prefix = role === 'DRIVER' ? 'driver' : 'passenger';
  try {
    const io = getIo();
    if (!io) return;
    io.to(userId)
      .to(`${prefix}_${userId}`)
      .to(`${prefix}:${userId}`)
      .emit(event, payload);
  } catch {}
}

function pushToTokens(
  tokens: Array<string | null | undefined>,
  title: string,
  body: string,
  data: Record<string, any>,
  channelId: string = PUSH_CHANNELS.RIDE_UPDATE
) {
  const unique = Array.from(new Set(tokens.filter((t): t is string => Boolean(t && String(t).trim()))));
  if (unique.length === 0) return;
  try {
    const payloads = unique.map((to) => ({ to, title, body, data, channelId }));
    Promise.resolve(sendPushNotification(payloads as any)).catch(() => {});
  } catch {}
}

export async function ensureRentalSeed() {
  const config = await prisma.rentalConfig.upsert({
    where: { id: RENTAL_CONFIG_ID },
    update: {},
    create: {
      id: RENTAL_CONFIG_ID,
      bissauDailyPriceXof: 50000,
      regionsDailyPriceXof: 75000,
      minOfferPercent: 80,
      maxOfferPercent: 150,
      commissionPercent: 10,
      maxNegotiationRounds: 3,
      offerExpiryMinutes: 60,
      defaultFuelPolicy: 'CLIENT',
      allowCustomCategoryPrice: true,
    },
  });

  const count = await prisma.vehicleCatalogModel.count();
  if (count === 0) {
    await prisma.vehicleCatalogModel.createMany({
      data: SEED_CATALOG,
      skipDuplicates: true,
    });
  }

  return config;
}

async function expireStaleRequests() {
  const now = new Date();
  const providerGrace = new Date(Date.now() - 30 * 60000);
  await prisma.rentalRequest.updateMany({
    where: {
      OR: [
        { status: { in: ['OPEN', 'NEGOTIATING'] }, expiresAt: { lt: now } },
        {
          status: 'AWAITING_PAYMENT',
          paymentStatus: { in: ['UNPAID', 'AWAITING_DRIVER_HOLD'] },
          paymentExpiresAt: { lt: now },
        },
        {
          status: 'AWAITING_PAYMENT',
          paymentStatus: 'PENDING_PROVIDER',
          paymentExpiresAt: { lt: providerGrace },
        },
      ],
    },
    data: { status: 'EXPIRED' },
  }).catch(() => {});
}

function computeReferenceDaily(config: any, scope: string, bodyStyle: string, vehicle?: any | null): number {
  const isBissau = scope === 'BISSAU';
  if (vehicle && config.allowCustomCategoryPrice) {
    const custom = isBissau ? Number(vehicle.customBissauPrice || 0) : Number(vehicle.customRegionsPrice || 0);
    if (custom > 0) return custom;
  }
  const catMap = (config.categoryPricesJson && typeof config.categoryPricesJson === 'object')
    ? (config.categoryPricesJson as Record<string, any>)
    : null;
  if (catMap && catMap[bodyStyle]) {
    const catPrice = isBissau ? Number(catMap[bodyStyle].bissau || 0) : Number(catMap[bodyStyle].regions || 0);
    if (catPrice > 0) return catPrice;
  }
  return isBissau ? Number(config.bissauDailyPriceXof || 50000) : Number(config.regionsDailyPriceXof || 75000);
}

export async function requireDriver(req: any, res: Response) {
  const userId = String(req.user?.id || '');
  if (!UUID_RE.test(userId)) {
    res.status(401).json({ success: false, error: 'Sessão de motorista inválida.' });
    return null;
  }
  const driver = await prisma.driver.findFirst({ where: { id: userId, deletedAt: null } });
  if (!driver) {
    res.status(403).json({ success: false, error: 'Apenas motoristas podem acessar este recurso.' });
    return null;
  }
  return driver;
}

export async function requirePassenger(req: any, res: Response) {
  const userId = String(req.user?.id || '');
  if (!UUID_RE.test(userId)) {
    res.status(401).json({ success: false, error: 'Sessão de passageiro inválida.' });
    return null;
  }
  const passenger = await prisma.passenger.findFirst({ where: { id: userId, deletedAt: null } });
  if (!passenger) {
    res.status(403).json({ success: false, error: 'Apenas passageiros podem acessar este recurso.' });
    return null;
  }
  return passenger;
}

export async function hydrateRequests(rows: any[], viewer: { role: 'PASSENGER' | 'DRIVER' | 'ADMIN'; userId?: string }) {
  if (rows.length === 0) return [];
  const driverIds = new Set<string>();
  const passengerIds = new Set<string>();
  const vehicleIds = new Set<string>();

  for (const r of rows) {
    passengerIds.add(r.passengerId);
    if (r.targetDriverId) driverIds.add(r.targetDriverId);
    if (r.acceptedDriverId) driverIds.add(r.acceptedDriverId);
    if (r.lastOfferDriverId) driverIds.add(r.lastOfferDriverId);
    if (r.targetVehicleId) vehicleIds.add(r.targetVehicleId);
    if (r.acceptedVehicleId) vehicleIds.add(r.acceptedVehicleId);
    for (const o of (r.offers || [])) {
      if (o.driverId) driverIds.add(o.driverId);
      if (o.vehicleId) vehicleIds.add(o.vehicleId);
    }
  }

  const [drivers, passengers, vehicles] = await Promise.all([
    driverIds.size > 0
      ? prisma.driver.findMany({
          where: { id: { in: Array.from(driverIds) } },
          select: { id: true, fullName: true, phone: true, ratingAverage: true, totalRatings: true, profilePicture: true },
        })
      : [],
    passengerIds.size > 0
      ? prisma.passenger.findMany({
          where: { id: { in: Array.from(passengerIds) } },
          select: { id: true, fullName: true, phone: true, ratingAverage: true, profilePicture: true },
        })
      : [],
    vehicleIds.size > 0
      ? prisma.rentalVehicle.findMany({ where: { id: { in: Array.from(vehicleIds) } } })
      : [],
  ]);

  const dMap = new Map(drivers.map((d) => [d.id, d]));
  const pMap = new Map(passengers.map((p) => [p.id, p]));
  const vMap = new Map(vehicles.map((v) => [v.id, v]));

  return rows.map((r) => {
    const { pickupPinHash: _pinHash, pickupPinPlain: _pinPlain, ...safeRow } = r;
    const isConfirmed = isRentalUnlocked(r);
    const revealContacts = viewer.role === 'ADMIN' || isConfirmed;
    const isPassengerOwner = viewer.role === 'PASSENGER' && viewer.userId === r.passengerId;
    const exposePickupPin = Boolean(isPassengerOwner && r.status === 'CONFIRMED' && _pinPlain);
    const baseAmount = Number(r.finalPriceXof ?? r.currentOfferXof ?? 0);
    const commPct = Number(r.commissionPercent ?? 10);
    const commPreview = r.commissionAmountXof ?? Math.round((baseAmount * commPct) / 100);

    const p = pMap.get(r.passengerId);
    const activeDriverId = r.acceptedDriverId || r.lastOfferDriverId || r.targetDriverId;
    const d = activeDriverId ? dMap.get(activeDriverId) : null;
    const activeVehicleId = r.acceptedVehicleId || r.targetVehicleId;
    const v = activeVehicleId ? vMap.get(activeVehicleId) : null;

    return {
      ...safeRow,
      isContactUnlocked: revealContacts,
      pickupPin: exposePickupPin ? _pinPlain : null,
      hasPickupPin: Boolean(_pinHash),
      commissionPreviewXof: commPreview,
      driverNetPreviewXof: Math.max(0, baseAmount - commPreview),
      passenger: p
        ? {
            id: p.id,
            fullName: revealContacts ? p.fullName : p.fullName.split(' ')[0],
            phone: revealContacts ? p.phone : null,
            ratingAverage: Number(p.ratingAverage || 5),
            profilePicture: p.profilePicture || null,
          }
        : null,
      counterpartDriver: d
        ? {
            id: d.id,
            fullName: revealContacts ? d.fullName : d.fullName.split(' ')[0],
            phone: revealContacts ? d.phone : null,
            ratingAverage: Number(d.ratingAverage || 5),
            totalRatings: d.totalRatings || 0,
            profilePicture: d.profilePicture || null,
          }
        : null,
      selectedVehicle: v
        ? {
            id: v.id,
            bodyStyle: v.bodyStyle,
            category: v.category,
            brand: v.brand,
            model: v.model,
            year: v.year,
            color: v.color,
            seats: v.seats,
            hasAirConditioning: v.hasAirConditioning,
            plate: revealContacts ? v.plate : maskPlate(v.plate),
          }
        : null,
      offers: (r.offers || []).map((o: any) => {
        const od = o.driverId ? dMap.get(o.driverId) : null;
        const ov = o.vehicleId ? vMap.get(o.vehicleId) : null;
        return {
          ...o,
          driverName: od ? (revealContacts ? od.fullName : od.fullName.split(' ')[0]) : null,
          driverRating: od ? Number(od.ratingAverage || 5) : null,
          vehicleLabel: ov ? `${ov.brand} ${ov.model}` : null,
          vehicleColor: ov?.color || null,
          vehicleBodyStyle: ov?.bodyStyle || r.desiredBodyStyle,
          vehicleSeats: ov?.seats || r.minSeats,
          vehicleAc: ov?.hasAirConditioning ?? false,
        };
      }),
    };
  });
}

// ---------- PUBLICO ----------
export async function getRentalConfig(_req: Request, res: Response): Promise<Response> {
  try {
    const config = await ensureRentalSeed();
    return res.json({
      success: true,
      config,
      bodyStyles: BODY_STYLE_META,
      regions: REGIONS_LIST,
    });
  } catch (err) {
    console.error('[RENTAL_CONFIG_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar configurações de aluguel.' });
  }
}

export async function getPublicCatalog(req: Request, res: Response): Promise<Response> {
  try {
    await ensureRentalSeed();
    const bodyStyle = req.query?.bodyStyle ? normalizeBodyStyle(req.query.bodyStyle) : undefined;
    const models = await prisma.vehicleCatalogModel.findMany({
      where: { isActive: true, ...(bodyStyle ? { bodyStyle } : {}) },
      orderBy: [{ sortOrder: 'asc' }, { brand: 'asc' }, { model: 'asc' }],
    });
    return res.json({ success: true, bodyStyles: BODY_STYLE_META, models });
  } catch (err) {
    console.error('[RENTAL_CATALOG_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar catálogo de veículos.' });
  }
}

export async function listPublicVehicles(req: Request, res: Response): Promise<Response> {
  try {
    const config = await ensureRentalSeed();
    const rawBody = req.query?.bodyStyle ? String(req.query.bodyStyle).trim() : '';
    const scope = String(req.query?.scope || 'BISSAU').toUpperCase() === 'REGIONS' ? 'REGIONS' : 'BISSAU';
    const minSeats = Math.max(1, Number(req.query?.minSeats || 1) || 1);
    const acOnly = String(req.query?.acOnly || 'false') === 'true';

    const where: any = {
      approvalStatus: 'APPROVED',
      isAvailable: true,
      seats: { gte: minSeats },
      ...(acOnly ? { hasAirConditioning: true } : {}),
      ...(rawBody && rawBody !== 'ALL' ? { bodyStyle: normalizeBodyStyle(rawBody) } : {}),
      OR: [{ rentalScope: 'BOTH' }, { rentalScope: scope }],
    };

    const rows = await prisma.rentalVehicle.findMany({
      where,
      include: {
        driver: {
          select: { id: true, fullName: true, ratingAverage: true, totalRatings: true, profilePicture: true, deletedAt: true, status: true },
        },
      },
      orderBy: [{ isPrimary: 'desc' }, { updatedAt: 'desc' }],
      take: 80,
    });

    const items = rows
      .filter((v) => !v.driver?.deletedAt && v.driver?.status === 'APPROVED')
      .map((v) => {
        const refBissau = computeReferenceDaily(config, 'BISSAU', v.bodyStyle, v);
        const refRegions = computeReferenceDaily(config, 'REGIONS', v.bodyStyle, v);
        return {
          id: v.id,
          driverId: v.driverId,
          bodyStyle: v.bodyStyle,
          category: v.category,
          brand: v.brand,
          model: v.model,
          year: v.year,
          color: v.color,
          plateMasked: maskPlate(v.plate),
          seats: v.seats,
          hasAirConditioning: v.hasAirConditioning,
          withDriver: v.withDriver,
          rentalScope: v.rentalScope,
          fuelPolicy: v.fuelPolicy,
          referenceBissauXof: refBissau,
          referenceRegionsXof: refRegions,
          driverFirstName: v.driver.fullName.split(' ')[0],
          driverRating: Number(v.driver.ratingAverage || 5),
          driverTotalRatings: v.driver.totalRatings || 0,
          driverAvatar: v.driver.profilePicture || null,
        };
      });

    return res.json({ success: true, items, config });
  } catch (err) {
    console.error('[RENTAL_VEHICLES_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao listar veículos disponíveis.' });
  }
}

// ---------- MOTORISTA ----------
export async function listDriverVehicles(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const vehicles = await prisma.rentalVehicle.findMany({
      where: { driverId: driver.id },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
    });
    return res.json({ success: true, items: vehicles });
  } catch (err) {
    console.error('[DRV_VEHICLES_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao listar seus veículos.' });
  }
}

export async function createDriverVehicle(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const {
      bodyStyle,
      category,
      brand,
      model,
      year,
      plate,
      color,
      seats,
      hasAirConditioning,
      rentalScope,
      fuelPolicy,
      customBissauPrice,
      customRegionsPrice,
      notes,
    } = req.body || {};

    const normBody = normalizeBodyStyle(bodyStyle, category);
    const cleanBrand = String(brand || '').trim().slice(0, 50);
    const cleanModel = String(model || '').trim().slice(0, 80);
    const cleanPlate = String(plate || '').trim().toUpperCase().slice(0, 20);
    const cleanColor = String(color || 'Branco').trim().slice(0, 30);
    const parsedSeats = Math.min(Math.max(Number(seats || defaultSeatsForBody(normBody)), 1), 60);

    if (!cleanBrand || !cleanModel || !cleanPlate) {
      return res.status(400).json({ success: false, error: 'Informe marca, modelo e matrícula/placa.' });
    }

    const exists = await prisma.rentalVehicle.findUnique({ where: { plate: cleanPlate } });
    if (exists) {
      return res.status(409).json({ success: false, error: 'Esta matrícula já está cadastrada na vitrine.' });
    }

    const safeScope = ['BISSAU', 'REGIONS', 'BOTH'].includes(String(rentalScope || '').toUpperCase())
      ? String(rentalScope).toUpperCase()
      : 'BOTH';
    const safeFuel = ['CLIENT', 'INCLUDED'].includes(String(fuelPolicy || '').toUpperCase())
      ? String(fuelPolicy).toUpperCase()
      : 'CLIENT';

    const existingCount = await prisma.rentalVehicle.count({ where: { driverId: driver.id } });
    const vehicle = await prisma.rentalVehicle.create({
      data: {
        driverId: driver.id,
        category: legacyTypeForBody(normBody, category),
        bodyStyle: normBody,
        brand: cleanBrand,
        model: cleanModel,
        year: year ? Number(year) || null : null,
        plate: cleanPlate,
        color: cleanColor,
        seats: parsedSeats,
        hasAirConditioning: Boolean(hasAirConditioning),
        withDriver: true,
        rentalScope: safeScope,
        fuelPolicy: safeFuel,
        customBissauPrice: customBissauPrice && Number(customBissauPrice) >= 10000 ? roundTo500(Number(customBissauPrice)) : null,
        customRegionsPrice: customRegionsPrice && Number(customRegionsPrice) >= 10000 ? roundTo500(Number(customRegionsPrice)) : null,
        isPrimary: existingCount === 0,
        isAvailable: true,
        approvalStatus: driver.status === 'APPROVED' ? 'PENDING' : 'PENDING',
        notes: sanitizeRentalFreeText(notes, 300),
      },
    });

    await prisma.driver.update({
      where: { id: driver.id },
      data: { availableForRental: true },
    }).catch(() => {});

    emitSocket('admin_dashboard', 'rental:vehicle_pending', { vehicleId: vehicle.id, driverId: driver.id });
    return res.status(201).json({ success: true, item: vehicle });
  } catch (err) {
    console.error('[DRV_CREATE_VEHICLE_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao cadastrar veículo para aluguel.' });
  }
}

export async function updateDriverVehicle(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });

    const current = await prisma.rentalVehicle.findFirst({ where: { id, driverId: driver.id } });
    if (!current) return res.status(404).json({ success: false, error: 'Veículo não encontrado.' });

    const { isAvailable, rentalScope, fuelPolicy, hasAirConditioning, seats, color, customBissauPrice, customRegionsPrice } = req.body || {};
    const updated = await prisma.rentalVehicle.update({
      where: { id },
      data: {
        ...(typeof isAvailable === 'boolean' ? { isAvailable } : {}),
        ...(typeof hasAirConditioning === 'boolean' ? { hasAirConditioning } : {}),
        ...(seats !== undefined ? { seats: Math.min(Math.max(Number(seats) || current.seats, 1), 60) } : {}),
        ...(color ? { color: String(color).trim().slice(0, 30) } : {}),
        ...(rentalScope && ['BISSAU', 'REGIONS', 'BOTH'].includes(String(rentalScope).toUpperCase())
          ? { rentalScope: String(rentalScope).toUpperCase() }
          : {}),
        ...(fuelPolicy && ['CLIENT', 'INCLUDED'].includes(String(fuelPolicy).toUpperCase())
          ? { fuelPolicy: String(fuelPolicy).toUpperCase() }
          : {}),
        ...(customBissauPrice !== undefined
          ? { customBissauPrice: Number(customBissauPrice) >= 10000 ? roundTo500(Number(customBissauPrice)) : null }
          : {}),
        ...(customRegionsPrice !== undefined
          ? { customRegionsPrice: Number(customRegionsPrice) >= 10000 ? roundTo500(Number(customRegionsPrice)) : null }
          : {}),
      },
    });
    return res.json({ success: true, item: updated });
  } catch (err) {
    console.error('[DRV_UPDATE_VEHICLE_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao atualizar veículo.' });
  }
}

export async function deleteDriverVehicle(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
    const current = await prisma.rentalVehicle.findFirst({ where: { id, driverId: driver.id } });
    if (!current) return res.status(404).json({ success: false, error: 'Veículo não encontrado.' });
    await prisma.rentalVehicle.delete({ where: { id } });
    return res.json({ success: true });
  } catch (err) {
    console.error('[DRV_DELETE_VEHICLE_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao remover veículo.' });
  }
}

export async function listDriverRentalRequests(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    await expireStaleRequests();
    const myVehicles = await prisma.rentalVehicle.findMany({ where: { driverId: driver.id } });
    const approvedStyles = new Set<string>(
      myVehicles.filter((v) => v.isAvailable && v.approvalStatus === 'APPROVED').map((v) => v.bodyStyle)
    );
    if (driver.vehicleBodyStyle && driver.availableForRental) {
      approvedStyles.add(driver.vehicleBodyStyle);
    }

    const rows = await prisma.rentalRequest.findMany({
      where: {
        OR: [
          { targetDriverId: driver.id },
          { acceptedDriverId: driver.id },
          { lastOfferDriverId: driver.id },
          { offers: { some: { driverId: driver.id } } },
          {
            requestMode: 'OPEN',
            status: { in: ['OPEN', 'NEGOTIATING'] },
            ...(approvedStyles.size > 0 ? { desiredBodyStyle: { in: Array.from(approvedStyles) } } : {}),
          },
        ],
      },
      include: { offers: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });

    const items = await hydrateRequests(rows, { role: 'DRIVER', userId: driver.id });
    return res.json({ success: true, items, myVehiclesCount: myVehicles.length });
  } catch (err) {
    console.error('[DRV_RENTAL_LIST_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar solicitações de aluguel.' });
  }
}

export async function driverSendOffer(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    await expireStaleRequests();
    const config = await ensureRentalSeed();
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });

    const request = await prisma.rentalRequest.findUnique({
      where: { id: requestId },
      include: { offers: { orderBy: { createdAt: 'desc' } } },
    });
    if (!request || !['OPEN', 'NEGOTIATING'].includes(request.status)) {
      return res.status(400).json({ success: false, error: 'Este pedido não está mais aberto para negociação.' });
    }
    if (request.targetDriverId && request.targetDriverId !== driver.id) {
      return res.status(403).json({ success: false, error: 'Este pedido foi direcionado a outro proprietário.' });
    }
    if (request.roundsUsed >= request.maxRounds && request.lastOfferDriverId === driver.id) {
      return res.status(400).json({ success: false, error: 'Limite de rodadas atingido para este pedido.' });
    }

    const amountXof = roundTo500(Number(req.body?.amountXof || 0));
    const maxAllowed = roundTo500((request.referenceTotalXof * config.maxOfferPercent) / 100);
    if (amountXof < request.minAllowedTotalXof || amountXof > maxAllowed) {
      return res.status(400).json({
        success: false,
        error: `O valor da proposta deve ficar entre ${request.minAllowedTotalXof.toLocaleString('pt-BR')} e ${maxAllowed.toLocaleString('pt-BR')} XOF.`,
      });
    }

    const vehicleId = req.body?.vehicleId && UUID_RE.test(String(req.body.vehicleId))
      ? String(req.body.vehicleId)
      : null;
    const chosenVehicle = vehicleId
      ? await prisma.rentalVehicle.findFirst({ where: { id: vehicleId, driverId: driver.id } })
      : await prisma.rentalVehicle.findFirst({
          where: { driverId: driver.id, isAvailable: true },
          orderBy: [{ isPrimary: 'desc' }],
        });

    const fuelPolicy = ['CLIENT', 'INCLUDED'].includes(String(req.body?.fuelPolicy || '').toUpperCase())
      ? String(req.body.fuelPolicy).toUpperCase()
      : request.fuelPolicy;
    const message = sanitizeRentalFreeText(req.body?.message, 280);
    const nextRound = Math.min(request.roundsUsed + 1, request.maxRounds);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.rentalOffer.create({
        data: {
          requestId: request.id,
          senderType: 'DRIVER',
          senderId: driver.id,
          driverId: driver.id,
          vehicleId: chosenVehicle?.id || null,
          amountXof,
          fuelPolicy,
          message,
          roundNumber: nextRound,
          status: 'ACTIVE',
        },
      });

      return tx.rentalRequest.update({
        where: { id: request.id },
        data: {
          status: 'NEGOTIATING',
          currentOfferXof: amountXof,
          currentTurn: 'PASSENGER',
          lastOfferBy: 'DRIVER',
          lastOfferDriverId: driver.id,
          fuelPolicy,
          roundsUsed: request.requestMode === 'DIRECT' ? nextRound : request.roundsUsed,
          expiresAt: new Date(Date.now() + config.offerExpiryMinutes * 60000),
        },
        include: { offers: { orderBy: { createdAt: 'asc' } } },
      });
    });

    const passenger = await prisma.passenger.findUnique({ where: { id: request.passengerId }, select: { deviceToken: true } });
    const offerDriverName = driver.fullName.split(' ')[0];
    emitRentalSocket('PASSENGER', request.passengerId, 'rental:updated', {
      requestId: request.id,
      code: request.code,
      status: updated.status,
      event: 'OFFER',
      amountXof,
      title: `Nova contraproposta (${request.code})`,
      summary: `${offerDriverName} propôs ${amountXof.toLocaleString('pt-BR')} XOF para o seu aluguel.`,
      updatedAt: new Date().toISOString(),
    });
    pushToTokens(
      [passenger?.deviceToken],
      `Nova contraproposta (${request.code})`,
      `${offerDriverName} propôs ${amountXof.toLocaleString('pt-BR')} XOF para o seu aluguel.`,
      { type: 'RENTAL_UPDATE', rentalId: request.id, code: request.code, status: updated.status, event: 'OFFER' }
    );

    const [hydrated] = await hydrateRequests([updated], { role: 'DRIVER', userId: driver.id });
    return res.json({ success: true, item: hydrated });
  } catch (err) {
    console.error('[DRV_OFFER_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao enviar contraproposta.' });
  }
}

export async function driverAcceptRequest(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    await expireStaleRequests();
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });

    const request = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!request || !['OPEN', 'NEGOTIATING'].includes(request.status)) {
      return res.status(400).json({ success: false, error: 'Pedido indisponível ou já aceito.' });
    }
    if (request.targetDriverId && request.targetDriverId !== driver.id) {
      return res.status(403).json({ success: false, error: 'Este pedido pertence a outro proprietário.' });
    }
    if (request.requestMode === 'DIRECT' && request.lastOfferBy !== 'PASSENGER') {
      return res.status(400).json({ success: false, error: 'Aguarde o passageiro responder à sua contraproposta.' });
    }

    const chosenVehicle = req.body?.vehicleId && UUID_RE.test(String(req.body.vehicleId))
      ? await prisma.rentalVehicle.findFirst({ where: { id: String(req.body.vehicleId), driverId: driver.id } })
      : await prisma.rentalVehicle.findFirst({
          where: { driverId: driver.id, isAvailable: true },
          orderBy: [{ isPrimary: 'desc' }],
        });

    const finalPrice = request.currentOfferXof;
    const commissionAmount = Math.round((finalPrice * request.commissionPercent) / 100);
    const driverNetAmount = finalPrice - commissionAmount;

    const cfg = await prisma.rentalConfig.findUnique({ where: { id: RENTAL_CONFIG_ID } });
    const payExpiryMs = Math.max(15, Number(cfg?.paymentExpiryMinutes ?? 60)) * 60000;
    const payDeadline = new Date(Date.now() + payExpiryMs);
    const depositPct = Math.min(100, Math.max(10, Number(cfg?.depositPercent ?? 30)));

    const updated = await prisma.$transaction(async (tx) => {
      const claim = await tx.rentalRequest.updateMany({
        where: { id: request.id, status: { in: ['OPEN', 'NEGOTIATING'] }, expiresAt: { gt: new Date() } },
        data: {
          status: 'AWAITING_PAYMENT',
          paymentStatus: 'UNPAID',
          depositPercent: depositPct,
          paymentExpiresAt: payDeadline,
          expiresAt: payDeadline,
          acceptedDriverId: driver.id,
          acceptedVehicleId: chosenVehicle?.id || request.targetVehicleId || null,
          finalPriceXof: finalPrice,
          commissionAmountXof: commissionAmount,
          driverNetAmountXof: driverNetAmount,
          acceptedAt: new Date(),
        },
      });
      if (claim.count === 0) return null;

      await tx.rentalOffer.create({
        data: {
          requestId: request.id,
          senderType: 'DRIVER',
          senderId: driver.id,
          driverId: driver.id,
          vehicleId: chosenVehicle?.id || null,
          amountXof: finalPrice,
          fuelPolicy: request.fuelPolicy,
          message: 'Valor aceito. Aguardando confirmação financeira pelo aplicativo.',
          roundNumber: request.roundsUsed,
          status: 'ACCEPTED',
        },
      });

      return tx.rentalRequest.findUnique({
        where: { id: request.id },
        include: { offers: { orderBy: { createdAt: 'asc' } } },
      });
    });

    if (!updated) {
      return res.status(409).json({ success: false, error: 'Este pedido acabou de ser aceito ou expirou.' });
    }

    const passenger = await prisma.passenger.findUnique({ where: { id: request.passengerId }, select: { deviceToken: true } });
    emitRentalSocket('PASSENGER', request.passengerId, 'rental:updated', {
      requestId: request.id,
      code: request.code,
      status: 'AWAITING_PAYMENT',
      event: 'AWAITING_PAYMENT',
      finalPriceXof: finalPrice,
      title: `Valor aceito! Finalize no app (${request.code})`,
      summary: `Valor de ${finalPrice.toLocaleString('pt-BR')} XOF acordado. Escolha como pagar para liberar contato e PIN.`,
      updatedAt: new Date().toISOString(),
    });
    emitSocket('admin_dashboard', 'rental:accepted', { requestId: request.id, code: request.code, status: 'AWAITING_PAYMENT', finalPriceXof: finalPrice });
    pushToTokens(
      [passenger?.deviceToken],
      `Valor aceito! (${request.code})`,
      `Acordo de ${finalPrice.toLocaleString('pt-BR')} XOF. Abra o app e conclua o pagamento para liberar contatos e PIN.`,
      { type: 'RENTAL_UPDATE', rentalId: request.id, code: request.code, status: 'AWAITING_PAYMENT', event: 'AWAITING_PAYMENT' }
    );

    const [hydrated] = await hydrateRequests([updated], { role: 'DRIVER', userId: driver.id });
    return res.json({ success: true, item: hydrated });
  } catch (err) {
    console.error('[DRV_ACCEPT_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao aceitar pedido.' });
  }
}

export async function driverDeclineRequest(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const request = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!request || !['OPEN', 'NEGOTIATING'].includes(request.status)) {
      return res.status(400).json({ success: false, error: 'Pedido não está aberto.' });
    }
    if (request.requestMode === 'DIRECT' && request.targetDriverId === driver.id) {
      await prisma.rentalRequest.update({
        where: { id: requestId },
        data: { status: 'DECLINED', cancelReason: req.body?.reason ? String(req.body.reason).slice(0, 200) : 'Recusado pelo proprietário' },
      });
      const passenger = await prisma.passenger.findUnique({ where: { id: request.passengerId }, select: { deviceToken: true } });
      emitRentalSocket('PASSENGER', request.passengerId, 'rental:updated', {
        requestId,
        code: request.code,
        status: 'DECLINED',
        event: 'DECLINED',
        title: `Pedido recusado (${request.code})`,
        summary: 'O proprietário não está disponível para esta data. Você pode tentar outro veículo.',
        updatedAt: new Date().toISOString(),
      });
      pushToTokens(
        [passenger?.deviceToken],
        `Pedido recusado (${request.code})`,
        'O proprietário não está disponível para esta data. Abra o app para ver outras opções.',
        { type: 'RENTAL_UPDATE', rentalId: requestId, code: request.code, status: 'DECLINED', event: 'DECLINED' }
      );
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('[DRV_DECLINE_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao recusar pedido.' });
  }
}

export async function driverCompleteRequest(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const result = await finalizeRentalSettlement({
      requestId,
      actorRole: 'DRIVER',
      actorId: driver.id,
    });
    if (!result.ok) return res.status(result.statusCode).json({ success: false, error: result.error });
    return res.json({ success: true, payoutAmountXof: result.payoutAmountXof || 0 });
  } catch (err) {
    console.error('[DRV_COMPLETE_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao concluir aluguel.' });
  }
}

// ---------- PASSAGEIRO ----------
export async function listPassengerRentalRequests(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    await expireStaleRequests();
    const rows = await prisma.rentalRequest.findMany({
      where: { passengerId: passenger.id },
      include: { offers: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    const items = await hydrateRequests(rows, { role: 'PASSENGER', userId: passenger.id });
    return res.json({ success: true, items });
  } catch (err) {
    console.error('[PAX_RENTAL_LIST_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar seus aluguéis.' });
  }
}

export async function createPassengerRentalRequest(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const config = await ensureRentalSeed();
    const {
      targetVehicleId,
      desiredBodyStyle,
      minSeats,
      needsAirConditioning,
      scope,
      regionName,
      pickupAddress,
      startDate,
      days,
      fuelPolicy,
      offeredTotalXof,
      notes,
    } = req.body || {};

    let targetVehicle: any = null;
    if (targetVehicleId && UUID_RE.test(String(targetVehicleId))) {
      targetVehicle = await prisma.rentalVehicle.findFirst({
        where: { id: String(targetVehicleId), approvalStatus: 'APPROVED', isAvailable: true },
      });
      if (!targetVehicle) {
        return res.status(404).json({ success: false, error: 'Veículo selecionado não está disponível.' });
      }
    }

    const safeScope = String(scope || 'BISSAU').toUpperCase() === 'REGIONS' ? 'REGIONS' : 'BISSAU';
    const bodyStyle = targetVehicle ? targetVehicle.bodyStyle : normalizeBodyStyle(desiredBodyStyle);
    const safeDays = Math.min(Math.max(Number(days || 1) || 1, 1), 30);
    const safeSeats = Math.min(Math.max(Number(minSeats || targetVehicle?.seats || defaultSeatsForBody(bodyStyle)), 1), 60);
    const safeRegionName = String(regionName || (safeScope === 'BISSAU' ? 'Bissau Capital' : 'Outras Regiões')).trim().slice(0, 80);
    const safePickup = String(pickupAddress || 'Bissau').trim().slice(0, 220);
    const safeFuel = ['CLIENT', 'INCLUDED'].includes(String(fuelPolicy || '').toUpperCase())
      ? String(fuelPolicy).toUpperCase()
      : (targetVehicle?.fuelPolicy || config.defaultFuelPolicy || 'CLIENT');

    const refDaily = computeReferenceDaily(config, safeScope, bodyStyle, targetVehicle);
    const refTotal = refDaily * safeDays;
    const minAllowed = roundTo500((refTotal * config.minOfferPercent) / 100);
    const maxAllowed = roundTo500((refTotal * config.maxOfferPercent) / 100);
    const chosenOffer = offeredTotalXof ? roundTo500(Number(offeredTotalXof)) : refTotal;

    if (chosenOffer < minAllowed || chosenOffer > maxAllowed) {
      return res.status(400).json({
        success: false,
        error: `Sua oferta deve estar entre ${minAllowed.toLocaleString('pt-BR')} e ${maxAllowed.toLocaleString('pt-BR')} XOF.`,
      });
    }

    const parsedDate = startDate ? new Date(startDate) : new Date(Date.now() + 2 * 3600000);
    const safeDate = Number.isNaN(parsedDate.getTime()) ? new Date(Date.now() + 2 * 3600000) : parsedDate;
    const requestMode = targetVehicle ? 'DIRECT' : 'OPEN';
    const expiresAt = new Date(Date.now() + config.offerExpiryMinutes * 60000);

    const created = await prisma.$transaction(async (tx) => {
      const reqRow = await tx.rentalRequest.create({
        data: {
          code: makeCode(),
          passengerId: passenger.id,
          requestMode,
          targetVehicleId: targetVehicle?.id || null,
          targetDriverId: targetVehicle?.driverId || null,
          desiredBodyStyle: bodyStyle,
          minSeats: safeSeats,
          needsAirConditioning: Boolean(needsAirConditioning),
          scope: safeScope,
          regionName: safeRegionName,
          pickupAddress: safePickup,
          startDate: safeDate,
          days: safeDays,
          fuelPolicy: safeFuel,
          withDriver: true,
          notes: sanitizeRentalFreeText(notes, 400),
          referenceDailyXof: refDaily,
          referenceTotalXof: refTotal,
          minAllowedTotalXof: minAllowed,
          initialOfferXof: chosenOffer,
          currentOfferXof: chosenOffer,
          currentTurn: 'DRIVER',
          lastOfferBy: 'PASSENGER',
          roundsUsed: 1,
          maxRounds: config.maxNegotiationRounds,
          commissionPercent: config.commissionPercent,
          status: 'OPEN',
          expiresAt,
        },
      });

      await tx.rentalOffer.create({
        data: {
          requestId: reqRow.id,
          senderType: 'PASSENGER',
          senderId: passenger.id,
          vehicleId: targetVehicle?.id || null,
          amountXof: chosenOffer,
          fuelPolicy: safeFuel,
          message: sanitizeRentalFreeText(notes, 280),
          roundNumber: 1,
          status: 'ACTIVE',
        },
      });

      return tx.rentalRequest.findUnique({
        where: { id: reqRow.id },
        include: { offers: { orderBy: { createdAt: 'asc' } } },
      });
    });

    const newReqPayload = {
      requestId: created!.id,
      code: created!.code,
      status: created!.status,
      event: 'NEW_REQUEST',
      requestMode: targetVehicle ? 'DIRECT' : 'OPEN',
      bodyStyle,
      regionName: safeRegionName,
      pickupAddress: created!.pickupAddress,
      days: safeDays,
      offerXof: chosenOffer,
      title: targetVehicle
        ? `Novo pedido de aluguel (${created!.code})`
        : `Aluguel ${bodyStyle} (${safeRegionName})`,
      summary: `${safeRegionName} • ${safeDays} dia(s) • Oferta: ${chosenOffer.toLocaleString('pt-BR')} XOF`,
      updatedAt: new Date().toISOString(),
    };

    const pushMeta = {
      type: 'RENTAL_NEW_REQUEST',
      rentalId: created!.id,
      code: created!.code,
      status: created!.status,
      event: 'NEW_REQUEST',
      requestMode: newReqPayload.requestMode,
      bodyStyle,
      regionName: safeRegionName,
      pickupAddress: created!.pickupAddress,
      days: safeDays,
      offerXof: chosenOffer,
      title: newReqPayload.title,
      summary: newReqPayload.summary,
    };

    if (targetVehicle) {
      const d = await prisma.driver.findUnique({ where: { id: targetVehicle.driverId }, select: { deviceToken: true } });
      emitRentalSocket('DRIVER', targetVehicle.driverId, 'rental:new_request', newReqPayload);
      pushToTokens(
        [d?.deviceToken],
        newReqPayload.title,
        newReqPayload.summary,
        pushMeta,
        PUSH_CHANNELS.NEW_RIDE_ALARM
      );
    } else {
      const matchingDrivers = await prisma.driver.findMany({
        where: {
          deletedAt: null,
          status: 'APPROVED',
          OR: [
            { availableForRental: true, vehicleBodyStyle: bodyStyle },
            { rentalVehicles: { some: { bodyStyle, isAvailable: true, approvalStatus: 'APPROVED' } } },
          ],
        },
        select: { id: true, deviceToken: true },
        take: 40,
      });
      matchingDrivers.forEach((d) => emitRentalSocket('DRIVER', d.id, 'rental:new_request', newReqPayload));
      pushToTokens(
        matchingDrivers.map((d) => d.deviceToken),
        newReqPayload.title,
        `${safeDays} dia(s) • Oferta: ${chosenOffer.toLocaleString('pt-BR')} XOF. Responda agora.`,
        pushMeta,
        PUSH_CHANNELS.NEW_RIDE_ALARM
      );
    }

    emitSocket('admin_dashboard', 'rental:new_request', { requestId: created!.id, code: created!.code });
    const [hydrated] = await hydrateRequests([created], { role: 'PASSENGER', userId: passenger.id });
    return res.status(201).json({ success: true, item: hydrated });
  } catch (err) {
    console.error('[PAX_CREATE_RENTAL_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao criar solicitação de aluguel.' });
  }
}

export async function passengerCounterOffer(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    await expireStaleRequests();
    const config = await ensureRentalSeed();
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });

    const request = await prisma.rentalRequest.findFirst({
      where: { id: requestId, passengerId: passenger.id },
    });
    if (!request || !['OPEN', 'NEGOTIATING'].includes(request.status)) {
      return res.status(400).json({ success: false, error: 'Este pedido não está aberto para contraproposta.' });
    }
    if (request.roundsUsed >= request.maxRounds) {
      return res.status(400).json({ success: false, error: 'Limite máximo de rodadas de negociação atingido.' });
    }

    const amountXof = roundTo500(Number(req.body?.amountXof || 0));
    const maxAllowed = roundTo500((request.referenceTotalXof * config.maxOfferPercent) / 100);
    if (amountXof < request.minAllowedTotalXof || amountXof > maxAllowed) {
      return res.status(400).json({
        success: false,
        error: `Oferta deve ficar entre ${request.minAllowedTotalXof.toLocaleString('pt-BR')} e ${maxAllowed.toLocaleString('pt-BR')} XOF.`,
      });
    }

    const fuelPolicy = ['CLIENT', 'INCLUDED'].includes(String(req.body?.fuelPolicy || '').toUpperCase())
      ? String(req.body.fuelPolicy).toUpperCase()
      : request.fuelPolicy;
    const message = sanitizeRentalFreeText(req.body?.message, 280);
    const targetDriverId = req.body?.driverId && UUID_RE.test(String(req.body.driverId))
      ? String(req.body.driverId)
      : request.lastOfferDriverId || request.targetDriverId;

    const nextRound = request.roundsUsed + 1;
    const updated = await prisma.$transaction(async (tx) => {
      await tx.rentalOffer.create({
        data: {
          requestId: request.id,
          senderType: 'PASSENGER',
          senderId: passenger.id,
          driverId: targetDriverId || null,
          amountXof,
          fuelPolicy,
          message,
          roundNumber: nextRound,
          status: 'ACTIVE',
        },
      });
      return tx.rentalRequest.update({
        where: { id: request.id },
        data: {
          status: 'NEGOTIATING',
          currentOfferXof: amountXof,
          currentTurn: 'DRIVER',
          lastOfferBy: 'PASSENGER',
          lastOfferDriverId: targetDriverId || null,
          fuelPolicy,
          roundsUsed: nextRound,
          expiresAt: new Date(Date.now() + config.offerExpiryMinutes * 60000),
        },
        include: { offers: { orderBy: { createdAt: 'asc' } } },
      });
    });

    if (targetDriverId) {
      const d = await prisma.driver.findUnique({ where: { id: targetDriverId }, select: { deviceToken: true } });
      emitRentalSocket('DRIVER', targetDriverId, 'rental:updated', {
        requestId: request.id,
        code: request.code,
        status: updated.status,
        event: 'COUNTER',
        amountXof,
        title: `Contraproposta recebida (${request.code})`,
        summary: `Passageiro propôs ${amountXof.toLocaleString('pt-BR')} XOF.`,
        updatedAt: new Date().toISOString(),
      });
      pushToTokens(
        [d?.deviceToken],
        `Contraproposta recebida (${request.code})`,
        `Passageiro propôs ${amountXof.toLocaleString('pt-BR')} XOF.`,
        { type: 'RENTAL_UPDATE', rentalId: request.id, code: request.code, status: updated.status, event: 'COUNTER' }
      );
    }

    const [hydrated] = await hydrateRequests([updated], { role: 'PASSENGER', userId: passenger.id });
    return res.json({ success: true, item: hydrated });
  } catch (err) {
    console.error('[PAX_COUNTER_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao enviar contraproposta.' });
  }
}

export async function passengerAcceptOffer(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    await expireStaleRequests();
    const requestId = String(req.params.id || '');
    const offerId = req.body?.offerId && UUID_RE.test(String(req.body.offerId)) ? String(req.body.offerId) : null;
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });

    const request = await prisma.rentalRequest.findFirst({
      where: { id: requestId, passengerId: passenger.id },
      include: { offers: { orderBy: { createdAt: 'desc' } } },
    });
    if (!request || !['OPEN', 'NEGOTIATING'].includes(request.status)) {
      return res.status(400).json({ success: false, error: 'Pedido não está mais disponível.' });
    }

    const chosenOffer = offerId
      ? request.offers.find((o) => o.id === offerId && o.senderType === 'DRIVER')
      : request.offers.find((o) => o.senderType === 'DRIVER');
    if (!chosenOffer || !chosenOffer.driverId) {
      return res.status(400).json({ success: false, error: 'Nenhuma proposta de motorista encontrada para aceitar.' });
    }

    const finalPrice = chosenOffer.amountXof;
    const commissionAmount = Math.round((finalPrice * request.commissionPercent) / 100);
    const driverNetAmount = finalPrice - commissionAmount;

    const cfg = await prisma.rentalConfig.findUnique({ where: { id: RENTAL_CONFIG_ID } });
    const payExpiryMs = Math.max(15, Number(cfg?.paymentExpiryMinutes ?? 60)) * 60000;
    const payDeadline = new Date(Date.now() + payExpiryMs);
    const depositPct = Math.min(100, Math.max(10, Number(cfg?.depositPercent ?? 30)));

    const updated = await prisma.$transaction(async (tx) => {
      const claim = await tx.rentalRequest.updateMany({
        where: { id: request.id, status: { in: ['OPEN', 'NEGOTIATING'] } },
        data: {
          status: 'AWAITING_PAYMENT',
          paymentStatus: 'UNPAID',
          depositPercent: depositPct,
          paymentExpiresAt: payDeadline,
          expiresAt: payDeadline,
          acceptedDriverId: chosenOffer.driverId,
          acceptedVehicleId: chosenOffer.vehicleId || request.targetVehicleId || null,
          finalPriceXof: finalPrice,
          commissionAmountXof: commissionAmount,
          driverNetAmountXof: driverNetAmount,
          fuelPolicy: chosenOffer.fuelPolicy || request.fuelPolicy,
          acceptedAt: new Date(),
        },
      });
      if (claim.count === 0) return null;

      await tx.rentalOffer.update({ where: { id: chosenOffer.id }, data: { status: 'ACCEPTED' } });
      await tx.rentalOffer.updateMany({
        where: { requestId: request.id, id: { not: chosenOffer.id } },
        data: { status: 'SUPERSEDED' },
      });

      return tx.rentalRequest.findUnique({
        where: { id: request.id },
        include: { offers: { orderBy: { createdAt: 'asc' } } },
      });
    });

    if (!updated) return res.status(409).json({ success: false, error: 'Conflito ao aceitar oferta.' });

    const d = await prisma.driver.findUnique({ where: { id: chosenOffer.driverId }, select: { deviceToken: true } });
    emitRentalSocket('DRIVER', chosenOffer.driverId, 'rental:updated', {
      requestId: request.id,
      code: request.code,
      status: 'AWAITING_PAYMENT',
      event: 'AWAITING_PAYMENT',
      finalPriceXof: finalPrice,
      title: `Valor aceito! (${request.code})`,
      summary: `Acordo de ${finalPrice.toLocaleString('pt-BR')} XOF. Aguardando pagamento/garantia no app para liberar contatos.`,
      updatedAt: new Date().toISOString(),
    });
    emitSocket('admin_dashboard', 'rental:accepted', { requestId: request.id, code: request.code, status: 'AWAITING_PAYMENT', finalPriceXof: finalPrice });
    pushToTokens(
      [d?.deviceToken],
      `Valor aceito! (${request.code})`,
      `O passageiro aceitou ${finalPrice.toLocaleString('pt-BR')} XOF. Os contatos serão liberados após a confirmação financeira.`,
      { type: 'RENTAL_UPDATE', rentalId: request.id, code: request.code, status: 'AWAITING_PAYMENT', event: 'AWAITING_PAYMENT' }
    );

    const [hydrated] = await hydrateRequests([updated], { role: 'PASSENGER', userId: passenger.id });
    return res.json({ success: true, item: hydrated });
  } catch (err) {
    console.error('[PAX_ACCEPT_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao aceitar proposta.' });
  }
}

export async function passengerCancelRequest(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const reqRow = await prisma.rentalRequest.findFirst({ where: { id: requestId, passengerId: passenger.id } });
    if (!reqRow || ['COMPLETED', 'CANCELLED'].includes(reqRow.status)) {
      return res.status(400).json({ success: false, error: 'Pedido não pode ser cancelado.' });
    }
    if (['CONFIRMED', 'IN_PROGRESS', 'DISPUTED'].includes(reqRow.status)) {
      return res.status(400).json({
        success: false,
        error: 'Após a liberação dos contatos e garantia financeira, abra uma disputa para o suporte analisar o cancelamento.',
      });
    }
    if (reqRow.status === 'AWAITING_PAYMENT' && reqRow.paymentStatus === 'PENDING_PROVIDER') {
      return res.status(400).json({
        success: false,
        error: 'Existe uma cobrança Mobile Money pendente. Toque em verificar pagamento antes de cancelar.',
      });
    }
    await prisma.rentalRequest.update({
      where: { id: requestId },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: req.body?.reason ? String(req.body.reason).slice(0, 200) : 'Cancelado pelo passageiro',
      },
    });
    const driverIds = Array.from(new Set([reqRow.acceptedDriverId, reqRow.targetDriverId].filter(Boolean) as string[]));
    if (driverIds.length > 0) {
      const drivers = await prisma.driver.findMany({ where: { id: { in: driverIds } }, select: { id: true, deviceToken: true } });
      driverIds.forEach((drvId) => {
        emitRentalSocket('DRIVER', drvId, 'rental:updated', {
          requestId,
          code: reqRow.code,
          status: 'CANCELLED',
          event: 'CANCELLED',
          title: `Pedido cancelado (${reqRow.code})`,
          summary: 'O passageiro cancelou esta solicitação de aluguel.',
          updatedAt: new Date().toISOString(),
        });
      });
      pushToTokens(
        drivers.map((drv) => drv.deviceToken),
        `Pedido cancelado (${reqRow.code})`,
        'O passageiro cancelou esta solicitação de aluguel.',
        { type: 'RENTAL_UPDATE', rentalId: requestId, code: reqRow.code, status: 'CANCELLED', event: 'CANCELLED' }
      );
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('[PAX_CANCEL_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao cancelar pedido.' });
  }
}

// ---------- ADMIN ----------

function sanitizeRentalFreeText(raw: unknown, maxLen: number): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim().slice(0, maxLen);
  if (!trimmed) return null;
  return maskContactAttempts(trimmed).sanitized.trim().slice(0, maxLen) || null;
}
export async function adminOverview(_req: Request, res: Response): Promise<Response> {
  try {
    await expireStaleRequests();
    const config = await ensureRentalSeed();
    const [
      openCount,
      negCount,
      awaitingPaymentCount,
      confirmedCount,
      inProgressCount,
      disputedCount,
      acceptedCount,
      completedCount,
      cancelledCount,
      expiredCount,
      bypassCount,
      flaggedMessagesCount,
      pendingVehicles,
      approvedVehicles,
      rejectedVehicles,
      pausedVehicles,
      totalVehicles,
      catalogCount,
      escrowAgg,
      completedAgg,
      auditLogsCount,
    ] = await Promise.all([
      prisma.rentalRequest.count({ where: { status: 'OPEN' } }),
      prisma.rentalRequest.count({ where: { status: 'NEGOTIATING' } }),
      prisma.rentalRequest.count({ where: { status: 'AWAITING_PAYMENT' } }),
      prisma.rentalRequest.count({ where: { status: 'CONFIRMED' } }),
      prisma.rentalRequest.count({ where: { status: 'IN_PROGRESS' } }),
      prisma.rentalRequest.count({ where: { status: 'DISPUTED' } }),
      prisma.rentalRequest.count({ where: { status: 'ACCEPTED' } }),
      prisma.rentalRequest.count({ where: { status: 'COMPLETED' } }),
      prisma.rentalRequest.count({ where: { status: 'CANCELLED' } }),
      prisma.rentalRequest.count({ where: { status: 'EXPIRED' } }),
      prisma.rentalRequest.count({ where: { bypassReportCount: { gt: 0 } } }),
      prisma.rentalMessage.count({ where: { flaggedBypass: true } }),
      prisma.rentalVehicle.count({ where: { approvalStatus: 'PENDING' } }),
      prisma.rentalVehicle.count({ where: { approvalStatus: 'APPROVED' } }),
      prisma.rentalVehicle.count({ where: { approvalStatus: 'REJECTED' } }),
      prisma.rentalVehicle.count({ where: { isAvailable: false } }),
      prisma.rentalVehicle.count(),
      prisma.vehicleCatalogModel.count({ where: { isActive: true } }),
      prisma.rentalRequest.aggregate({
        where: { status: { in: ['CONFIRMED', 'IN_PROGRESS', 'DISPUTED'] } },
        _sum: { amountPaidXof: true, commissionHeldXof: true },
      }),
      prisma.rentalRequest.aggregate({
        where: { status: 'COMPLETED' },
        _sum: { finalPriceXof: true, commissionAmountXof: true },
      }),
      prisma.adminAuditLog.count({
        where: { targetType: { in: ['RENTAL_REQUEST', 'RENTAL_VEHICLE', 'RENTAL_CATALOG', 'RENTAL_CONFIG'] } },
      }),
    ]);
    return res.json({
      success: true,
      config,
      bodyStyles: BODY_STYLE_META,
      regions: REGIONS_LIST,
      stats: {
        openCount,
        negCount,
        awaitingPaymentCount,
        confirmedCount,
        inProgressCount,
        disputedCount,
        acceptedCount,
        completedCount,
        cancelledCount,
        expiredCount,
        bypassCount,
        flaggedMessagesCount,
        pendingVehicles,
        approvedVehicles,
        rejectedVehicles,
        pausedVehicles,
        totalVehicles,
        catalogCount,
        escrowHeldXof: Number(escrowAgg._sum.amountPaidXof || 0),
        commissionHeldXof: Number(escrowAgg._sum.commissionHeldXof || 0),
        completedGmvXof: Number(completedAgg._sum.finalPriceXof || 0),
        completedCommissionXof: Number(completedAgg._sum.commissionAmountXof || 0),
        auditLogsCount,
      },
    });
  } catch (err) {
    console.error('[ADM_RENTAL_OVERVIEW_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar resumo de aluguéis.' });
  }
}

export async function adminUpdateConfig(req: Request, res: Response): Promise<Response> {
  try {
    await ensureRentalSeed();
    const b = req.body || {};

    let safeCategoryPrices: Record<string, { bissauDailyPriceXof?: number; regionsDailyPriceXof?: number }> | undefined;
    if (b.categoryPricesJson !== undefined) {
      if (b.categoryPricesJson === null) {
        safeCategoryPrices = {};
      } else if (typeof b.categoryPricesJson === 'object' && !Array.isArray(b.categoryPricesJson)) {
        const cleaned: Record<string, { bissauDailyPriceXof?: number; regionsDailyPriceXof?: number }> = {};
        for (const key of Object.keys(b.categoryPricesJson)) {
          const upperKey = key.toUpperCase();
          if (!VALID_BODY_STYLES.has(upperKey)) continue;
          const entry = b.categoryPricesJson[key];
          if (!entry || typeof entry !== 'object') continue;
          const bPrice = Number(entry.bissauDailyPriceXof);
          const rPrice = Number(entry.regionsDailyPriceXof);
          const outEntry: { bissauDailyPriceXof?: number; regionsDailyPriceXof?: number } = {};
          if (Number.isFinite(bPrice) && bPrice >= 5000) outEntry.bissauDailyPriceXof = roundTo500(bPrice);
          if (Number.isFinite(rPrice) && rPrice >= 5000) outEntry.regionsDailyPriceXof = roundTo500(rPrice);
          if (Object.keys(outEntry).length > 0) cleaned[upperKey] = outEntry;
        }
        safeCategoryPrices = cleaned;
      }
    }

    const updated = await prisma.rentalConfig.update({
      where: { id: RENTAL_CONFIG_ID },
      data: {
        ...(b.bissauDailyPriceXof !== undefined ? { bissauDailyPriceXof: Math.max(5000, roundTo500(Number(b.bissauDailyPriceXof))) } : {}),
        ...(b.regionsDailyPriceXof !== undefined ? { regionsDailyPriceXof: Math.max(5000, roundTo500(Number(b.regionsDailyPriceXof))) } : {}),
        ...(b.minOfferPercent !== undefined ? { minOfferPercent: Math.min(Math.max(Number(b.minOfferPercent), 40), 100) } : {}),
        ...(b.maxOfferPercent !== undefined ? { maxOfferPercent: Math.min(Math.max(Number(b.maxOfferPercent), 100), 300) } : {}),
        ...(b.commissionPercent !== undefined ? { commissionPercent: Math.min(Math.max(Number(b.commissionPercent), 0), 40) } : {}),
        ...(b.maxNegotiationRounds !== undefined ? { maxNegotiationRounds: Math.min(Math.max(Number(b.maxNegotiationRounds), 1), 6) } : {}),
        ...(b.offerExpiryMinutes !== undefined ? { offerExpiryMinutes: Math.min(Math.max(Number(b.offerExpiryMinutes), 10), 1440) } : {}),
        ...(b.defaultFuelPolicy && ['CLIENT', 'INCLUDED'].includes(String(b.defaultFuelPolicy).toUpperCase())
          ? { defaultFuelPolicy: String(b.defaultFuelPolicy).toUpperCase() }
          : {}),
        ...(typeof b.allowCustomCategoryPrice === 'boolean' ? { allowCustomCategoryPrice: b.allowCustomCategoryPrice } : {}),
        ...(b.depositPercent !== undefined ? { depositPercent: Math.min(Math.max(Math.round(Number(b.depositPercent)), 10), 100) } : {}),
        ...(b.paymentExpiryMinutes !== undefined ? { paymentExpiryMinutes: Math.min(Math.max(Math.round(Number(b.paymentExpiryMinutes)), 15), 1440) } : {}),
        ...(typeof b.allowCashWithWalletHold === 'boolean' ? { allowCashWithWalletHold: b.allowCashWithWalletHold } : {}),
        ...(safeCategoryPrices !== undefined ? { categoryPricesJson: safeCategoryPrices } : {}),
      },
    });
    await logRentalAdminAudit(req, 'RENTAL_CONFIG_UPDATE', 'RENTAL_CONFIG', RENTAL_CONFIG_ID, {
      bissauDailyPriceXof: updated.bissauDailyPriceXof,
      regionsDailyPriceXof: updated.regionsDailyPriceXof,
      commissionPercent: updated.commissionPercent,
      depositPercent: updated.depositPercent,
      allowCustomCategoryPrice: updated.allowCustomCategoryPrice,
      allowCashWithWalletHold: updated.allowCashWithWalletHold,
      categoryOverrides: safeCategoryPrices ? Object.keys(safeCategoryPrices) : undefined,
    });
    return res.json({ success: true, config: updated });
  } catch (err) {
    console.error('[ADM_RENTAL_CFG_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao salvar regras de aluguel.' });
  }
}

export async function adminListCatalog(_req: Request, res: Response): Promise<Response> {
  try {
    await ensureRentalSeed();
    const items = await prisma.vehicleCatalogModel.findMany({
      orderBy: [{ sortOrder: 'asc' }, { brand: 'asc' }, { model: 'asc' }],
    });
    return res.json({ success: true, items, bodyStyles: BODY_STYLE_META });
  } catch (err) {
    console.error('[ADM_CATALOG_LIST_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao listar catálogo.' });
  }
}

export async function adminCreateCatalogModel(req: Request, res: Response): Promise<Response> {
  try {
    const { brand, model, bodyStyle, defaultSeats, defaultAirConditioned, sortOrder } = req.body || {};
    const cleanBrand = String(brand || '').trim().slice(0, 50);
    const cleanModel = String(model || '').trim().slice(0, 80);
    if (!cleanBrand || !cleanModel) {
      return res.status(400).json({ success: false, error: 'Informe marca e modelo.' });
    }
    const normBody = normalizeBodyStyle(bodyStyle);
    const item = await prisma.vehicleCatalogModel.create({
      data: {
        brand: cleanBrand,
        model: cleanModel,
        bodyStyle: normBody,
        legacyVehicleType: legacyTypeForBody(normBody),
        defaultSeats: Math.min(Math.max(Number(defaultSeats || defaultSeatsForBody(normBody)), 1), 60),
        defaultAirConditioned: Boolean(defaultAirConditioned),
        sortOrder: Number(sortOrder || 100),
        isActive: true,
      },
    });
    await logRentalAdminAudit(req, 'RENTAL_CATALOG_CREATE', 'RENTAL_CATALOG', item.id, {
      brand: item.brand,
      model: item.model,
      bodyStyle: item.bodyStyle,
    });
    return res.status(201).json({ success: true, item });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return res.status(409).json({ success: false, error: 'Este modelo já existe no catálogo.' });
    }
    return res.status(500).json({ success: false, error: 'Erro ao criar modelo no catálogo.' });
  }
}

export async function adminUpdateCatalogModel(req: Request, res: Response): Promise<Response> {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
    const b = req.body || {};
    const normBody = b.bodyStyle ? normalizeBodyStyle(b.bodyStyle) : undefined;
    const item = await prisma.vehicleCatalogModel.update({
      where: { id },
      data: {
        ...(b.brand ? { brand: String(b.brand).trim().slice(0, 50) } : {}),
        ...(b.model ? { model: String(b.model).trim().slice(0, 80) } : {}),
        ...(normBody ? { bodyStyle: normBody, legacyVehicleType: legacyTypeForBody(normBody) } : {}),
        ...(b.defaultSeats !== undefined ? { defaultSeats: Math.min(Math.max(Number(b.defaultSeats) || 4, 1), 60) } : {}),
        ...(typeof b.defaultAirConditioned === 'boolean' ? { defaultAirConditioned: b.defaultAirConditioned } : {}),
        ...(b.sortOrder !== undefined && Number.isFinite(Number(b.sortOrder))
          ? { sortOrder: Math.min(Math.max(Math.round(Number(b.sortOrder)), 0), 9999) }
          : {}),
        ...(typeof b.isActive === 'boolean' ? { isActive: b.isActive } : {}),
      },
    });
    await logRentalAdminAudit(req, 'RENTAL_CATALOG_UPDATE', 'RENTAL_CATALOG', item.id, {
      brand: item.brand,
      model: item.model,
      bodyStyle: item.bodyStyle,
      isActive: item.isActive,
      sortOrder: item.sortOrder,
    });
    return res.json({ success: true, item });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return res.status(409).json({ success: false, error: 'Já existe um modelo com esta marca e nome.' });
    }
    if (err?.code === 'P2025') {
      return res.status(404).json({ success: false, error: 'Modelo não encontrado.' });
    }
    return res.status(500).json({ success: false, error: 'Erro ao atualizar modelo.' });
  }
}

export async function adminDeleteCatalogModel(req: Request, res: Response): Promise<Response> {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
    const removed = await prisma.vehicleCatalogModel.delete({ where: { id } });
    await logRentalAdminAudit(req, 'RENTAL_CATALOG_DELETE', 'RENTAL_CATALOG', id, {
      brand: removed.brand,
      model: removed.model,
    });
    return res.json({ success: true });
  } catch (err: any) {
    if (err?.code === 'P2025') {
      return res.status(404).json({ success: false, error: 'Modelo não encontrado.' });
    }
    return res.status(500).json({ success: false, error: 'Erro ao excluir modelo.' });
  }
}

export async function adminListVehicles(_req: Request, res: Response): Promise<Response> {
  try {
    const items = await prisma.rentalVehicle.findMany({
      include: {
        driver: {
          select: { id: true, fullName: true, phone: true, status: true, ratingAverage: true },
        },
      },
      orderBy: [{ approvalStatus: 'asc' }, { createdAt: 'desc' }],
      take: 150,
    });
    return res.json({ success: true, items });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Erro ao listar frota de aluguel.' });
  }
}

export async function adminUpdateVehicleStatus(req: Request, res: Response): Promise<Response> {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
    const approvalStatus = String(req.body?.approvalStatus || '').toUpperCase();
    const reason = String(req.body?.reason || '').trim().slice(0, 240);
    if (!['APPROVED', 'REJECTED', 'PENDING'].includes(approvalStatus)) {
      return res.status(400).json({ success: false, error: 'Status inválido.' });
    }
    const item = await prisma.rentalVehicle.update({
      where: { id },
      data: { approvalStatus },
      include: { driver: { select: { id: true, deviceToken: true } } },
    });
    if (approvalStatus === 'APPROVED') {
      pushToTokens(
        [item.driver?.deviceToken],
        'Veículo aprovado para Aluguel!',
        `${item.brand} ${item.model} (${item.plate}) já está visível para passageiros.`,
        { type: 'RENTAL_UPDATE', event: 'VEHICLE_APPROVED' }
      );
    } else if (approvalStatus === 'REJECTED') {
      pushToTokens(
        [item.driver?.deviceToken],
        'Veículo precisa de ajuste no Aluguel',
        `${item.brand} ${item.model} (${item.plate}) foi recusado${reason ? `: ${reason}` : '. Revise os dados no app.'}`,
        { type: 'RENTAL_UPDATE', event: 'VEHICLE_REJECTED' }
      );
    } else if (approvalStatus === 'PENDING') {
      pushToTokens(
        [item.driver?.deviceToken],
        'Veículo voltou para análise',
        `${item.brand} ${item.model} (${item.plate}) está novamente em revisão pela equipe.`,
        { type: 'RENTAL_UPDATE', event: 'VEHICLE_PENDING' }
      );
    }
    emitRentalSocket('DRIVER', item.driverId, 'rental:updated', {
      event: 'VEHICLE_STATUS',
      vehicleId: item.id,
      approvalStatus,
      updatedAt: new Date().toISOString(),
    });
    await logRentalAdminAudit(req, 'RENTAL_VEHICLE_STATUS', 'RENTAL_VEHICLE', item.id, {
      plate: item.plate,
      approvalStatus,
      reason: reason || undefined,
    });
    return res.json({ success: true, item });
  } catch (err: any) {
    if (err?.code === 'P2025') {
      return res.status(404).json({ success: false, error: 'Veículo não encontrado.' });
    }
    return res.status(500).json({ success: false, error: 'Erro ao atualizar status do veículo.' });
  }
}

export async function adminListRequests(_req: Request, res: Response): Promise<Response> {
  try {
    await expireStaleRequests();
    const [recentRows, alertRows] = await Promise.all([
      prisma.rentalRequest.findMany({
        include: { offers: { orderBy: { createdAt: 'asc' } } },
        orderBy: { createdAt: 'desc' },
        take: 150,
      }),
      prisma.rentalRequest.findMany({
        where: { OR: [{ status: 'DISPUTED' }, { bypassReportCount: { gt: 0 } }] },
        include: { offers: { orderBy: { createdAt: 'asc' } } },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);
    const mergedMap = new Map<string, any>();
    for (const row of [...alertRows, ...recentRows]) {
      if (!mergedMap.has(row.id)) mergedMap.set(row.id, row);
    }
    const rows = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const items = await hydrateRequests(rows, { role: 'ADMIN' });
    return res.json({ success: true, items });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Erro ao listar pedidos de aluguel.' });
  }
}
async function logRentalAdminAudit(
  req: any,
  action: string,
  targetType: 'RENTAL_REQUEST' | 'RENTAL_VEHICLE' | 'RENTAL_CATALOG' | 'RENTAL_CONFIG',
  targetId: string | null,
  payload?: Record<string, any>
) {
  try {
    const adminId = String(req?.user?.id || '');
    if (!UUID_RE.test(adminId)) return;
    const ipHeader = req?.headers?.['x-forwarded-for'];
    const ipAddress =
      (typeof ipHeader === 'string'
        ? ipHeader.split(',')[0]?.trim()
        : Array.isArray(ipHeader)
        ? String(ipHeader[0] || '').trim()
        : '') ||
      req?.ip ||
      null;
    await prisma.adminAuditLog.create({
      data: {
        adminId,
        action: action.slice(0, 100),
        targetType: targetType.slice(0, 50),
        targetId: targetId ? String(targetId).slice(0, 100) : null,
        ipAddress: ipAddress ? String(ipAddress).slice(0, 45) : null,
        payload: payload && Object.keys(payload).length > 0 ? payload : undefined,
      },
    });
  } catch (err) {
    console.warn('[RENTAL_AUDIT_LOG_SKIP]', err);
  }
}

export async function adminUpdateVehicle(req: any, res: Response): Promise<Response> {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
    const b = req.body || {};
    const data: Record<string, any> = {};

    if (b.brand !== undefined && String(b.brand).trim()) data.brand = String(b.brand).trim().slice(0, 50);
    if (b.model !== undefined && String(b.model).trim()) data.model = String(b.model).trim().slice(0, 80);
    if (b.plate !== undefined && String(b.plate).trim()) data.plate = String(b.plate).trim().toUpperCase().slice(0, 20);
    if (b.color !== undefined && String(b.color).trim()) data.color = String(b.color).trim().slice(0, 30);
    if (b.year !== undefined) {
      if (b.year === null || b.year === '') {
        data.year = null;
      } else {
        const y = Math.round(Number(b.year));
        if (Number.isFinite(y) && y >= 1980 && y <= 2035) data.year = y;
      }
    }
    if (b.bodyStyle !== undefined) {
      const normBody = normalizeBodyStyle(b.bodyStyle);
      data.bodyStyle = normBody;
      data.category = legacyTypeForBody(normBody, b.category);
    }
    if (b.seats !== undefined && Number.isFinite(Number(b.seats))) {
      data.seats = Math.min(Math.max(Math.round(Number(b.seats)), 1), 60);
    }
    if (typeof b.hasAirConditioning === 'boolean') data.hasAirConditioning = b.hasAirConditioning;
    if (typeof b.withDriver === 'boolean') data.withDriver = b.withDriver;
    if (typeof b.isAvailable === 'boolean') data.isAvailable = b.isAvailable;
    if (b.rentalScope && ['BISSAU', 'REGIONS', 'BOTH'].includes(String(b.rentalScope).toUpperCase())) {
      data.rentalScope = String(b.rentalScope).toUpperCase();
    }
    if (b.fuelPolicy && ['CLIENT', 'INCLUDED'].includes(String(b.fuelPolicy).toUpperCase())) {
      data.fuelPolicy = String(b.fuelPolicy).toUpperCase();
    }
    if (b.approvalStatus && ['APPROVED', 'REJECTED', 'PENDING'].includes(String(b.approvalStatus).toUpperCase())) {
      data.approvalStatus = String(b.approvalStatus).toUpperCase();
    }
    if (b.customBissauPrice !== undefined) {
      const num = Number(b.customBissauPrice);
      data.customBissauPrice =
        b.customBissauPrice === null || b.customBissauPrice === '' || !Number.isFinite(num) || num <= 0
          ? null
          : Math.max(5000, roundTo500(num));
    }
    if (b.customRegionsPrice !== undefined) {
      const num = Number(b.customRegionsPrice);
      data.customRegionsPrice =
        b.customRegionsPrice === null || b.customRegionsPrice === '' || !Number.isFinite(num) || num <= 0
          ? null
          : Math.max(5000, roundTo500(num));
    }
    if (b.notes !== undefined) {
      const cleanNotes = String(b.notes || '').trim().slice(0, 300);
      data.notes = cleanNotes || null;
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({ success: false, error: 'Nenhuma alteração informada.' });
    }

    const item = await prisma.rentalVehicle.update({
      where: { id },
      data,
      include: { driver: { select: { id: true, fullName: true, phone: true, status: true, ratingAverage: true, deviceToken: true } } },
    });

    if (typeof b.isAvailable === 'boolean') {
      pushToTokens(
        [item.driver?.deviceToken],
        b.isAvailable ? 'Veículo reativado na vitrine' : 'Veículo pausado na vitrine',
        `${item.brand} ${item.model} (${item.plate}) foi ${b.isAvailable ? 'liberado' : 'pausado'} pela equipe Nô Bai 245.`,
        { type: 'RENTAL_UPDATE', event: b.isAvailable ? 'VEHICLE_RESUMED' : 'VEHICLE_PAUSED' }
      );
    }

    emitRentalSocket('DRIVER', item.driverId, 'rental:updated', {
      event: 'VEHICLE_UPDATED',
      vehicleId: item.id,
      updatedAt: new Date().toISOString(),
    });
    await logRentalAdminAudit(req, 'RENTAL_VEHICLE_UPDATE', 'RENTAL_VEHICLE', item.id, {
      plate: item.plate,
      fields: Object.keys(data),
    });

    const safeDriver = item.driver
      ? {
          id: item.driver.id,
          fullName: item.driver.fullName,
          phone: item.driver.phone,
          status: item.driver.status,
          ratingAverage: item.driver.ratingAverage,
        }
      : null;

    return res.json({ success: true, item: { ...item, driver: safeDriver } });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return res.status(409).json({ success: false, error: 'Já existe outro veículo com esta matrícula.' });
    }
    if (err?.code === 'P2025') {
      return res.status(404).json({ success: false, error: 'Veículo não encontrado.' });
    }
    console.error('[ADM_RENTAL_VEH_UPD_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao atualizar veículo.' });
  }
}

export async function adminDeleteVehicle(req: any, res: Response): Promise<Response> {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });

    const activeRefs = await prisma.rentalRequest.count({
      where: {
        status: { in: ['OPEN', 'NEGOTIATING', 'AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'DISPUTED'] },
        OR: [{ acceptedVehicleId: id }, { targetVehicleId: id }],
      },
    });
    if (activeRefs > 0) {
      return res.status(409).json({
        success: false,
        error: `Não é possível excluir: há ${activeRefs} pedido(s) ativo(s) vinculado(s) a este veículo. Pause ou recuse o veículo primeiro.`,
      });
    }

    const removed = await prisma.rentalVehicle.delete({
      where: { id },
      include: { driver: { select: { id: true, deviceToken: true } } },
    });
    pushToTokens(
      [removed.driver?.deviceToken],
      'Veículo removido da frota de Aluguel',
      `${removed.brand} ${removed.model} (${removed.plate}) foi removido pela administração.`,
      { type: 'RENTAL_UPDATE', event: 'VEHICLE_DELETED' }
    );
    await logRentalAdminAudit(req, 'RENTAL_VEHICLE_DELETE', 'RENTAL_VEHICLE', id, {
      plate: removed.plate,
      brand: removed.brand,
      model: removed.model,
      driverId: removed.driverId,
    });
    return res.json({ success: true });
  } catch (err: any) {
    if (err?.code === 'P2025') {
      return res.status(404).json({ success: false, error: 'Veículo não encontrado.' });
    }
    console.error('[ADM_RENTAL_VEH_DEL_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao excluir veículo.' });
  }
}

export async function adminExtendRequest(req: any, res: Response): Promise<Response> {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const rawMin = Number(req.body?.extendMinutes ?? 120);
    const extendMinutes = Math.min(Math.max(Number.isFinite(rawMin) ? Math.round(rawMin) : 120, 15), 10080);
    const reopen = Boolean(req.body?.reopen);
    const note = String(req.body?.note || '').trim().slice(0, 240);

    const row = await prisma.rentalRequest.findUnique({ where: { id } });
    if (!row) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });

    const nowMs = Date.now();
    let updated: any;
    let action = 'RENTAL_REQUEST_EXTEND';
    let targetField = 'expiresAt';

    if (row.status === 'EXPIRED' && reopen) {
      const nextExp = new Date(nowMs + extendMinutes * 60_000);
      updated = await prisma.rentalRequest.update({
        where: { id: row.id },
        data: { status: 'OPEN', expiresAt: nextExp },
      });
      action = 'RENTAL_REQUEST_REOPEN';
    } else if (['OPEN', 'NEGOTIATING'].includes(row.status)) {
      const baseMs = Math.max(nowMs, new Date(row.expiresAt).getTime());
      updated = await prisma.rentalRequest.update({
        where: { id: row.id },
        data: { expiresAt: new Date(baseMs + extendMinutes * 60_000) },
      });
    } else if (row.status === 'AWAITING_PAYMENT') {
      const baseMs = Math.max(nowMs, row.paymentExpiresAt ? new Date(row.paymentExpiresAt).getTime() : nowMs);
      updated = await prisma.rentalRequest.update({
        where: { id: row.id },
        data: { paymentExpiresAt: new Date(baseMs + extendMinutes * 60_000) },
      });
      targetField = 'paymentExpiresAt';
    } else {
      return res.status(400).json({
        success: false,
        error: 'A prorrogação só se aplica a pedidos Abertos, em Negociação, Aguardando Garantia ou Expirados (com reabertura).',
      });
    }

    const msgSummary =
      action === 'RENTAL_REQUEST_REOPEN'
        ? `Pedido reaberto por mais ${extendMinutes} min pela equipe.`
        : `Prazo prorrogado em +${extendMinutes} min pela equipe.`;

    emitRentalSocket('PASSENGER', row.passengerId, 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: updated.status,
      event: action === 'RENTAL_REQUEST_REOPEN' ? 'REOPENED' : 'EXTENDED',
      title: `Prazo atualizado (${row.code})`,
      summary: msgSummary,
      updatedAt: new Date().toISOString(),
    });
    const notifyDriverId = row.acceptedDriverId || row.targetDriverId;
    if (notifyDriverId) {
      emitRentalSocket('DRIVER', notifyDriverId, 'rental:updated', {
        requestId: row.id,
        code: row.code,
        status: updated.status,
        event: action === 'RENTAL_REQUEST_REOPEN' ? 'REOPENED' : 'EXTENDED',
        title: `Prazo atualizado (${row.code})`,
        summary: msgSummary,
        updatedAt: new Date().toISOString(),
      });
    }
    emitSocket('admin_dashboard', 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: updated.status,
      event: 'EXTENDED',
    });

    await logRentalAdminAudit(req, action, 'RENTAL_REQUEST', row.id, {
      code: row.code,
      extendMinutes,
      targetField,
      note: note || undefined,
    });

    return res.json({
      success: true,
      status: updated.status,
      expiresAt: updated.expiresAt,
      paymentExpiresAt: updated.paymentExpiresAt,
    });
  } catch (err) {
    console.error('[ADM_RENTAL_EXTEND_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao prorrogar prazo do pedido.' });
  }
}

export async function adminResetPickupPin(req: any, res: Response): Promise<Response> {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const note = String(req.body?.note || '').trim().slice(0, 240);

    const row = await prisma.rentalRequest.findUnique({ where: { id } });
    if (!row) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    if (row.status !== 'CONFIRMED' || row.pickupPinVerifiedAt) {
      return res.status(400).json({
        success: false,
        error: 'O reset de PIN só está disponível para reservas Confirmadas cuja retirada ainda não foi validada.',
      });
    }

    const { pin, hash } = generatePickupPin(row.id);
    await prisma.rentalRequest.update({
      where: { id: row.id },
      data: {
        pickupPinHash: hash,
        pickupPinPlain: pin,
        pickupPinAttempts: 0,
      },
    });

    // O PIN nunca e retornado ao admin nem gravado no log de auditoria.
    emitRentalSocket('PASSENGER', row.passengerId, 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: 'CONFIRMED',
      event: 'PIN_RESET',
      title: `Novo PIN de retirada (${row.code})`,
      summary: 'A equipe emitiu um novo PIN de segurança. Confira no detalhe da sua reserva.',
      updatedAt: new Date().toISOString(),
    });
    if (row.acceptedDriverId) {
      emitRentalSocket('DRIVER', row.acceptedDriverId, 'rental:updated', {
        requestId: row.id,
        code: row.code,
        status: 'CONFIRMED',
        event: 'PIN_RESET',
        title: `Tentativas de PIN desbloqueadas (${row.code})`,
        summary: 'Um novo PIN foi enviado ao passageiro. Peça o código atualizado no encontro.',
        updatedAt: new Date().toISOString(),
      });
    }
    emitSocket('admin_dashboard', 'rental:updated', {
      requestId: row.id,
      code: row.code,
      event: 'PIN_RESET',
    });

    await logRentalAdminAudit(req, 'RENTAL_PIN_RESET', 'RENTAL_REQUEST', row.id, {
      code: row.code,
      previousAttempts: row.pickupPinAttempts,
      note: note || undefined,
    });

    return res.json({
      success: true,
      message: 'Novo PIN gerado e enviado apenas ao app do passageiro. Tentativas zeradas.',
    });
  } catch (err) {
    console.error('[ADM_RENTAL_PIN_RESET_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao regenerar PIN de retirada.' });
  }
}

export async function adminCancelRequest(req: any, res: Response): Promise<Response> {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const reason = String(req.body?.reason || '').trim().slice(0, 240);

    const row = await prisma.rentalRequest.findUnique({ where: { id } });
    if (!row) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });

    const preEscrowStatuses = ['OPEN', 'NEGOTIATING', 'AWAITING_PAYMENT', 'EXPIRED'];
    if (
      !preEscrowStatuses.includes(row.status) ||
      Number(row.amountPaidXof || 0) > 0 ||
      Number(row.commissionHeldXof || 0) > 0
    ) {
      return res.status(400).json({
        success: false,
        error: 'Este pedido já possui valor retido ou confirmação. Use "Resolver Disputa / Intervir" para estornar com segurança.',
      });
    }

    const claim = await prisma.rentalRequest.updateMany({
      where: {
        id: row.id,
        status: { in: preEscrowStatuses },
        amountPaidXof: 0,
        commissionHeldXof: 0,
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: reason || 'Cancelado pela administração',
      },
    });
    if (claim.count === 0) {
      return res.status(409).json({ success: false, error: 'O status do pedido mudou. Atualize a tela e tente novamente.' });
    }

    const summary = reason ? `Cancelado pelo suporte: ${reason}` : 'Pedido cancelado pela equipe Nô Bai 245.';
    emitRentalSocket('PASSENGER', row.passengerId, 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: 'CANCELLED',
      event: 'CANCELLED',
      title: `Pedido cancelado (${row.code})`,
      summary,
      updatedAt: new Date().toISOString(),
    });
    const notifyDriverId = row.acceptedDriverId || row.targetDriverId;
    if (notifyDriverId) {
      emitRentalSocket('DRIVER', notifyDriverId, 'rental:updated', {
        requestId: row.id,
        code: row.code,
        status: 'CANCELLED',
        event: 'CANCELLED',
        title: `Pedido cancelado (${row.code})`,
        summary,
        updatedAt: new Date().toISOString(),
      });
      const drv = await prisma.driver.findUnique({ where: { id: notifyDriverId }, select: { deviceToken: true } });
      pushToTokens([drv?.deviceToken], `Pedido cancelado (${row.code})`, summary, {
        type: 'RENTAL_UPDATE',
        rentalId: row.id,
        code: row.code,
        status: 'CANCELLED',
        event: 'CANCELLED',
      });
    }
    emitSocket('admin_dashboard', 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: 'CANCELLED',
      event: 'CANCELLED',
    });

    await logRentalAdminAudit(req, 'RENTAL_REQUEST_CANCEL', 'RENTAL_REQUEST', row.id, {
      code: row.code,
      previousStatus: row.status,
      reason: reason || undefined,
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('[ADM_RENTAL_CANCEL_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao cancelar pedido.' });
  }
}

export async function adminListRentalAuditLogs(req: Request, res: Response): Promise<Response> {
  try {
    const rawTake = Number(req.query?.take || 100);
    const take = Math.min(Math.max(Number.isFinite(rawTake) ? Math.round(rawTake) : 100, 1), 200);
    const items = await prisma.adminAuditLog.findMany({
      where: {
        targetType: { in: ['RENTAL_REQUEST', 'RENTAL_VEHICLE', 'RENTAL_CATALOG', 'RENTAL_CONFIG'] },
      },
      include: {
        admin: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
    return res.json({ success: true, items });
  } catch (err) {
    console.error('[ADM_RENTAL_AUDIT_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar histórico de auditoria.' });
  }
}