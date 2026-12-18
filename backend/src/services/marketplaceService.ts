import crypto from 'crypto';
import { Prisma, StoreOrderStatus, MobileMoneyProvider } from '@prisma/client';
import { prisma } from '../config/prisma';
import { formatPhoneNumber, chargePassengerMobileMoney, refundPassengerMobileMoney } from './mobileMoneyService';

let ioInstance: any = null;
let slaWatcherStarted = false;

export function setMarketplaceSocketServer(io: any) {
  ioInstance = io;
  startSlaTimeoutWatcher();
}

function emitRealtime(event: string, payload: any) {
  if (!ioInstance) return;
  try {
    ioInstance.emit(event, payload);
  } catch {}
}

export interface StoreDeletedRecord {
  deletedAt: string;
  deletedBy?: string;
  originalName: string;
  reason: string;
}

export interface StoreOperationalConfig {
  weeklyHours?: StoreWeeklyHours;
  pausedUntil?: string | null;
  freeDeliveryMinXof?: number | null;
  slaMinutes?: number;
  schedule?: Record<string, { open: string; close: string; enabled: boolean }>;
  deletedRecord?: StoreDeletedRecord | null;
}

export function normalizeStoreName(name: string): string {
  return String(name || '')
    .replace(/^\[ENCERRADA\]\s*/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export async function assertUniqueStoreName(name: string, excludeStoreId?: string): Promise<void> {
  const targetNorm = normalizeStoreName(name);
  if (!targetNorm) {
    throw new Error('Informe um nome válido para a loja.');
  }
  const targetSlug = slugifyText(name.replace(/^\[ENCERRADA\]\s*/i, '').trim());
  const allStores = await prisma.store.findMany({
    select: { id: true, name: true, slug: true },
  });
  const conflict = allStores.find((s) => {
    if (excludeStoreId && s.id === excludeStoreId) return false;
    return normalizeStoreName(s.name) === targetNorm || (targetSlug && s.slug === targetSlug);
  });
  if (conflict) {
    throw new Error('Já existe uma loja cadastrada com este nome no Nô Bai 245. Escolha um nome diferente.');
  }
}

export interface ProductRichMetadata {
  addons: Array<{ name: string; priceXof: number }>;
  gallery: string[];
  pharmacy?: {
    requiresPrescription: boolean;
    activeIngredient?: string;
    dosage?: string;
    presentation?: string;
    laboratory?: string;
  };
  electronics?: {
    condition: 'NEW' | 'REFURBISHED';
    warrantyLabel?: string;
    voltage?: string;
    specs?: string;
  };
  fashion?: {
    sizes: string[];
    colors: string[];
    sizeGuide?: string;
    exchangeDays?: number;
  };
  grocery?: {
    unitLabel?: string;
  };
}

export function parseProductRichMetadata(optionsJson: any): ProductRichMetadata {
  const empty: ProductRichMetadata = { addons: [], gallery: [] };
  if (!optionsJson) return empty;
  try {
    const parsed = typeof optionsJson === 'string' ? JSON.parse(optionsJson) : optionsJson;
    if (Array.isArray(parsed)) {
      return {
        addons: parsed
          .filter((x) => x && x.name)
          .map((x) => ({ name: String(x.name), priceXof: Number(x.priceXof) || 0 })),
        gallery: [],
      };
    }
    if (parsed && typeof parsed === 'object') {
      return {
        addons: Array.isArray(parsed.addons)
          ? parsed.addons
              .filter((x: any) => x && x.name)
              .map((x: any) => ({ name: String(x.name), priceXof: Number(x.priceXof) || 0 }))
          : [],
        gallery: Array.isArray(parsed.gallery) ? parsed.gallery.filter((u: any) => typeof u === 'string' && u.trim()) : [],
        pharmacy: parsed.pharmacy
          ? {
              requiresPrescription: Boolean(parsed.pharmacy.requiresPrescription),
              activeIngredient: parsed.pharmacy.activeIngredient || undefined,
              dosage: parsed.pharmacy.dosage || undefined,
              presentation: parsed.pharmacy.presentation || undefined,
              laboratory: parsed.pharmacy.laboratory || undefined,
            }
          : undefined,
        electronics: parsed.electronics
          ? {
              condition: parsed.electronics.condition === 'REFURBISHED' ? 'REFURBISHED' : 'NEW',
              warrantyLabel: parsed.electronics.warrantyLabel || undefined,
              voltage: parsed.electronics.voltage || undefined,
              specs: parsed.electronics.specs || undefined,
            }
          : undefined,
        fashion: parsed.fashion
          ? {
              sizes: Array.isArray(parsed.fashion.sizes) ? parsed.fashion.sizes.filter(Boolean) : [],
              colors: Array.isArray(parsed.fashion.colors) ? parsed.fashion.colors.filter(Boolean) : [],
              sizeGuide: parsed.fashion.sizeGuide || undefined,
              exchangeDays: parsed.fashion.exchangeDays ? Number(parsed.fashion.exchangeDays) : undefined,
            }
          : undefined,
        grocery: parsed.grocery
          ? {
              unitLabel: parsed.grocery.unitLabel || undefined,
            }
          : undefined,
      };
    }
    return empty;
  } catch {
    return empty;
  }
}

export interface StoreDayHours {
  closed?: boolean;
  open: string;
  close: string;
}

export interface StoreWeeklyHours {
  enabled: boolean;
  days: Record<string, StoreDayHours>;
}

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const WEEKDAY_SHORT_PT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WEEKDAY_MAP_EN: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function normalizeWeeklyHours(raw: any): StoreWeeklyHours | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const srcDays = raw.days && typeof raw.days === 'object' ? raw.days : {};
  const days: Record<string, StoreDayHours> = {};
  for (let i = 0; i < 7; i++) {
    const key = String(i);
    const d = srcDays[key];
    const open = typeof d?.open === 'string' && HHMM_REGEX.test(d.open.trim()) ? d.open.trim() : '08:00';
    const close = typeof d?.close === 'string' && HHMM_REGEX.test(d.close.trim()) ? d.close.trim() : '22:00';
    days[key] = {
      closed: Boolean(d?.closed),
      open,
      close,
    };
  }
  return {
    enabled: Boolean(raw.enabled),
    days,
  };
}

export function computeStoreScheduleStatus(weeklyHours?: StoreWeeklyHours): {
  hasSchedule: boolean;
  isWithinSchedule: boolean;
  todayHoursLabel: string;
  nextOpenLabel: string | null;
} {
  if (!weeklyHours || !weeklyHours.enabled) {
    return {
      hasSchedule: false,
      isWithinSchedule: true,
      todayHoursLabel: 'Horário flexível',
      nextOpenLabel: null,
    };
  }

  let dayIdx = new Date().getUTCDay();
  let nowMin = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Bissau',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const wd = parts.find((p) => p.type === 'weekday')?.value || '';
    const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
    const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    if (wd in WEEKDAY_MAP_EN) dayIdx = WEEKDAY_MAP_EN[wd];
    nowMin = hh * 60 + mm;
  } catch {
    // Fallback UTC (Guiné-Bissau é GMT+0 o ano inteiro)
  }

  const today = weeklyHours.days[String(dayIdx)];
  const prev = weeklyHours.days[String((dayIdx + 6) % 7)];
  const todayHoursLabel = !today || today.closed ? 'Fechado hoje' : `Hoje ${today.open}–${today.close}`;

  let isOpenNow = false;
  if (prev && !prev.closed) {
    const prevOpen = hhmmToMinutes(prev.open);
    const prevClose = hhmmToMinutes(prev.close);
    if (prevClose <= prevOpen && nowMin < prevClose) {
      isOpenNow = true;
    }
  }
  if (!isOpenNow && today && !today.closed) {
    const tOpen = hhmmToMinutes(today.open);
    const tClose = hhmmToMinutes(today.close);
    if (tClose > tOpen) {
      isOpenNow = nowMin >= tOpen && nowMin < tClose;
    } else {
      isOpenNow = nowMin >= tOpen;
    }
  }

  let nextOpenLabel: string | null = null;
  if (!isOpenNow) {
    for (let offset = 0; offset < 7; offset++) {
      const checkIdx = (dayIdx + offset) % 7;
      const d = weeklyHours.days[String(checkIdx)];
      if (!d || d.closed) continue;
      if (offset === 0) {
        if (hhmmToMinutes(d.open) > nowMin) {
          nextOpenLabel = `Abre hoje às ${d.open}`;
          break;
        }
      } else {
        const label = offset === 1 ? 'amanhã' : WEEKDAY_SHORT_PT[checkIdx];
        nextOpenLabel = `Abre ${label} às ${d.open}`;
        break;
      }
    }
  }

  return {
    hasSchedule: true,
    isWithinSchedule: isOpenNow,
    todayHoursLabel,
    nextOpenLabel,
  };
}

