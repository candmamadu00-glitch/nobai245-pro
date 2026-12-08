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

export interface StoreOperationalConfig {
  pausedUntil?: string | null;
  freeDeliveryMinXof?: number | null;
  slaMinutes?: number;
  schedule?: Record<string, { open: string; close: string; enabled: boolean }>;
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

export function enrichStoreWithMeta(store: any) {
  if (!store) return store;
  const cfg = parseStoreOperationalConfig(store);
  const now = Date.now();
  const pausedUntilMs = cfg.pausedUntil ? new Date(cfg.pausedUntil).getTime() : 0;
  const isTemporarilyPaused = pausedUntilMs > now;
  const effectiveIsOpen = Boolean(store.isOpen) && !isTemporarilyPaused;
  const isFeatured = Boolean(store.isApproved) && Number(store.ratingAvg || 5) >= 4.7;
  const recommendedVehicle = ['GROCERY', 'ELECTRONICS'].includes(String(store.vertical)) ? 'MOTO_CARRO' : 'MOTO';

  return {
    ...store,
    effectiveIsOpen,
    isTemporarilyPaused,
    pausedUntil: isTemporarilyPaused ? cfg.pausedUntil : null,
    freeDeliveryMinXof: cfg.freeDeliveryMinXof,
    slaMinutes: cfg.slaMinutes || 6,
    isFeatured,
    recommendedVehicle,
  };
}

export async function ensureMarketplaceTables(): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(`DO $$ BEGIN CREATE TYPE "StoreVertical" AS ENUM ('RESTAURANT','GROCERY','PHARMACY','ELECTRONICS','COSMETICS','FASHION','GENERAL'); EXCEPTION WHEN duplicate_object THEN null; END $$;`);
    await prisma.$executeRawUnsafe(`DO $$ BEGIN CREATE TYPE "StoreOrderStatus" AS ENUM ('PENDING_PAYMENT','AWAITING_STORE','PREPARING','READY_FOR_PICKUP','DRIVER_ASSIGNED','OUT_FOR_DELIVERY','DELIVERED','CANCELLED_BY_CUSTOMER','CANCELLED_BY_STORE','CANCELLED_TIMEOUT'); EXCEPTION WHEN duplicate_object THEN null; END $$;`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreBrand" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"name" VARCHAR(120) NOT NULL,"slug" VARCHAR(140) UNIQUE NOT NULL,"vertical" "StoreVertical" NOT NULL DEFAULT 'RESTAURANT',"logoUrl" TEXT,"bannerUrl" TEXT,"description" TEXT,"isVerified" BOOLEAN NOT NULL DEFAULT true,"isActive" BOOLEAN NOT NULL DEFAULT true,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "Store" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"ownerPassengerId" UUID NOT NULL,"ownerName" VARCHAR(120) NOT NULL,"ownerPhone" VARCHAR(30) NOT NULL,"whatsappPhone" VARCHAR(30) NOT NULL,"brandId" UUID REFERENCES "StoreBrand"("id") ON DELETE SET NULL,"name" VARCHAR(140) NOT NULL,"slug" VARCHAR(160) UNIQUE NOT NULL,"vertical" "StoreVertical" NOT NULL DEFAULT 'RESTAURANT',"description" TEXT,"logoUrl" TEXT,"bannerUrl" TEXT,"address" VARCHAR(255) NOT NULL,"neighborhood" VARCHAR(100) NOT NULL DEFAULT 'Centro',"city" VARCHAR(80) NOT NULL DEFAULT 'Bissau',"latitude" DOUBLE PRECISION NOT NULL DEFAULT 11.8636,"longitude" DOUBLE PRECISION NOT NULL DEFAULT -15.5977,"isApproved" BOOLEAN NOT NULL DEFAULT false,"isOpen" BOOLEAN NOT NULL DEFAULT true,"acceptsCash" BOOLEAN NOT NULL DEFAULT true,"acceptsOrangeMoney" BOOLEAN NOT NULL DEFAULT true,"acceptsMtnMomo" BOOLEAN NOT NULL DEFAULT false,"payoutProvider" "MobileMoneyProvider" NOT NULL DEFAULT 'ORANGE_MONEY',"payoutPhone" VARCHAR(30) NOT NULL,"payoutAccountName" VARCHAR(120),"commissionRate" DECIMAL(5,2) NOT NULL DEFAULT 12.00,"minOrderXof" DECIMAL(12,2) NOT NULL DEFAULT 1000.00,"deliveryRadiusKm" DOUBLE PRECISION NOT NULL DEFAULT 12.0,"prepTimeMinutes" INTEGER NOT NULL DEFAULT 25,"openHoursJson" TEXT,"walletBalanceXof" DECIMAL(12,2) NOT NULL DEFAULT 0.00,"totalSalesXof" DECIMAL(12,2) NOT NULL DEFAULT 0.00,"ratingAvg" DOUBLE PRECISION NOT NULL DEFAULT 5.0,"ratingCount" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreCategory" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"storeId" UUID NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"name" VARCHAR(100) NOT NULL,"sortOrder" INTEGER NOT NULL DEFAULT 0,"isActive" BOOLEAN NOT NULL DEFAULT true,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreProduct" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"storeId" UUID NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"categoryId" UUID REFERENCES "StoreCategory"("id") ON DELETE SET NULL,"name" VARCHAR(140) NOT NULL,"description" TEXT,"priceXof" DECIMAL(12,2) NOT NULL,"promoPriceXof" DECIMAL(12,2),"imageUrl" TEXT,"isPerishable" BOOLEAN NOT NULL DEFAULT true,"stockQuantity" INTEGER,"isAvailable" BOOLEAN NOT NULL DEFAULT true,"prepTimeMinutes" INTEGER NOT NULL DEFAULT 15,"optionsJson" TEXT,"salesCount" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOrder" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"orderCode" VARCHAR(20) UNIQUE NOT NULL,"storeId" UUID NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"passengerId" UUID NOT NULL,"driverId" UUID,"status" "StoreOrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',"paymentMethod" VARCHAR(30) NOT NULL DEFAULT 'ORANGE_MONEY',"paymentProvider" VARCHAR(30),"paymentPhone" VARCHAR(30),"paymentStatus" VARCHAR(30) NOT NULL DEFAULT 'PENDING',"externalPaymentRef" VARCHAR(120),"subtotalXof" DECIMAL(12,2) NOT NULL,"deliveryFeeXof" DECIMAL(12,2) NOT NULL,"discountXof" DECIMAL(12,2) NOT NULL DEFAULT 0.00,"totalXof" DECIMAL(12,2) NOT NULL,"storeNetXof" DECIMAL(12,2) NOT NULL,"driverFeeXof" DECIMAL(12,2) NOT NULL,"platformFeeXof" DECIMAL(12,2) NOT NULL,"pickupPin" VARCHAR(6) NOT NULL,"deliveryPin" VARCHAR(6) NOT NULL,"deliveryAddress" VARCHAR(255) NOT NULL,"deliveryNeighborhood" VARCHAR(100),"deliveryReference" VARCHAR(160),"deliveryLat" DOUBLE PRECISION NOT NULL,"deliveryLng" DOUBLE PRECISION NOT NULL,"distanceKm" DOUBLE PRECISION NOT NULL DEFAULT 2.0,"customerName" VARCHAR(120) NOT NULL,"customerPhone" VARCHAR(30) NOT NULL,"customerNotes" VARCHAR(255),"cancelReason" VARCHAR(255),"cancelledBy" VARCHAR(30),"refundedAmountXof" DECIMAL(12,2) NOT NULL DEFAULT 0.00,"whatsappNotifiedAt" TIMESTAMP(3),"acceptedAt" TIMESTAMP(3),"readyAt" TIMESTAMP(3),"pickedUpAt" TIMESTAMP(3),"deliveredAt" TIMESTAMP(3),"cancelledAt" TIMESTAMP(3),"ratingStars" INTEGER,"ratingComment" VARCHAR(255),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOrderItem" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"orderId" UUID NOT NULL REFERENCES "StoreOrder"("id") ON DELETE CASCADE,"productId" UUID REFERENCES "StoreProduct"("id") ON DELETE SET NULL,"productName" VARCHAR(140) NOT NULL,"unitPriceXof" DECIMAL(12,2) NOT NULL,"quantity" INTEGER NOT NULL DEFAULT 1,"totalPriceXof" DECIMAL(12,2) NOT NULL,"selectedOptions" TEXT,"notes" VARCHAR(200),"isPerishable" BOOLEAN NOT NULL DEFAULT true);`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StorePayout" ("id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),"storeId" UUID NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"amountXof" DECIMAL(12,2) NOT NULL,"provider" "MobileMoneyProvider" NOT NULL DEFAULT 'ORANGE_MONEY',"destinationPhone" VARCHAR(30) NOT NULL,"status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',"reference" VARCHAR(120),"processedAt" TIMESTAMP(3),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    startSlaTimeoutWatcher();
    console.log('🛍️ [MARKETPLACE] Tabelas e monitoramento SLA verificados.');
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
  const text = [
    `🛍️ *NOVO PEDIDO NÔ BAI 245 — ${order.orderCode}*`,
    `🏪 Loja: *${store.name}*`,
    `👤 Cliente: ${order.customerName} (${order.customerPhone})`,
    `💳 Pagamento: *${order.paymentMethod}* (${order.paymentStatus})`,
    `📍 Entrega: ${order.deliveryAddress}`,
    `⏱️ Aceite rápido em até 6 min para manter o selo Destaque`,
    ``,
    ...lines,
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
  items: Array<{ productId: string; quantity: number; selectedOptions?: string; addonsExtraXof?: number; notes?: string }>;
  deliveryLat?: number;
  deliveryLng?: number;
  couponCode?: string;
}) {
  const store = await prisma.store.findUnique({ where: { id: params.storeId }, include: { products: true } });
  if (!store) throw new Error('Loja ou restaurante não encontrado.');
  if (!store.isApproved) throw new Error('Esta loja ainda está em validação.');

  const enriched = enrichStoreWithMeta(store);
  if (!enriched.effectiveIsOpen) {
    throw new Error(
      enriched.isTemporarilyPaused
        ? 'Esta loja pausou os pedidos temporariamente por alguns minutos.'
        : 'Esta loja está fechada no momento.'
    );
  }
  if (!Array.isArray(params.items) || params.items.length === 0) throw new Error('Adicione pelo menos 1 item.');

  let subtotal = 0,
    maxPrep = store.prepTimeMinutes || 20;
  const normalizedItems: any[] = [];

  for (const reqItem of params.items) {
    const prod = store.products.find((p) => p.id === reqItem.productId);
    if (!prod || !prod.isAvailable) throw new Error('Produto indisponível no momento.');
    const qty = Math.max(1, Math.min(50, Math.floor(Number(reqItem.quantity) || 1)));
    if (prod.stockQuantity !== null && prod.stockQuantity < qty) {
      throw new Error(`Estoque insuficiente para "${prod.name}".`);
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
  if (params.paymentMethod === 'CASH' && !quote.store.acceptsCash) {
    throw new Error('Loja aceita apenas pagamento digital.');
  }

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
        customerNotes: params.customerNotes || null,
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

  const whatsapp = buildStoreWhatsappNotification(createdOrder, quote.store, createdOrder.items);
  emitRealtime('store:new_order', {
    orderId: createdOrder.id,
    storeId: quote.store.id,
    orderCode,
    slaSeconds: (quote.store.slaMinutes || 6) * 60,
  });

  return {
    order: { ...createdOrder, paymentStatus, status: initialStatus, externalPaymentRef },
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
    storeCompensationXof = Math.round(subtotal * 0.85);
    refundXof = totalPaid > 0 ? Math.max(0, totalPaid - storeCompensationXof) : 0;
    restockItems = false;
  } else {
    storeCompensationXof = Math.round(subtotal * 0.05);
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