export function parseStoreOperationalConfig(store: any): StoreOperationalConfig {
  if (!store?.openHoursJson) {
    return { pausedUntil: null, freeDeliveryMinXof: null, slaMinutes: 6 };
  }
  try {
    const parsed = typeof store.openHoursJson === 'string' ? JSON.parse(store.openHoursJson) : store.openHoursJson;
    return {
      pausedUntil: parsed?.pausedUntil || null,
      freeDeliveryMinXof:
        parsed?.freeDeliveryMinXof !== undefined && parsed?.freeDeliveryMinXof !== null && Number(parsed.freeDeliveryMinXof) > 0
          ? Number(parsed.freeDeliveryMinXof)
          : null,
      slaMinutes: Math.max(3, Math.min(20, Number(parsed?.slaMinutes) || 6)),
      schedule: parsed?.schedule || undefined,
      weeklyHours: normalizeWeeklyHours(parsed?.weeklyHours),
      deletedRecord: parsed?.deletedRecord || undefined,
    };
  } catch {
    return { pausedUntil: null, freeDeliveryMinXof: null, slaMinutes: 6 };
  }
}

export function serializeStoreOperationalConfig(currentJson: string | null | undefined, patch: Partial<StoreOperationalConfig>): string {
  const prev = parseStoreOperationalConfig({ openHoursJson: currentJson });
  const next: StoreOperationalConfig = {
    ...prev,
    ...patch,
  };
  return JSON.stringify(next);
}

export function enrichProductWithMeta(product: any) {
  if (!product) return product;
  return {
    ...product,
    meta: parseProductRichMetadata(product.optionsJson),
  };
}

export function enrichStoreWithMeta(store: any) {
  if (!store) return store;
  const cfg = parseStoreOperationalConfig(store);
  const { cleanDescription, deletionRequest } = extractStoreDeletionRequest(store.description);
  const rawName = String(store.name || '');
  const isArchivedPrefix = /^\[ENCERRADA\]/i.test(rawName);
  const isDeleted = Boolean(cfg.deletedRecord) || isArchivedPrefix;
  const originalName = cfg.deletedRecord?.originalName || rawName.replace(/^\[ENCERRADA\]\s*/i, '').trim();
  const deletedRecord: StoreDeletedRecord | null = isDeleted
    ? {
        deletedAt: cfg.deletedRecord?.deletedAt || (store.updatedAt ? new Date(store.updatedAt).toISOString() : new Date().toISOString()),
        deletedBy: cfg.deletedRecord?.deletedBy || 'Administração',
        originalName,
        reason: cfg.deletedRecord?.reason || cleanDescription || 'Estabelecimento encerrado a pedido do proprietário.',
      }
    : null;
  const now = Date.now();
  const pausedUntilMs = cfg.pausedUntil ? new Date(cfg.pausedUntil).getTime() : 0;
  const isTemporarilyPaused = pausedUntilMs > now;
  const scheduleStatus = computeStoreScheduleStatus(cfg.weeklyHours);
  const closedBySchedule = scheduleStatus.hasSchedule && !scheduleStatus.isWithinSchedule;
  const effectiveIsOpen =
    !isDeleted &&
    Boolean(store.isOpen) &&
    !isTemporarilyPaused &&
    !deletionRequest &&
    scheduleStatus.isWithinSchedule;
  const isFeatured = !isDeleted && Boolean(store.isApproved) && Number(store.ratingAvg || 5) >= 4.7;
  const recommendedVehicle = ['GROCERY', 'ELECTRONICS'].includes(String(store.vertical)) ? 'MOTO_CARRO' : 'MOTO';

  return {
    ...store,
    originalName,
    isDeleted,
    deletedRecord,
    description: cleanDescription,
    deletionRequest: isDeleted ? null : deletionRequest,
    ...(Array.isArray(store.products) ? { products: store.products.map(enrichProductWithMeta) } : {}),
    effectiveIsOpen,
    isTemporarilyPaused,
    isPaused: isDeleted || isTemporarilyPaused || Boolean(deletionRequest) || !store.isOpen,
    pausedUntil: isTemporarilyPaused ? cfg.pausedUntil : null,
    freeDeliveryMinXof: cfg.freeDeliveryMinXof,
    slaMinutes: cfg.slaMinutes || 6,
    weeklyHours: cfg.weeklyHours || null,
    isWithinSchedule: scheduleStatus.isWithinSchedule,
    closedBySchedule,
    todayHoursLabel: scheduleStatus.todayHoursLabel,
    nextOpenLabel: scheduleStatus.nextOpenLabel,
    isFeatured,
    recommendedVehicle,
  };
}

export async function attachOrdersMetadata(orders: any[]): Promise<any[]> {
  if (!Array.isArray(orders) || orders.length === 0) return orders;
  try {
    const ids = orders.map((o) => o.id).filter(Boolean);
    if (ids.length === 0) return orders;
    const rows: Array<{ id: string; metadataJson: string | null }> = await prisma.$queryRawUnsafe(
      `SELECT "id", "metadataJson" FROM "StoreOrder" WHERE "id" = ANY($1::uuid[])`,
      ids
    );
    const map = new Map<string, any>();
    for (const r of rows) {
      if (r.metadataJson) {
        try {
          map.set(r.id, JSON.parse(r.metadataJson));
        } catch {}
      }
    }
    return orders.map((o) => ({
      ...o,
      metadata: map.get(o.id) || {},
    }));
  } catch {
    return orders.map((o) => ({ ...o, metadata: {} }));
  }
}

export async function updateOrderMetadata(orderId: string, patch: Record<string, any>): Promise<Record<string, any>> {
  try {
    const rows: Array<{ metadataJson: string | null }> = await prisma.$queryRawUnsafe(
      `SELECT "metadataJson" FROM "StoreOrder" WHERE "id" = $1::uuid LIMIT 1`,
      orderId
    );
    let current: Record<string, any> = {};
    if (rows?.[0]?.metadataJson) {
      try {
        current = JSON.parse(rows[0].metadataJson);
      } catch {}
    }
    const next = { ...current, ...patch };
    await prisma.$executeRawUnsafe(
      `UPDATE "StoreOrder" SET "metadataJson" = $1 WHERE "id" = $2::uuid`,
      JSON.stringify(next),
      orderId
    );
    return next;
  } catch {
    return patch;
  }
}

export async function ensureMarketplaceTables(): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(`DO $$ BEGIN CREATE TYPE "StoreVertical" AS ENUM ('RESTAURANT','GROCERY','PHARMACY','ELECTRONICS','COSMETICS','FASHION','GENERAL'); EXCEPTION WHEN duplicate_object THEN null; END $$;`);
    await prisma.$executeRawUnsafe(`DO $$ BEGIN CREATE TYPE "StoreOrderStatus" AS ENUM ('PENDING_PAYMENT','AWAITING_STORE','PREPARING','READY_FOR_PICKUP','DRIVER_ASSIGNED','OUT_FOR_DELIVERY','DELIVERED','CANCELLED_BY_CUSTOMER','CANCELLED_BY_STORE','CANCELLED_TIMEOUT'); EXCEPTION WHEN duplicate_object THEN null; END $$;`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreBrand" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"name" VARCHAR(120) NOT NULL,"slug" VARCHAR(140) UNIQUE NOT NULL,"vertical" "StoreVertical" NOT NULL DEFAULT 'RESTAURANT',"logoUrl" TEXT,"bannerUrl" TEXT,"description" TEXT,"isVerified" BOOLEAN NOT NULL DEFAULT true,"isActive" BOOLEAN NOT NULL DEFAULT true,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "Store" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"ownerPassengerId" UUID NOT NULL,"ownerName" VARCHAR(120) NOT NULL,"ownerPhone" VARCHAR(30) NOT NULL,"whatsappPhone" VARCHAR(30) NOT NULL,"brandId" UUID REFERENCES "StoreBrand"("id") ON DELETE SET NULL,"name" VARCHAR(140) NOT NULL,"slug" VARCHAR(160) UNIQUE NOT NULL,"vertical" "StoreVertical" NOT NULL DEFAULT 'RESTAURANT',"description" TEXT,"logoUrl" TEXT,"bannerUrl" TEXT,"address" VARCHAR(255) NOT NULL,"neighborhood" VARCHAR(100) NOT NULL DEFAULT 'Centro',"city" VARCHAR(80) NOT NULL DEFAULT 'Bissau',"latitude" DOUBLE PRECISION NOT NULL DEFAULT 11.8636,"longitude" DOUBLE PRECISION NOT NULL DEFAULT -15.5977,"isApproved" BOOLEAN NOT NULL DEFAULT false,"isOpen" BOOLEAN NOT NULL DEFAULT true,"acceptsCash" BOOLEAN NOT NULL DEFAULT true,"acceptsOrangeMoney" BOOLEAN NOT NULL DEFAULT true,"acceptsMtnMomo" BOOLEAN NOT NULL DEFAULT false,"payoutProvider" "MobileMoneyProvider" NOT NULL DEFAULT 'ORANGE_MONEY',"payoutPhone" VARCHAR(30) NOT NULL,"payoutAccountName" VARCHAR(120),"commissionRate" DECIMAL(5,2) NOT NULL DEFAULT 12.00,"minOrderXof" DECIMAL(12,2) NOT NULL DEFAULT 1000.00,"deliveryRadiusKm" DOUBLE PRECISION NOT NULL DEFAULT 12.0,"prepTimeMinutes" INTEGER NOT NULL DEFAULT 25,"openHoursJson" TEXT,"walletBalanceXof" DECIMAL(12,2) NOT NULL DEFAULT 0.00,"totalSalesXof" DECIMAL(12,2) NOT NULL DEFAULT 0.00,"ratingAvg" DOUBLE PRECISION NOT NULL DEFAULT 5.0,"ratingCount" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreCategory" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"storeId" UUID NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"name" VARCHAR(100) NOT NULL,"sortOrder" INTEGER NOT NULL DEFAULT 0,"isActive" BOOLEAN NOT NULL DEFAULT true,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreProduct" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"storeId" UUID NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"categoryId" UUID REFERENCES "StoreCategory"("id") ON DELETE SET NULL,"name" VARCHAR(140) NOT NULL,"description" TEXT,"priceXof" DECIMAL(12,2) NOT NULL,"promoPriceXof" DECIMAL(12,2),"imageUrl" TEXT,"isPerishable" BOOLEAN NOT NULL DEFAULT true,"stockQuantity" INTEGER,"isAvailable" BOOLEAN NOT NULL DEFAULT true,"prepTimeMinutes" INTEGER NOT NULL DEFAULT 15,"optionsJson" TEXT,"salesCount" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOrder" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"orderCode" VARCHAR(20) UNIQUE NOT NULL,"storeId" UUID NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"passengerId" UUID NOT NULL,"driverId" UUID,"status" "StoreOrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',"paymentMethod" VARCHAR(30) NOT NULL DEFAULT 'ORANGE_MONEY',"paymentProvider" VARCHAR(30),"paymentPhone" VARCHAR(30),"paymentStatus" VARCHAR(30) NOT NULL DEFAULT 'PENDING',"externalPaymentRef" VARCHAR(120),"subtotalXof" DECIMAL(12,2) NOT NULL,"deliveryFeeXof" DECIMAL(12,2) NOT NULL,"discountXof" DECIMAL(12,2) NOT NULL DEFAULT 0.00,"totalXof" DECIMAL(12,2) NOT NULL,"storeNetXof" DECIMAL(12,2) NOT NULL,"driverFeeXof" DECIMAL(12,2) NOT NULL,"platformFeeXof" DECIMAL(12,2) NOT NULL,"pickupPin" VARCHAR(6) NOT NULL,"deliveryPin" VARCHAR(6) NOT NULL,"deliveryAddress" VARCHAR(255) NOT NULL,"deliveryNeighborhood" VARCHAR(100),"deliveryReference" VARCHAR(160),"deliveryLat" DOUBLE PRECISION NOT NULL,"deliveryLng" DOUBLE PRECISION NOT NULL,"distanceKm" DOUBLE PRECISION NOT NULL DEFAULT 2.0,"customerName" VARCHAR(120) NOT NULL,"customerPhone" VARCHAR(30) NOT NULL,"customerNotes" VARCHAR(255),"cancelReason" VARCHAR(255),"cancelledBy" VARCHAR(30),"refundedAmountXof" DECIMAL(12,2) NOT NULL DEFAULT 0.00,"whatsappNotifiedAt" TIMESTAMP(3),"acceptedAt" TIMESTAMP(3),"readyAt" TIMESTAMP(3),"pickedUpAt" TIMESTAMP(3),"deliveredAt" TIMESTAMP(3),"cancelledAt" TIMESTAMP(3),"ratingStars" INTEGER,"ratingComment" VARCHAR(255),"metadataJson" TEXT,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`ALTER TABLE "StoreOrder" ADD COLUMN IF NOT EXISTS "metadataJson" TEXT;`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOrderItem" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"orderId" UUID NOT NULL REFERENCES "StoreOrder"("id") ON DELETE CASCADE,"productId" UUID REFERENCES "StoreProduct"("id") ON DELETE SET NULL,"productName" VARCHAR(140) NOT NULL,"unitPriceXof" DECIMAL(12,2) NOT NULL,"quantity" INTEGER NOT NULL DEFAULT 1,"totalPriceXof" DECIMAL(12,2) NOT NULL,"selectedOptions" TEXT,"notes" VARCHAR(200),"isPerishable" BOOLEAN NOT NULL DEFAULT true);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StorePayout" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"storeId" UUID NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"amountXof" DECIMAL(12,2) NOT NULL,"provider" "MobileMoneyProvider" NOT NULL DEFAULT 'ORANGE_MONEY',"destinationPhone" VARCHAR(30) NOT NULL,"status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',"reference" VARCHAR(120),"processedAt" TIMESTAMP(3),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    startSlaTimeoutWatcher();
    console.log('🛍️ [MARKETPLACE] Tabelas multi-ecossistema e monitoramento SLA verificados.');
  } catch (err: any) {
    console.warn('⚠️ [MARKETPLACE]', err?.message);
  }
}

export function slugifyText(input: string): string {
  const base = String(input || 'loja')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'loja'}-${crypto.randomBytes(2).toString('hex')}`;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371,
    dLat = ((lat2 - lat1) * Math.PI) / 180,
    dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Math.max(0.5, Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2)));
}

export function calculateDeliveryFeeXof(distanceKm: number): number {
  return Math.ceil((500 + Math.max(0, distanceKm - 1) * 200) / 50) * 50;
}

function evaluatePromoCoupon(couponCode: string | undefined, subtotalXof: number): { discountXof: number; couponLabel: string | null } {
  const code = String(couponCode || '').trim().toUpperCase();
  if (!code) return { discountXof: 0, couponLabel: null };
  if (code === 'NOBAI10' && subtotalXof >= 1500) {
    const disc = Math.min(1000, Math.round((subtotalXof * 0.1) / 25) * 25);
    return { discountXof: disc, couponLabel: 'Cupom NOBAI10 (-10%)' };
  }
  if (code === 'BEMVINDO' && subtotalXof >= 2500) {
    return { discountXof: 500, couponLabel: 'Cupom BEMVINDO (-500 XOF)' };
  }
  if (code === 'BISSAU245' && subtotalXof >= 3000) {
    return { discountXof: 600, couponLabel: 'Cupom BISSAU245 (-600 XOF)' };
  }
  return { discountXof: 0, couponLabel: null };
}

export function buildStoreWhatsappNotification(order: any, store: any, items: any[]) {
  const waDigits = String(store.whatsappPhone || store.ownerPhone || '').replace(/\D/g, '');
  const lines = items.map(
    (it: any) =>
      `• ${it.quantity}x ${it.productName}${it.selectedOptions ? ` [${it.selectedOptions}]` : ''} — ${Number(it.totalPriceXof).toLocaleString('pt-PT')} XOF${it.notes ? ` (${it.notes})` : ''}`
  );
  const meta = order?.metadata || {};
  const extraLines: string[] = [];
  if (meta.prescriptionUrl) extraLines.push(`📋 Receita Médica anexada: ${meta.prescriptionUrl}`);
  if (meta.allowGenericSubstitution) extraLines.push(`💊 Cliente autoriza substituição por genérico equivalente`);
  if (meta.grocerySubstitutionRule) extraLines.push(`🛒 Se faltar item: ${meta.grocerySubstitutionRule}`);

  const text = [
    `🛍️ *NOVO PEDIDO NÔ BAI 245 — ${order.orderCode}*`,
    `🏪 Loja: *${store.name}*`,
    `👤 Cliente: ${order.customerName} (${order.customerPhone})`,
    `💳 Pagamento: *${order.paymentMethod}* (${order.paymentStatus})`,
    `📍 Entrega: ${order.deliveryAddress}`,
    `⏱️ Aceite rápido em até 6 min para manter o selo Destaque`,
    ``,
    ...lines,
    ...(extraLines.length ? [``, ...extraLines] : []),
    ``,
    `💰 *Líquido Loja:* ${Number(order.storeNetXof).toLocaleString('pt-PT')} XOF | 🔐 *PIN Coleta:* ${order.pickupPin}`,
  ].join('\n');
  return {
    whatsappPhone: waDigits,
    message: text,
    whatsappUrl: waDigits ? `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}` : null,
  };
}

export async function quoteStoreOrder(params: {
  storeId: string;
  passengerId?: string;
  items: Array<{ productId: string; quantity: number; selectedOptions?: string; addonsExtraXof?: number; notes?: string }>;
  deliveryLat?: number;
  deliveryLng?: number;
  couponCode?: string;
}) {
  const store = await prisma.store.findUnique({ where: { id: params.storeId }, include: { products: true } });
  if (!store) throw new Error('Loja ou restaurante não encontrado.');
  if (params.passengerId && store.ownerPassengerId === params.passengerId) {
    throw new Error('Você não pode realizar pedidos na sua própria loja.');
  }
  if (!store.isApproved) throw new Error('Esta loja ainda está em validação.');

  const enriched = enrichStoreWithMeta(store);
  if (!enriched.effectiveIsOpen) {
    throw new Error(
      enriched.isTemporarilyPaused
        ? 'Esta loja pausou os pedidos temporariamente por alguns minutos.'
        : enriched.closedBySchedule
          ? `Esta loja está fora do horário de funcionamento${enriched.nextOpenLabel ? ` (${enriched.nextOpenLabel})` : ''}.`
          : 'Esta loja está fechada no momento.'
    );
  }
  if (!Array.isArray(params.items) || params.items.length === 0) throw new Error('Adicione pelo menos 1 item.');

  let subtotal = 0,
    maxPrep = store.prepTimeMinutes || 20,
    requiresPrescription = false;
  const normalizedItems: any[] = [];

  for (const reqItem of params.items) {
    const prod = store.products.find((p) => p.id === reqItem.productId);
    if (!prod || !prod.isAvailable) throw new Error('Produto indisponível no momento.');
    const qty = Math.max(1, Math.min(50, Math.floor(Number(reqItem.quantity) || 1)));
    if (prod.stockQuantity !== null && prod.stockQuantity < qty) {
      throw new Error(`Estoque insuficiente para "${prod.name}".`);
    }
    const prodMeta = parseProductRichMetadata(prod.optionsJson);
    if (prodMeta.pharmacy?.requiresPrescription) {
      requiresPrescription = true;
    }

    const baseUnitPrice = prod.promoPriceXof !== null ? Number(prod.promoPriceXof) : Number(prod.priceXof);
    const addonsExtra = Math.max(0, Number(reqItem.addonsExtraXof) || 0);
    const unitPrice = baseUnitPrice + addonsExtra;
    subtotal += unitPrice * qty;
    if (prod.prepTimeMinutes > maxPrep) maxPrep = prod.prepTimeMinutes;
    normalizedItems.push({
      productId: prod.id,
      productName: prod.name,
      unitPriceXof: unitPrice,
      quantity: qty,
      totalPriceXof: unitPrice * qty,
      selectedOptions: reqItem.selectedOptions || null,
      notes: reqItem.notes || null,
      isPerishable: prod.isPerishable,
    });
  }

  if (subtotal < Number(store.minOrderXof)) {
    throw new Error(`Pedido mínimo: ${Number(store.minOrderXof).toLocaleString('pt-PT')} XOF.`);
  }

  const distanceKm =
    typeof params.deliveryLat === 'number' && typeof params.deliveryLng === 'number'
      ? haversineKm(store.latitude, store.longitude, params.deliveryLat, params.deliveryLng)
      : 2.5;
  if (distanceKm > store.deliveryRadiusKm) {
    throw new Error(`Fora do raio de entrega (${store.deliveryRadiusKm} km).`);
  }

  const baseDeliveryFee = calculateDeliveryFeeXof(distanceKm);
  const freeDeliveryMinXof = enriched.freeDeliveryMinXof;
  const freeDeliveryApplied = Boolean(freeDeliveryMinXof && subtotal >= freeDeliveryMinXof);
  const deliveryFeeXof = freeDeliveryApplied ? 0 : baseDeliveryFee;

  const { discountXof, couponLabel } = evaluatePromoCoupon(params.couponCode, subtotal);
  const platformFeeXof = Math.round(subtotal * (Number(store.commissionRate || 12) / 100));
  const totalXof = Math.max(200, subtotal + deliveryFeeXof - discountXof);
  const storeNetXof = Math.max(0, subtotal - platformFeeXof - (freeDeliveryApplied ? baseDeliveryFee : 0));

  return {
    store: enriched,
    normalizedItems,
    subtotalXof: subtotal,
    deliveryFeeXof,
    baseDeliveryFeeXof: baseDeliveryFee,
    freeDeliveryApplied,
    freeDeliveryMinXof,
    discountXof,
    couponLabel,
    requiresPrescription,
    totalXof,
    storeNetXof,
    driverFeeXof: baseDeliveryFee,
    platformFeeXof,
    distanceKm,
    recommendedVehicle: enriched.recommendedVehicle,
    etaMinutes: maxPrep + Math.max(10, Math.round(distanceKm * 4)),
  };
}

export async function createStoreOrder(params: any) {
  const passenger = await prisma.passenger.findUnique({ where: { id: params.passengerId } });
  if (!passenger) throw new Error('Cliente não encontrado.');
  const quote = await quoteStoreOrder(params);

  if (quote.requiresPrescription && !String(params.prescriptionUrl || '').trim()) {
    throw new Error('Este pedido contém medicamento tarjado que exige foto da receita médica.');
  }
  if (params.paymentMethod === 'CASH' && !quote.store.acceptsCash) {
    throw new Error('Loja aceita apenas pagamento digital.');
  }

  const orderMetadata: Record<string, any> = {};
  if (params.prescriptionUrl) orderMetadata.prescriptionUrl = String(params.prescriptionUrl).trim();
  if (typeof params.allowGenericSubstitution === 'boolean') {
    orderMetadata.allowGenericSubstitution = params.allowGenericSubstitution;
  }
  if (params.grocerySubstitutionRule) {
    orderMetadata.grocerySubstitutionRule = String(params.grocerySubstitutionRule).trim();
  }

  const notesParts: string[] = [];
  if (params.customerNotes) notesParts.push(String(params.customerNotes).trim());
  if (orderMetadata.allowGenericSubstitution) notesParts.push('Autoriza genérico');
  if (orderMetadata.grocerySubstitutionRule) notesParts.push(`Falta: ${orderMetadata.grocerySubstitutionRule}`);
  const combinedNotes = notesParts.join(' | ').slice(0, 250) || null;

  const orderCode = 'NB-' + Math.floor(1000 + Math.random() * 9000);
  const pickupPin = String(Math.floor(1000 + Math.random() * 9000));
  const deliveryPin = String(Math.floor(1000 + Math.random() * 9000));
  const formattedPayPhone = params.paymentPhone ? formatPhoneNumber(params.paymentPhone) : passenger.phone;
  const isDigital = params.paymentMethod === 'ORANGE_MONEY' || params.paymentMethod === 'MTN_MOMO';
  let paymentStatus = isDigital ? 'PENDING' : 'CASH_ON_DELIVERY';
  let initialStatus: StoreOrderStatus = isDigital ? 'PENDING_PAYMENT' : 'AWAITING_STORE';
  let externalPaymentRef: string | null = null;

  const createdOrder = await prisma.$transaction(async (tx) => {
    for (const item of quote.normalizedItems) {
      const prod = await tx.storeProduct.findUnique({ where: { id: item.productId } });
      if (prod && prod.stockQuantity !== null) {
        if (prod.stockQuantity < item.quantity) throw new Error(`Estoque esgotado para "${prod.name}".`);
        await tx.storeProduct.update({
          where: { id: item.productId },
          data: {
            stockQuantity: { decrement: item.quantity },
            isAvailable: prod.stockQuantity - item.quantity > 0,
          },
        });
      }
    }
    return tx.storeOrder.create({
      data: {
        orderCode,
        storeId: quote.store.id,
        passengerId: passenger.id,
        status: initialStatus,
        paymentMethod: params.paymentMethod,
        paymentProvider: isDigital ? params.paymentMethod : null,
        paymentPhone: formattedPayPhone,
        paymentStatus,
        subtotalXof: new Prisma.Decimal(quote.subtotalXof),
        deliveryFeeXof: new Prisma.Decimal(quote.deliveryFeeXof),
        discountXof: new Prisma.Decimal(quote.discountXof),
        totalXof: new Prisma.Decimal(quote.totalXof),
        storeNetXof: new Prisma.Decimal(quote.storeNetXof),
        driverFeeXof: new Prisma.Decimal(quote.driverFeeXof),
        platformFeeXof: new Prisma.Decimal(quote.platformFeeXof),
        pickupPin,
        deliveryPin,
        deliveryAddress: params.deliveryAddress,
        deliveryNeighborhood: params.deliveryNeighborhood || 'Bissau',
        deliveryReference: params.deliveryReference || null,
        deliveryLat: params.deliveryLat,
        deliveryLng: params.deliveryLng,
        distanceKm: quote.distanceKm,
        customerName: passenger.fullName,
        customerPhone: passenger.phone,
        customerNotes: combinedNotes,
        items: {
          create: quote.normalizedItems.map((it: any) => ({
            productId: it.productId,
            productName: it.productName,
            unitPriceXof: new Prisma.Decimal(it.unitPriceXof),
            quantity: it.quantity,
            totalPriceXof: new Prisma.Decimal(it.totalPriceXof),
            selectedOptions: it.selectedOptions || null,
            notes: it.notes || null,
            isPerishable: it.isPerishable,
          })),
        },
      },
      include: { items: true, store: true },
    });
  });

  if (Object.keys(orderMetadata).length > 0) {
    await updateOrderMetadata(createdOrder.id, orderMetadata);
  }

  let paymentGatewayInfo: any = null;
  if (isDigital) {
    try {
      const chargeRes: any = await chargePassengerMobileMoney({
        rideId: createdOrder.id,
        passengerId: passenger.id,
        phone: formattedPayPhone,
        amount: quote.totalXof,
        provider: params.paymentMethod as MobileMoneyProvider,
      });
      externalPaymentRef = chargeRes?.transactionId || chargeRes?.reference || null;
      if (chargeRes?.status === 'SUCCESS' || chargeRes?.status === 'PAID') {
        paymentStatus = 'PAID';
        initialStatus = 'AWAITING_STORE';
        await prisma.storeOrder.update({
          where: { id: createdOrder.id },
          data: { paymentStatus: 'PAID', status: 'AWAITING_STORE', externalPaymentRef, whatsappNotifiedAt: new Date() },
        });
      } else if (externalPaymentRef) {
        await prisma.storeOrder.update({ where: { id: createdOrder.id }, data: { externalPaymentRef } });
      }
      paymentGatewayInfo = chargeRes;
    } catch (payErr: any) {
      paymentGatewayInfo = {
        pendingUssd: true,
        ussdCode: params.paymentMethod === 'ORANGE_MONEY' ? '#144#' : '*156#',
        message: payErr?.message || 'Confirme no telemóvel.',
      };
    }
  }

  const enrichedCreated = { ...createdOrder, paymentStatus, status: initialStatus, externalPaymentRef, metadata: orderMetadata };
  const whatsapp = buildStoreWhatsappNotification(enrichedCreated, quote.store, createdOrder.items);
  emitRealtime('store:new_order', {
    orderId: createdOrder.id,
    storeId: quote.store.id,
    orderCode,
    slaSeconds: (quote.store.slaMinutes || 6) * 60,
  });

  return {
    order: enrichedCreated,
    whatsapp,
    paymentGatewayInfo,
    etaMinutes: quote.etaMinutes,
    recommendedVehicle: quote.recommendedVehicle,
  };
}

export async function confirmStoreOrderPayment(orderId: string, externalRef?: string) {
  const order = await prisma.storeOrder.findUnique({ where: { id: orderId }, include: { store: true, items: true } });
  if (!order) throw new Error('Pedido não encontrado.');
  if (order.paymentStatus === 'PAID') return order;
  const updated = await prisma.storeOrder.update({
    where: { id: orderId },
    data: {
      paymentStatus: 'PAID',
      status: order.status === 'PENDING_PAYMENT' ? 'AWAITING_STORE' : order.status,
      externalPaymentRef: externalRef || order.externalPaymentRef || `PAID-${Date.now()}`,
      whatsappNotifiedAt: new Date(),
    },
    include: { store: true, items: true },
  });
  emitRealtime('store:new_order', { orderId: updated.id, storeId: updated.storeId, orderCode: updated.orderCode });
  emitRealtime('marketplace:order_updated', { orderId: updated.id, status: updated.status });
  return updated;
}

export async function cancelStoreOrderWithRules(params: {
  orderId: string;
  actor: 'CUSTOMER' | 'STORE' | 'ADMIN' | 'TIMEOUT';
  reason?: string;
}) {
  const order = await prisma.storeOrder.findUnique({ where: { id: params.orderId }, include: { items: true, store: true } });
  if (!order) throw new Error('Pedido não encontrado.');
  if (['DELIVERED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STORE', 'CANCELLED_TIMEOUT'].includes(order.status)) {
    throw new Error('Pedido já finalizado ou cancelado.');
  }
  if (order.status === 'OUT_FOR_DELIVERY' && params.actor === 'CUSTOMER') {
    throw new Error('Pedido já saiu para entrega.');
  }

  const totalPaid = order.paymentStatus === 'PAID' ? Number(order.totalXof) : 0;
  const subtotal = Number(order.subtotalXof);
  const hasPerishable = order.items.some((i) => i.isPerishable);
  let refundXof = 0,
    storeCompensationXof = 0,
    restockItems = true;

  if (params.actor !== 'CUSTOMER' || order.status === 'PENDING_PAYMENT' || order.status === 'AWAITING_STORE') {
    refundXof = totalPaid;
  } else if (hasPerishable) {
    storeCompensationXof = totalPaid > 0 ? Math.round(subtotal * 0.85) : 0;
    refundXof = totalPaid > 0 ? Math.max(0, totalPaid - storeCompensationXof) : 0;
    restockItems = false;
  } else {
    storeCompensationXof = totalPaid > 0 ? Math.round(subtotal * 0.05) : 0;
    refundXof = totalPaid > 0 ? Math.max(0, totalPaid - storeCompensationXof) : 0;
  }

  const newStatus: StoreOrderStatus =
    params.actor === 'TIMEOUT'
      ? 'CANCELLED_TIMEOUT'
      : params.actor === 'STORE'
      ? 'CANCELLED_BY_STORE'
      : 'CANCELLED_BY_CUSTOMER';

  const updated = await prisma.$transaction(async (tx) => {
    if (restockItems) {
      for (const item of order.items) {
        if (item.productId) {
          const prod = await tx.storeProduct.findUnique({ where: { id: item.productId } });
          if (prod && prod.stockQuantity !== null) {
            await tx.storeProduct.update({
              where: { id: item.productId },
              data: { stockQuantity: { increment: item.quantity }, isAvailable: true },
            });
          }
        }
      }
    }
    if (storeCompensationXof > 0) {
      await tx.store.update({
        where: { id: order.storeId },
        data: { walletBalanceXof: { increment: new Prisma.Decimal(storeCompensationXof) } },
      });
    }
    if (refundXof > 0) {
      await tx.companyWallet.updateMany({
        where: { id: 'bai245-main-wallet', balance: { gte: refundXof } },
        data: { balance: { decrement: refundXof }, version: { increment: 1 } },
      });
    }
    return tx.storeOrder.update({
      where: { id: order.id },
      data: {
        status: newStatus,
        cancelledBy: params.actor,
        cancelReason:
          params.reason ||
          (params.actor === 'TIMEOUT' ? 'Tempo limite de aceite da loja expirado (SLA)' : 'Cancelado'),
        refundedAmountXof: new Prisma.Decimal(refundXof),
        paymentStatus: refundXof > 0 ? 'REFUNDED' : order.paymentStatus,
        cancelledAt: new Date(),
      },
      include: { items: true, store: true },
    });
  });

  if (refundXof > 0 && (order.paymentMethod === 'ORANGE_MONEY' || order.paymentMethod === 'MTN_MOMO')) {
    await refundPassengerMobileMoney({
      rideId: order.id,
      passengerId: order.passengerId,
      phone: order.paymentPhone || order.customerPhone,
      amount: refundXof,
      provider: order.paymentMethod as MobileMoneyProvider,
    }).catch(() => {});
  }
  emitRealtime('marketplace:order_updated', { orderId: updated.id, status: updated.status });
  return { order: updated, refundedAmountXof: refundXof, storeCompensationXof, hasPerishable };
}

export async function enforceStoreOrderSlaTimeouts(storeId?: string): Promise<number> {
  try {
    const cutoff = new Date(Date.now() - 6 * 60 * 1000);
    const expiredOrders = await prisma.storeOrder.findMany({
      where: {
        ...(storeId ? { storeId } : {}),
        status: 'AWAITING_STORE',
        createdAt: { lt: cutoff },
      },
      select: { id: true, store: { select: { openHoursJson: true } }, createdAt: true },
      take: 25,
    });

    let cancelledCount = 0;
    for (const ord of expiredOrders) {
      const cfg = parseStoreOperationalConfig(ord.store);
      const slaMs = (cfg.slaMinutes || 6) * 60 * 1000;
      if (Date.now() - new Date(ord.createdAt).getTime() >= slaMs) {
        await cancelStoreOrderWithRules({
          orderId: ord.id,
          actor: 'TIMEOUT',
          reason: `Loja não respondeu dentro do SLA de ${cfg.slaMinutes || 6} minutos`,
        }).catch(() => {});
        cancelledCount++;
      }
    }
    return cancelledCount;
  } catch {
    return 0;
  }
}

function startSlaTimeoutWatcher() {
  if (slaWatcherStarted) return;
  slaWatcherStarted = true;
  setInterval(() => {
    enforceStoreOrderSlaTimeouts().catch(() => {});
  }, 30000);
}

export async function completeStoreOrderDeliveryWithPin(params: {
  orderId: string;
  driverId: string;
  deliveryPin: string;
}) {
  const order = await prisma.storeOrder.findUnique({ where: { id: params.orderId }, include: { store: true, items: true } });
  if (!order) throw new Error('Pedido não encontrado.');
  if (order.driverId && order.driverId !== params.driverId) throw new Error('Atribuído a outro entregador.');
  if (order.status === 'DELIVERED') return order;
  if (String(order.deliveryPin).trim() !== String(params.deliveryPin).trim()) {
    throw new Error('PIN de entrega incorreto.');
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.store.update({
      where: { id: order.storeId },
      data: {
        walletBalanceXof: { increment: order.storeNetXof },
        totalSalesXof: { increment: order.subtotalXof },
      },
    });
    for (const item of order.items) {
      if (item.productId) {
        await tx.storeProduct
          .update({ where: { id: item.productId }, data: { salesCount: { increment: item.quantity } } })
          .catch(() => {});
      }
    }
    if (order.paymentStatus === 'PAID') {
      await tx.driver
        .update({ where: { id: params.driverId }, data: { walletBalance: { increment: order.driverFeeXof } } })
        .catch(() => {});
    }
    return tx.storeOrder.update({
      where: { id: order.id },
      data: { status: 'DELIVERED', paymentStatus: 'PAID', deliveredAt: new Date() },
      include: { store: true, items: true },
    });
  });
  emitRealtime('marketplace:order_updated', { orderId: updated.id, status: 'DELIVERED' });
  return updated;
}


// ============================================================================
// EXTENSÕES CORPORATIVAS: CHAT AUDITÁVEL, SMS, FINALIZAÇÃO PIN E DESPACHO MOTO
// ============================================================================

function readSafeOrderMeta(order: any): Record<string, any> {
  const raw = order?.notes ?? order?.notes ?? order?.metadata;
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : { legacyNote: String(raw) };
  } catch {
    return { legacyNote: String(raw) };
  }
}

export async function dispatchMarketplaceSms(phone: string | undefined | null, message: string, context: string) {
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  if (!cleanPhone) return { sent: false, reason: 'Telefone ausente' };

  const formattedPhone = cleanPhone.startsWith('245') ? `+${cleanPhone}` : `+245${cleanPhone}`;
  console.log(`[MARKETPLACE_SMS][${context}] -> ${formattedPhone}: ${message}`);

  const smsWebhook = process.env.SMS_GATEWAY_URL;
  if (smsWebhook) {
    try {
      await fetch(smsWebhook, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.SMS_GATEWAY_TOKEN ? { Authorization: `Bearer ${process.env.SMS_GATEWAY_TOKEN}` } : {}),
        },
        body: JSON.stringify({ to: formattedPhone, message, sender: 'NOBAI245' }),
      });
    } catch (err) {
      console.warn('[MARKETPLACE_SMS] Falha no gateway externo:', err);
    }
  }

  return { sent: true, to: formattedPhone, message, timestamp: new Date().toISOString() };
}

export async function getOrderChatMessages(orderId: string, requesterUserId: string, isAdmin = false) {
  const order = await (prisma as any).storeOrder.findUnique({
    where: { id: orderId },
    include: { store: true },
  });
  if (!order) throw new Error('Pedido não encontrado.');

  const isCustomer = order.customerId === requesterUserId;
  const isMerchant = order.store?.ownerUserId === requesterUserId;
  const isDriver = order.driverId === requesterUserId;

  if (!isCustomer && !isMerchant && !isDriver && !isAdmin) {
    throw new Error('Sem permissão para visualizar mensagens deste pedido.');
  }

  const meta = readSafeOrderMeta(order);
  return {
    orderId: order.id,
    orderCode: order.orderCode,
    status: order.status,
    isClosed: ['DELIVERED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STORE', 'CANCELLED_TIMEOUT'].includes(order.status),
    messages: Array.isArray(meta.chatMessages) ? meta.chatMessages : [],
    smsLogs: Array.isArray(meta.smsLogs) ? meta.smsLogs : [],
    termsAcceptedAt: meta.termsAcceptedAt || order.createdAt,
  };
}

export async function postOrderChatMessage(
  orderId: string,
  senderUserId: string,
  text: string,
  isAdmin = false
) {
  const cleanText = String(text || '').trim();
  if (!cleanText) throw new Error('A mensagem não pode estar vazia.');

  const order = await (prisma as any).storeOrder.findUnique({
    where: { id: orderId },
    include: { store: true },
  });
  if (!order) throw new Error('Pedido não encontrado.');

  let senderRole: 'CUSTOMER' | 'MERCHANT' | 'DRIVER' | 'ADMIN' = 'CUSTOMER';
  let senderName = order.customerName || 'Cliente';

  if (isAdmin) {
    senderRole = 'ADMIN';
    senderName = 'Suporte Nô Bai 245';
  } else if (order.store?.ownerUserId === senderUserId) {
    senderRole = 'MERCHANT';
    senderName = order.store.name;
  } else if (order.driverId === senderUserId) {
    senderRole = 'DRIVER';
    senderName = 'Entregador Nô Bai';
  } else if (order.customerId === senderUserId) {
    senderRole = 'CUSTOMER';
    senderName = order.customerName || 'Cliente';
  } else {
    throw new Error('Sem permissão para enviar mensagem neste pedido.');
  }

  const msgEntry = {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    senderRole,
    senderName,
    text: cleanText.slice(0, 600),
    createdAt: new Date().toISOString(),
  };

  const meta = readSafeOrderMeta(order);
  const currentMessages = Array.isArray(meta.chatMessages) ? meta.chatMessages : [];
  const nextMessages = [...currentMessages, msgEntry];
  let smsLogs = Array.isArray(meta.smsLogs) ? [...meta.smsLogs] : [];

  if (senderRole === 'MERCHANT' && order.customerPhone) {
    const smsRes = await dispatchMarketplaceSms(
      order.customerPhone,
      `NO BAI 245 (${order.store.name}): "${cleanText.slice(0, 110)}" - Responda no app em Meus Pedidos.`,
      'CHAT_TO_CUSTOMER'
    );
    smsLogs.push(smsRes);
  } else if (senderRole === 'CUSTOMER' && order.store?.whatsappPhone) {
    const smsRes = await dispatchMarketplaceSms(
      order.store.whatsappPhone,
      `NO BAI 245 (Cliente ${order.orderCode}): "${cleanText.slice(0, 110)}" - Responda no Portal do Parceiro.`,
      'CHAT_TO_MERCHANT'
    );
    smsLogs.push(smsRes);
  }

  await updateOrderMetadata(orderId, {
    chatMessages: nextMessages,
    smsLogs,
  });

  return { message: msgEntry, messages: nextMessages };
}

export async function recordOrderMilestoneSms(orderId: string, milestone: 'ACCEPTED' | 'READY' | 'DELIVERED') {
  const order = await (prisma as any).storeOrder.findUnique({
    where: { id: orderId },
    include: { store: true },
  });
  if (!order) return;

  let text = '';
  if (milestone === 'ACCEPTED') {
    text = `NO BAI 245: Pedido ${order.orderCode} aceito por ${order.store.name}! Previsao: ${order.store.prepTimeMinutes || 25} min.`;
  } else if (milestone === 'READY') {
    text = `NO BAI 245: Pedido ${order.orderCode} pronto! Entregador Moto a caminho. Informe o PIN ${order.deliveryPin} somente ao receber.`;
  } else if (milestone === 'DELIVERED') {
    text = `NO BAI 245: Pedido ${order.orderCode} entregue com sucesso! Avalie ${order.store.name} no app.`;
  }

  if (!text) return;
  const smsRes = await dispatchMarketplaceSms(order.customerPhone, text, `ORDER_${milestone}`);
  const meta = readSafeOrderMeta(order);
  const logs = Array.isArray(meta.smsLogs) ? meta.smsLogs : [];
  await updateOrderMetadata(orderId, { smsLogs: [...logs, smsRes] });
}

export async function finalizeMarketplaceOrder(
  orderId: string,
  actorUserId: string,
  deliveryPin?: string,
  isAdmin = false
) {
  const order = await (prisma as any).storeOrder.findUnique({
    where: { id: orderId },
    include: { store: true },
  });
  if (!order) throw new Error('Pedido não encontrado.');

  if (order.status === 'DELIVERED') {
    return order;
  }
  if (['CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STORE', 'CANCELLED_TIMEOUT'].includes(order.status)) {
    throw new Error('Este pedido já foi cancelado e não pode ser finalizado.');
  }

  const isCustomer = order.customerId === actorUserId;
  const isMerchant = order.store?.ownerUserId === actorUserId;
  const isDriver = order.driverId === actorUserId;

  if (!isCustomer && !isMerchant && !isDriver && !isAdmin) {
    throw new Error('Sem permissão para finalizar este pedido.');
  }

  // Se não for o próprio cliente confirmando o recebimento, exige o PIN de 4 dígitos do cliente
  if (!isCustomer && !isAdmin) {
    const cleanPin = String(deliveryPin || '').trim();
    if (!cleanPin || cleanPin !== String(order.deliveryPin || '').trim()) {
      throw new Error('PIN de entrega inválido. Peça o código de 4 dígitos ao cliente.');
    }
  }

  const updated = await (prisma as any).storeOrder.update({
    where: { id: orderId },
    data: {
      status: 'DELIVERED',
      paymentStatus: 'PAID',
    },
    include: { store: true, items: true },
  });

  // Creditar saldo líquido na carteira da loja se ainda não creditado
  const meta = readSafeOrderMeta(order);
  if (!meta.walletCredited && order.storeId && Number(order.storeNetXof || 0) > 0) {
    await (prisma as any).marketplaceStore.update({
      where: { id: order.storeId },
      data: {
        walletBalanceXof: { increment: Number(order.storeNetXof) },
      },
    }).catch(() => {});
    await updateOrderMetadata(orderId, {
      walletCredited: true,
      deliveredAt: new Date().toISOString(),
      deliveredByUserId: actorUserId,
    });
  }

  await recordOrderMilestoneSms(orderId, 'DELIVERED').catch(() => {});
  return updated;
}


// ============================================================================
// SOLICITAÇÃO E PROCESSAMENTO ADMINISTRATIVO DE EXCLUSÃO DE LOJA
// ============================================================================

const DELETION_TAG_REGEX = /\s*\[DELETION_REQUESTED:([^|\]]+)\|([^\]]*)\]/g;

export function extractStoreDeletionRequest(description?: string | null) {
  if (!description) return { cleanDescription: '', deletionRequest: null };
  const match = /\[DELETION_REQUESTED:([^|\]]+)\|([^\]]*)\]/.exec(description);
  const cleanDescription = description.replace(DELETION_TAG_REGEX, '').trim();
  if (!match) return { cleanDescription, deletionRequest: null };
  return {
    cleanDescription,
    deletionRequest: {
      requestedAt: match[1].trim(),
      reason: match[2].trim() || 'Solicitado pelo proprietário',
    },
  };
}

export async function requestMerchantStoreDeletion(ownerPassengerId: string, storeId: string, reason?: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store || store.ownerPassengerId !== ownerPassengerId) {
    throw new Error('Estabelecimento não encontrado ou sem permissão.');
  }

  const activeOrdersCount = await prisma.storeOrder.count({
    where: {
      storeId,
      status: {
        in: [
          'PENDING_PAYMENT',
          'AWAITING_STORE',
          'PREPARING',
          'READY_FOR_PICKUP',
          'DRIVER_ASSIGNED',
          'OUT_FOR_DELIVERY',
        ],
      },
    },
  });
  if (activeOrdersCount > 0) {
    throw new Error(`Você possui ${activeOrdersCount} pedido(s) em andamento. Conclua ou cancele antes de solicitar a exclusão.`);
  }

  if (Number(store.walletBalanceXof || 0) > 0) {
    throw new Error(`Você possui ${Number(store.walletBalanceXof).toLocaleString()} XOF na carteira. Solicite o saque antes de encerrar a loja.`);
  }

  const pendingPayoutsCount = await prisma.storePayout.count({
    where: { storeId, status: 'PENDING' },
  });
  if (pendingPayoutsCount > 0) {
    throw new Error('Você possui solicitação de saque pendente. Aguarde o repasse antes de encerrar a loja.');
  }

  const { cleanDescription } = extractStoreDeletionRequest(store.description);
  const safeReason = String(reason || 'Encerramento de atividades')
    .replace(/[\[\]|]/g, ' ')
    .trim()
    .slice(0, 180);
  const tag = `[DELETION_REQUESTED:${new Date().toISOString()}|${safeReason}]`;
  const nextDescription = cleanDescription ? `${cleanDescription} ${tag}` : tag;
  const nextOpenHours = serializeStoreOperationalConfig(store.openHoursJson, {
    pausedUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  });

  const updated = await prisma.store.update({
    where: { id: storeId },
    data: {
      isOpen: false,
      openHoursJson: nextOpenHours,
      description: nextDescription,
    },
  });

  await dispatchMarketplaceSms(
    store.whatsappPhone,
    `NO BAI 245: Recebemos sua solicitacao de exclusao da loja "${store.name}". Nossa equipe administrativa ira processar em breve.`,
    'STORE_DELETION_REQUEST'
  ).catch(() => {});

  return enrichStoreWithMeta(updated);
}

export async function cancelMerchantStoreDeletion(ownerPassengerId: string, storeId: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store || store.ownerPassengerId !== ownerPassengerId) {
    throw new Error('Estabelecimento não encontrado ou sem permissão.');
  }
  const { cleanDescription } = extractStoreDeletionRequest(store.description);
  const nextOpenHours = serializeStoreOperationalConfig(store.openHoursJson, { pausedUntil: null });
  const updated = await prisma.store.update({
    where: { id: storeId },
    data: {
      isOpen: true,
      openHoursJson: nextOpenHours,
      description: cleanDescription || null,
    },
  });
  return enrichStoreWithMeta(updated);
}

export async function adminProcessStoreDeletion(
  storeId: string,
  action: 'APPROVE_DELETE' | 'REJECT_REQUEST',
  adminName?: string
) {
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    include: { _count: { select: { orders: true, payouts: true } } },
  });
  if (!store) throw new Error('Loja não encontrada.');

  const { cleanDescription, deletionRequest } = extractStoreDeletionRequest(store.description);

  if (action === 'REJECT_REQUEST') {
    const nextOpenHours = serializeStoreOperationalConfig(store.openHoursJson, { pausedUntil: null });
    const restored = await prisma.store.update({
      where: { id: storeId },
      data: {
        isOpen: true,
        openHoursJson: nextOpenHours,
        description: cleanDescription || null,
      },
    });
    await dispatchMarketplaceSms(
      store.whatsappPhone,
      `NO BAI 245: Sua solicitacao de encerramento da loja "${store.name}" foi analisada pela administracao e o estabelecimento permanece ativo.`,
      'STORE_DELETION_REJECTED'
    ).catch(() => {});
    return { action: 'REJECTED', store: enrichStoreWithMeta(restored) };
  }

  const activeOrdersCount = await prisma.storeOrder.count({
    where: {
      storeId,
      status: {
        in: [
          'PENDING_PAYMENT',
          'AWAITING_STORE',
          'PREPARING',
          'READY_FOR_PICKUP',
          'DRIVER_ASSIGNED',
          'OUT_FOR_DELIVERY',
        ],
      },
    },
  });
  if (activeOrdersCount > 0) {
    throw new Error(`A loja ainda possui ${activeOrdersCount} pedido(s) em andamento.`);
  }
  if (Number(store.walletBalanceXof || 0) > 0) {
    throw new Error(`A loja ainda possui ${Number(store.walletBalanceXof).toLocaleString()} XOF de saldo na carteira.`);
  }

  await prisma.storeCategory.deleteMany({ where: { storeId } });
  await prisma.storeProduct.deleteMany({ where: { storeId } });

  const originalName = store.name.replace(/^\[ENCERRADA\]\s*/i, '').trim();
  const archivedName = `[ENCERRADA] ${originalName}`;
  const finalReason = deletionRequest?.reason || cleanDescription || 'Encerramento aprovado pela administração.';
  const nextOpenHours = serializeStoreOperationalConfig(store.openHoursJson, {
    pausedUntil: null,
    deletedRecord: {
      deletedAt: new Date().toISOString(),
      deletedBy: adminName || 'Administração',
      originalName,
      reason: finalReason,
    },
  });

  const archived = await prisma.store.update({
    where: { id: storeId },
    data: {
      name: archivedName,
      isApproved: false,
      isOpen: false,
      openHoursJson: nextOpenHours,
      description: finalReason,
    },
  });

  await dispatchMarketplaceSms(
    store.whatsappPhone,
    `NO BAI 245: A exclusao da loja "${originalName}" foi concluida e registrada no historico administrativo.`,
    'STORE_ARCHIVED'
  ).catch(() => {});

  return { action: 'ARCHIVED_IN_HISTORY', store: enrichStoreWithMeta(archived) };
}
