import * as crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { Prisma, StoreVertical, MobileMoneyProvider } from '@prisma/client';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { prisma } from '../config/prisma';
import { authenticate } from '../middlewares/authMiddleware';
import { formatPhoneNumber, verifyAndSettlePaymentIntent } from '../services/mobileMoneyService';
import {
  slugifyText,
  quoteStoreOrder,
  createStoreOrder,
  confirmStoreOrderPayment,
  cancelStoreOrderWithRules,
  completeStoreOrderDeliveryWithPin,
  buildStoreWhatsappNotification,
  enrichProductWithMeta,
  enrichStoreWithMeta,
  normalizeWeeklyHours,
  serializeStoreOperationalConfig,
  enforceStoreOrderSlaTimeouts,
  attachOrdersMetadata,
  updateOrderMetadata,
  getOrderChatMessages,
  postOrderChatMessage,
  recordOrderMilestoneSms,
  finalizeMarketplaceOrder,
  requestMerchantStoreDeletion,
  cancelMerchantStoreDeletion,
  adminProcessStoreDeletion,
  extractStoreDeletionRequest,
  assertUniqueStoreName,
} from '../services/marketplaceService';

const marketplaceRoutes = Router();
const getUserId = (req: Request): string => (req as any).user?.id || (req as any).user?.userId || '';
const MARKETPLACE_ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE'];
const isMarketplaceAdmin = (req: Request): boolean => {
  const role = String((req as any).user?.role || (req as any).admin?.role || '').toUpperCase();
  return MARKETPLACE_ADMIN_ROLES.includes(role);
};

function toPublicStoreDto(enriched: any) {
  if (!enriched) return enriched;
  const {
    ownerPassengerId,
    ownerPhone,
    payoutProvider,
    payoutPhone,
    payoutAccountName,
    walletBalanceXof,
    totalSalesXof,
    commissionRate,
    deletionRequest,
    ...publicSafe
  } = enriched;
  return publicSafe;
}

// Storage profissional para fotos de lojas, banners e produtos
const marketplaceUploadDir = path.resolve(process.cwd(), 'uploads', 'marketplace');
fs.mkdirSync(marketplaceUploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, marketplaceUploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '.jpg').toLowerCase() || '.jpg';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.jpg';
    cb(null, `mkt_${Date.now()}_${crypto.randomBytes(12).toString('hex')}${safeExt}`);
  },
});

const uploadMarketplaceImage = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Formato inválido. Envie JPG, PNG ou WEBP.'));
    }
  },
});

// Upload de imagem (Logo, Banner ou Foto de Produto)
marketplaceRoutes.post(
  '/merchant/upload-image',
  authenticate,
  uploadMarketplaceImage.single('image'),
  (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'Nenhuma imagem enviada.' });
      }
      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = req.get('host');
      const relativeUrl = `/uploads/marketplace/${req.file.filename}`;
      const fullUrl = host ? `${proto}://${host}${relativeUrl}` : relativeUrl;
      return res.status(201).json({ success: true, imageUrl: fullUrl, relativeUrl });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Falha no upload da imagem.' });
    }
  }
);

marketplaceRoutes.get('/home', async (_req: Request, res: Response) => {
  try {
    const [brands, stores] = await Promise.all([
      prisma.storeBrand.findMany({ where: { isActive: true }, orderBy: { createdAt: 'desc' }, take: 12 }),
      prisma.store.findMany({
        where: { isApproved: true, NOT: { name: { startsWith: '[ENCERRADA]' } } },
        include: {
          brand: true,
          products: { where: { isAvailable: true }, orderBy: { salesCount: 'desc' }, take: 4 },
        },
        orderBy: [{ isOpen: 'desc' }, { ratingAvg: 'desc' }],
        take: 40,
      }),
    ]);
    res.json({ success: true, brands, stores: stores.map((s) => toPublicStoreDto(enrichStoreWithMeta(s))) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/stores', async (req: Request, res: Response) => {
  try {
    const { vertical, search, brandId, openOnly } = req.query;
    const where: any = { isApproved: true, NOT: { name: { startsWith: '[ENCERRADA]' } } };
    if (vertical && vertical !== 'ALL') where.vertical = String(vertical);
    if (brandId) where.brandId = String(brandId);
    if (openOnly === 'true') where.isOpen = true;
    if (search && String(search).trim()) {
      const q = String(search).trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { neighborhood: { contains: q, mode: 'insensitive' } },
        { products: { some: { name: { contains: q, mode: 'insensitive' }, isAvailable: true } } },
        { products: { some: { optionsJson: { contains: q, mode: 'insensitive' }, isAvailable: true } } },
      ];
    }
    const stores = await prisma.store.findMany({
      where,
      include: { brand: true, products: { where: { isAvailable: true }, take: 3 } },
      orderBy: [{ isOpen: 'desc' }, { ratingAvg: 'desc' }],
    });
    res.json({ success: true, stores: stores.map((s) => toPublicStoreDto(enrichStoreWithMeta(s))) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/stores/:idOrSlug', async (req: Request, res: Response) => {
  try {
    const p = String(req.params.idOrSlug);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p);
    const store = await prisma.store.findFirst({
      where: isUuid
        ? { id: p, isApproved: true, NOT: { name: { startsWith: '[ENCERRADA]' } } }
        : { slug: p, isApproved: true, NOT: { name: { startsWith: '[ENCERRADA]' } } },
      include: {
        brand: true,
        categories: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } },
        products: { orderBy: [{ isAvailable: 'desc' }, { salesCount: 'desc' }] },
      },
    });
    if (!store) return res.status(404).json({ success: false, error: 'Loja não encontrada.' });
    res.json({ success: true, store: toPublicStoreDto(enrichStoreWithMeta(store)) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post(
  '/orders/upload-prescription',
  authenticate,
  uploadMarketplaceImage.single('image'),
  (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'Nenhuma foto da receita enviada.' });
      }
      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = req.get('host');
      const relativeUrl = `/uploads/marketplace/${req.file.filename}`;
      const fullUrl = host ? `${proto}://${host}${relativeUrl}` : relativeUrl;
      return res.status(201).json({ success: true, prescriptionUrl: fullUrl, relativeUrl });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Falha ao enviar receita médica.' });
    }
  }
);

marketplaceRoutes.post('/orders/quote', authenticate, async (req: Request, res: Response) => {
  try {
    const q = await quoteStoreOrder({ ...req.body, passengerId: getUserId(req) });
    res.json({
      success: true,
      subtotalXof: q.subtotalXof,
      deliveryFeeXof: q.deliveryFeeXof,
      baseDeliveryFeeXof: q.baseDeliveryFeeXof,
      freeDeliveryApplied: q.freeDeliveryApplied,
      freeDeliveryMinXof: q.freeDeliveryMinXof,
      discountXof: q.discountXof,
      couponLabel: q.couponLabel,
      requiresPrescription: q.requiresPrescription,
      recommendedVehicle: q.recommendedVehicle,
      totalXof: q.totalXof,
      distanceKm: q.distanceKm,
      etaMinutes: q.etaMinutes,
      paymentOptions: {
        orangeMoney: q.store.acceptsOrangeMoney,
        mtnMomo: q.store.acceptsMtnMomo,
        cash: q.store.acceptsCash,
      },
    });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/orders', authenticate, async (req: Request, res: Response) => {
  try {
    const result = await createStoreOrder({ ...req.body, passengerId: getUserId(req) });
    res.status(201).json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/orders/my', authenticate, async (req: Request, res: Response) => {
  try {
    await enforceStoreOrderSlaTimeouts().catch(() => {});
    const orders = await prisma.storeOrder.findMany({
      where: { passengerId: getUserId(req) },
      include: { store: true, items: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ success: true, orders: await attachOrdersMetadata(orders) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/orders/:id', authenticate, async (req: Request, res: Response) => {
  try {
    const requesterId = getUserId(req);
    const order = await prisma.storeOrder.findUnique({
      where: { id: String(req.params.id) },
      include: { store: true, items: true },
    });
    if (!order) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    const isAllowed =
      order.passengerId === requesterId ||
      order.store?.ownerPassengerId === requesterId ||
      order.driverId === requesterId;
    if (!isAllowed) return res.status(403).json({ success: false, error: 'Acesso negado a este pedido.' });
    const driver = order.driverId
      ? await prisma.driver.findUnique({
          where: { id: order.driverId },
          select: {
            id: true,
            fullName: true,
            phone: true,
            vehicleType: true,
            vehiclePlate: true,
            currentLat: true,
            currentLng: true,
            ratingAvg: true,
          },
        })
      : null;
    res.json({ success: true, order, driver, whatsapp: buildStoreWhatsappNotification(order, order.store, order.items) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/orders/:id/payment-status', authenticate, async (req: Request, res: Response) => {
  try {
    const orderId = String(req.params.id);
    const order = await prisma.storeOrder.findUnique({ where: { id: orderId } });
    if (!order) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    if (order.paymentStatus === 'PAID') {
      return res.json({ success: true, status: 'SUCCESS', paymentStatus: 'PAID', orderStatus: order.status });
    }
    const check = await verifyAndSettlePaymentIntent(order.externalPaymentRef || order.id);
    const fresh = await prisma.storeOrder.findUnique({ where: { id: orderId } });
    return res.json({
      success: true,
      status: fresh?.paymentStatus === 'PAID' ? 'SUCCESS' : check.status,
      paymentStatus: fresh?.paymentStatus || order.paymentStatus,
      orderStatus: fresh?.status || order.status,
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'Erro ao verificar pagamento do pedido.' });
  }
});

marketplaceRoutes.post('/orders/:id/confirm-payment', authenticate, async (req: Request, res: Response) => {
  try {
    res.json({ success: true, order: await confirmStoreOrderPayment(String(req.params.id), req.body?.reference) });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/orders/:id/cancel', authenticate, async (req: Request, res: Response) => {
  try {
    const orderId = String(req.params.id);
    const existingOrder = await prisma.storeOrder.findUnique({ where: { id: orderId } });
    if (!existingOrder) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    if (existingOrder.passengerId !== getUserId(req)) {
      return res.status(403).json({ success: false, error: 'Apenas o comprador pode cancelar este pedido.' });
    }
    res.json({
      success: true,
      ...(await cancelStoreOrderWithRules({
        orderId,
        actor: 'CUSTOMER',
        reason: req.body?.reason,
      })),
    });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/orders/:id/rate', authenticate, async (req: Request, res: Response) => {
  try {
    const orderId = String(req.params.id);
    const requesterId = getUserId(req);
    const stars = Math.max(1, Math.min(5, Math.round(Number(req.body?.stars) || 5)));
    const order = await prisma.storeOrder.findUnique({ where: { id: orderId }, include: { store: true } });
    if (!order) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    if (order.passengerId !== requesterId) {
      return res.status(403).json({ success: false, error: 'Apenas o comprador do pedido pode avaliar a loja.' });
    }
    if (order.status !== 'DELIVERED') {
      return res.status(400).json({ success: false, error: 'Avaliação permitida somente após a entrega.' });
    }
    if (order.ratingStars !== null && order.ratingStars !== undefined) {
      return res.status(400).json({ success: false, error: 'Este pedido já foi avaliado.' });
    }
    const newCount = order.store.ratingCount + 1;
    const newAvg = Number(((order.store.ratingAvg * order.store.ratingCount + stars) / newCount).toFixed(2));
    await prisma.$transaction([
      prisma.storeOrder.update({ where: { id: orderId }, data: { ratingStars: stars, ratingComment: req.body?.comment || null } }),
      prisma.store.update({ where: { id: order.storeId }, data: { ratingAvg: newAvg, ratingCount: newCount } }),
    ]);
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

// Autocadastro da Loja/Restaurante -> NASCE COMO isApproved: false (Exige aprovação Admin)
marketplaceRoutes.post('/merchant/register', authenticate, async (req: Request, res: Response) => {
  try {
    const ownerPassengerId = getUserId(req);
    const passenger = await prisma.passenger.findUnique({ where: { id: ownerPassengerId } });
    if (!passenger) return res.status(404).json({ success: false, error: 'Usuário não encontrado.' });
    const {
      name,
      vertical,
      description,
      logoUrl,
      bannerUrl,
      address,
      neighborhood,
      latitude,
      longitude,
      whatsappPhone,
      payoutProvider,
      payoutPhone,
      payoutAccountName,
      minOrderXof,
      deliveryRadiusKm,
      prepTimeMinutes,
      acceptsCash,
      acceptsOrangeMoney,
      acceptsMtnMomo,
      weeklyHours,
      freeDeliveryMinXof,
      slaMinutes,
      brandId,
      acceptedTerms,
    } = req.body;
    const cleanName = String(name || '').trim();
    const cleanAddress = String(address || '').trim();
    const phoneDigits = String(whatsappPhone || passenger.phone || '').replace(/\D/g, '');
    if (cleanName.length < 3) return res.status(400).json({ success: false, error: 'Nome da loja deve ter pelo menos 3 caracteres.' });
    if (cleanAddress.length < 5) return res.status(400).json({ success: false, error: 'Informe o endereço completo da loja.' });
    if (phoneDigits.length < 7) return res.status(400).json({ success: false, error: 'Informe um número WhatsApp/SMS válido.' });
    if (acceptedTerms === false) return res.status(400).json({ success: false, error: 'É obrigatório aceitar os Termos de Parceria.' });
    const allowedVerticals = ['RESTAURANT', 'GROCERY', 'PHARMACY', 'ELECTRONICS', 'COSMETICS', 'FASHION', 'GENERAL'];
    const safeVertical = allowedVerticals.includes(String(vertical)) ? (vertical as StoreVertical) : 'RESTAURANT';
    const ownedCount = await prisma.store.count({
      where: { ownerPassengerId, NOT: { name: { startsWith: '[ENCERRADA]' } } },
    });
    if (ownedCount >= 3) {
      return res.status(400).json({ success: false, error: 'Limite máximo de 3 estabelecimentos ativos por conta atingido.' });
    }
    await assertUniqueStoreName(cleanName);
    const parsedLat = latitude !== undefined && latitude !== null && latitude !== '' ? Number(latitude) : NaN;
    const parsedLng = longitude !== undefined && longitude !== null && longitude !== '' ? Number(longitude) : NaN;
    const safeLat = Number.isFinite(parsedLat) && parsedLat >= -90 && parsedLat <= 90 ? parsedLat : 11.8636;
    const safeLng = Number.isFinite(parsedLng) && parsedLng >= -180 && parsedLng <= 180 ? parsedLng : -15.5977;
    let finalCash = acceptsCash !== false;
    const finalOrange = acceptsOrangeMoney !== false;
    const finalMtn = Boolean(acceptsMtnMomo);
    if (!finalCash && !finalOrange && !finalMtn) finalCash = true;
    const safePayoutProvider: MobileMoneyProvider = payoutProvider === 'MTN_MOMO' ? 'MTN_MOMO' : 'ORANGE_MONEY';
    const normalizedHours = normalizeWeeklyHours(weeklyHours);
    const initialOpenHoursJson =
      normalizedHours || freeDeliveryMinXof !== undefined || slaMinutes !== undefined
        ? serializeStoreOperationalConfig(null, {
            ...(normalizedHours ? { weeklyHours: normalizedHours } : {}),
            ...(freeDeliveryMinXof !== undefined
              ? { freeDeliveryMinXof: Number(freeDeliveryMinXof) > 0 ? Number(freeDeliveryMinXof) : null }
              : {}),
            ...(slaMinutes !== undefined ? { slaMinutes: Math.max(3, Math.min(20, Number(slaMinutes) || 6)) } : {}),
          })
        : null;
    const store = await prisma.store.create({
      data: {
        ownerPassengerId,
        ownerName: passenger.fullName,
        ownerPhone: passenger.phone,
        whatsappPhone: formatPhoneNumber(whatsappPhone || passenger.phone),
        brandId: brandId || null,
        name: cleanName,
        slug: slugifyText(cleanName),
        vertical: safeVertical,
        description: description ? String(description).trim().slice(0, 500) : null,
        logoUrl: logoUrl || null,
        bannerUrl: bannerUrl || null,
        address: cleanAddress,
        neighborhood: neighborhood || 'Bissau',
        latitude: safeLat,
        longitude: safeLng,
        isApproved: false,
        isOpen: true,
        acceptsCash: finalCash,
        acceptsOrangeMoney: finalOrange,
        acceptsMtnMomo: finalMtn,
        payoutProvider: safePayoutProvider,
        payoutPhone: formatPhoneNumber(payoutPhone || whatsappPhone || passenger.phone),
        payoutAccountName: payoutAccountName ? String(payoutAccountName).trim().slice(0, 120) : passenger.fullName,
        minOrderXof: new Prisma.Decimal(Math.max(0, Number(minOrderXof) || 1000)),
        deliveryRadiusKm: Math.max(1, Math.min(50, Number(deliveryRadiusKm) || 12)),
        prepTimeMinutes: Math.max(5, Math.min(240, Number(prepTimeMinutes) || 25)),
        openHoursJson: initialOpenHoursJson,
        categories: {
          create: [
            { name: 'Destaques', sortOrder: 0 },
            { name: 'Mais Pedidos', sortOrder: 1 },
          ],
        },
      },
      include: { categories: true, products: true, _count: { select: { orders: true } } },
    });
    res.status(201).json({
      success: true,
      requiresApproval: true,
      message: 'Cadastro enviado! Sua loja passará pela aprovação administrativa antes de aparecer para os clientes.',
      store: enrichStoreWithMeta(store),
    });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/merchant/my-stores', authenticate, async (req: Request, res: Response) => {
  try {
    const stores = await prisma.store.findMany({
      where: { ownerPassengerId: getUserId(req), NOT: { name: { startsWith: '[ENCERRADA]' } } },
      include: {
        brand: true,
        categories: { orderBy: { sortOrder: 'asc' } },
        products: { orderBy: { createdAt: 'desc' } },
        _count: { select: { orders: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, stores: stores.map(enrichStoreWithMeta) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.patch('/merchant/stores/:storeId', authenticate, async (req: Request, res: Response) => {
  try {
    const storeId = String(req.params.storeId);
    const existing = await prisma.store.findFirst({ where: { id: storeId, ownerPassengerId: getUserId(req) } });
    if (!existing) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    if (req.body?.name !== undefined) {
      const cleanNextName = String(req.body.name || '').trim();
      if (cleanNextName.length < 3) {
        return res.status(400).json({ success: false, error: 'Nome da loja deve ter pelo menos 3 caracteres.' });
      }
      await assertUniqueStoreName(cleanNextName, storeId);
      req.body.name = cleanNextName;
    }
    const {
      name,
      vertical,
      description,
      logoUrl,
      bannerUrl,
      address,
      neighborhood,
      latitude,
      longitude,
      deliveryRadiusKm,
      isOpen,
      acceptsCash,
      acceptsOrangeMoney,
      acceptsMtnMomo,
      whatsappPhone,
      payoutProvider,
      payoutPhone,
      payoutAccountName,
      minOrderXof,
      prepTimeMinutes,
      freeDeliveryMinXof,
      slaMinutes,
      weeklyHours,
    } = req.body;

    const allowedVerticals = ['RESTAURANT', 'GROCERY', 'PHARMACY', 'ELECTRONICS', 'COSMETICS', 'FASHION', 'GENERAL'];
    const safeVertical = vertical !== undefined && allowedVerticals.includes(String(vertical))
      ? (vertical as StoreVertical)
      : undefined;

    const nextCash = typeof acceptsCash === 'boolean' ? acceptsCash : existing.acceptsCash;
    const nextOrange = typeof acceptsOrangeMoney === 'boolean' ? acceptsOrangeMoney : existing.acceptsOrangeMoney;
    const nextMtn = typeof acceptsMtnMomo === 'boolean' ? acceptsMtnMomo : existing.acceptsMtnMomo;
    if (!nextCash && !nextOrange && !nextMtn) {
      return res.status(400).json({ success: false, error: 'Ative pelo menos uma forma de pagamento.' });
    }

    const parsedLat = latitude !== undefined && latitude !== null && latitude !== '' ? Number(latitude) : NaN;
    const parsedLng = longitude !== undefined && longitude !== null && longitude !== '' ? Number(longitude) : NaN;
    const safeLat = Number.isFinite(parsedLat) && parsedLat >= -90 && parsedLat <= 90 ? parsedLat : undefined;
    const safeLng = Number.isFinite(parsedLng) && parsedLng >= -180 && parsedLng <= 180 ? parsedLng : undefined;

    const normalizedHours = weeklyHours !== undefined ? normalizeWeeklyHours(weeklyHours) : undefined;
    const shouldTouchOpenHours =
      freeDeliveryMinXof !== undefined ||
      slaMinutes !== undefined ||
      normalizedHours !== undefined ||
      (typeof isOpen === 'boolean' && isOpen);
    const nextOpenHoursJson = shouldTouchOpenHours
      ? serializeStoreOperationalConfig(existing.openHoursJson, {
          ...(freeDeliveryMinXof !== undefined
            ? { freeDeliveryMinXof: Number(freeDeliveryMinXof) > 0 ? Number(freeDeliveryMinXof) : null }
            : {}),
          ...(slaMinutes !== undefined ? { slaMinutes: Math.max(3, Math.min(20, Number(slaMinutes) || 6)) } : {}),
          ...(normalizedHours !== undefined ? { weeklyHours: normalizedHours } : {}),
          ...(typeof isOpen === 'boolean' && isOpen ? { pausedUntil: null } : {}),
        })
      : undefined;

    const safePayoutProvider: MobileMoneyProvider | undefined =
      payoutProvider === 'MTN_MOMO'
        ? 'MTN_MOMO'
        : payoutProvider === 'ORANGE_MONEY'
          ? 'ORANGE_MONEY'
          : undefined;

    const store = await prisma.store.update({
      where: { id: storeId },
      data: {
        ...(name !== undefined ? { name, slug: slugifyText(String(name)) } : {}),
        ...(safeVertical !== undefined ? { vertical: safeVertical } : {}),
        ...(description !== undefined ? { description: description ? String(description).trim().slice(0, 500) : null } : {}),
        ...(logoUrl !== undefined ? { logoUrl: logoUrl || null } : {}),
        ...(bannerUrl !== undefined ? { bannerUrl: bannerUrl || null } : {}),
        ...(address !== undefined ? { address: String(address).trim() } : {}),
        ...(neighborhood !== undefined ? { neighborhood: String(neighborhood).trim() || 'Bissau' } : {}),
        ...(safeLat !== undefined ? { latitude: safeLat } : {}),
        ...(safeLng !== undefined ? { longitude: safeLng } : {}),
        ...(deliveryRadiusKm !== undefined
          ? { deliveryRadiusKm: Math.max(1, Math.min(50, Number(deliveryRadiusKm) || 12)) }
          : {}),
        ...(typeof isOpen === 'boolean' ? { isOpen } : {}),
        ...(typeof acceptsCash === 'boolean' ? { acceptsCash } : {}),
        ...(typeof acceptsOrangeMoney === 'boolean' ? { acceptsOrangeMoney } : {}),
        ...(typeof acceptsMtnMomo === 'boolean' ? { acceptsMtnMomo } : {}),
        ...(whatsappPhone ? { whatsappPhone: formatPhoneNumber(whatsappPhone) } : {}),
        ...(safePayoutProvider ? { payoutProvider: safePayoutProvider } : {}),
        ...(payoutPhone ? { payoutPhone: formatPhoneNumber(payoutPhone) } : {}),
        ...(payoutAccountName !== undefined
          ? { payoutAccountName: payoutAccountName ? String(payoutAccountName).trim().slice(0, 120) : null }
          : {}),
        ...(minOrderXof !== undefined ? { minOrderXof: new Prisma.Decimal(Math.max(0, Number(minOrderXof) || 0)) } : {}),
        ...(prepTimeMinutes !== undefined
          ? { prepTimeMinutes: Math.max(5, Math.min(240, Number(prepTimeMinutes) || 25)) }
          : {}),
        ...(nextOpenHoursJson !== undefined ? { openHoursJson: nextOpenHoursJson } : {}),
      },
      include: {
        brand: true,
        categories: { orderBy: { sortOrder: 'asc' } },
        products: { orderBy: { createdAt: 'desc' } },
        _count: { select: { orders: true } },
      },
    });
    res.json({ success: true, store: enrichStoreWithMeta(store) });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

// ================= CRUD DE CATEGORIAS DO CARDAPIO / CATALOGO =================
marketplaceRoutes.post('/merchant/stores/:storeId/categories', authenticate, async (req: Request, res: Response) => {
  try {
    const storeId = String(req.params.storeId);
    const existing = await prisma.store.findFirst({ where: { id: storeId, ownerPassengerId: getUserId(req) } });
    if (!existing) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    const cleanName = String(req.body?.name || '').trim().slice(0, 60);
    if (cleanName.length < 2) {
      return res.status(400).json({ success: false, error: 'Nome da categoria deve ter pelo menos 2 caracteres.' });
    }
    const existingCats = await prisma.storeCategory.findMany({ where: { storeId } });
    if (existingCats.some((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      return res.status(400).json({ success: false, error: 'Já existe uma categoria com esse nome.' });
    }
    const maxSort = existingCats.reduce((acc, c) => Math.max(acc, c.sortOrder || 0), 0);
    const category = await prisma.storeCategory.create({
      data: {
        storeId,
        name: cleanName,
        sortOrder: req.body?.sortOrder !== undefined ? Number(req.body.sortOrder) : maxSort + 1,
        isActive: true,
      },
    });
    res.status(201).json({ success: true, category });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.patch('/merchant/categories/:categoryId', authenticate, async (req: Request, res: Response) => {
  try {
    const categoryId = String(req.params.categoryId);
    const cat = await prisma.storeCategory.findUnique({ where: { id: categoryId }, include: { store: true } });
    if (!cat || cat.store.ownerPassengerId !== getUserId(req)) {
      return res.status(403).json({ success: false, error: 'Acesso negado.' });
    }
    const cleanName = req.body?.name !== undefined ? String(req.body.name || '').trim().slice(0, 60) : undefined;
    if (cleanName !== undefined && cleanName.length < 2) {
      return res.status(400).json({ success: false, error: 'Nome inválido.' });
    }
    const category = await prisma.storeCategory.update({
      where: { id: categoryId },
      data: {
        ...(cleanName !== undefined ? { name: cleanName } : {}),
        ...(req.body?.sortOrder !== undefined ? { sortOrder: Number(req.body.sortOrder) || 0 } : {}),
        ...(typeof req.body?.isActive === 'boolean' ? { isActive: req.body.isActive } : {}),
      },
    });
    res.json({ success: true, category });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.delete('/merchant/categories/:categoryId', authenticate, async (req: Request, res: Response) => {
  try {
    const categoryId = String(req.params.categoryId);
    const cat = await prisma.storeCategory.findUnique({ where: { id: categoryId }, include: { store: true } });
    if (!cat || cat.store.ownerPassengerId !== getUserId(req)) {
      return res.status(403).json({ success: false, error: 'Acesso negado.' });
    }
    await prisma.storeCategory.delete({ where: { id: categoryId } });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/merchant/stores/:storeId/products', authenticate, async (req: Request, res: Response) => {
  try {
    const storeId = String(req.params.storeId);
    const existing = await prisma.store.findFirst({ where: { id: storeId, ownerPassengerId: getUserId(req) } });
    if (!existing) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    const {
      categoryId,
      name,
      description,
      priceXof,
      promoPriceXof,
      imageUrl,
      isPerishable,
      isAvailable,
      stockQuantity,
      prepTimeMinutes,
      optionsJson,
    } = req.body;
    const numericPrice = Number(priceXof);
    const numericPromo = promoPriceXof !== undefined && promoPriceXof !== null && promoPriceXof !== '' ? Number(promoPriceXof) : null;
    if (!name || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({ success: false, error: 'Informe nome e preço válido.' });
    }
    if (numericPromo !== null && (!Number.isFinite(numericPromo) || numericPromo <= 0 || numericPromo >= numericPrice)) {
      return res.status(400).json({ success: false, error: 'O preço promocional deve ser menor que o preço normal.' });
    }
    if (categoryId) {
      const cat = await prisma.storeCategory.findFirst({ where: { id: String(categoryId), storeId } });
      if (!cat) return res.status(400).json({ success: false, error: 'Categoria inválida para esta loja.' });
    }
    const product = await prisma.storeProduct.create({
      data: {
        storeId,
        categoryId: categoryId || null,
        name: String(name).trim().slice(0, 140),
        description: description ? String(description).trim() : null,
        priceXof: new Prisma.Decimal(numericPrice),
        promoPriceXof: numericPromo !== null ? new Prisma.Decimal(numericPromo) : null,
        imageUrl: imageUrl || null,
        isPerishable:
          typeof isPerishable === 'boolean'
            ? isPerishable
            : ['RESTAURANT', 'GROCERY'].includes(existing.vertical),
        isAvailable: typeof isAvailable === 'boolean' ? isAvailable : true,
        stockQuantity:
          stockQuantity !== undefined && stockQuantity !== null && stockQuantity !== ''
            ? Math.max(0, Math.floor(Number(stockQuantity)))
            : null,
        prepTimeMinutes: Math.max(1, Math.min(240, Number(prepTimeMinutes) || 15)),
        optionsJson: optionsJson || null,
      },
    });
    res.status(201).json({ success: true, product: enrichProductWithMeta(product) });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.patch('/merchant/products/:productId', authenticate, async (req: Request, res: Response) => {
  try {
    const productId = String(req.params.productId);
    const prod = await prisma.storeProduct.findUnique({ where: { id: productId }, include: { store: true } });
    if (!prod || prod.store.ownerPassengerId !== getUserId(req)) {
      return res.status(403).json({ success: false, error: 'Acesso negado.' });
    }
    const {
      categoryId,
      name,
      description,
      priceXof,
      promoPriceXof,
      imageUrl,
      isAvailable,
      isPerishable,
      stockQuantity,
      prepTimeMinutes,
      optionsJson,
    } = req.body;
    const effectivePrice = priceXof !== undefined ? Number(priceXof) : Number(prod.priceXof);
    if (priceXof !== undefined && (!Number.isFinite(effectivePrice) || effectivePrice <= 0)) {
      return res.status(400).json({ success: false, error: 'Preço inválido.' });
    }
    const parsedPromo =
      promoPriceXof === undefined
        ? undefined
        : promoPriceXof === null || promoPriceXof === '' || Number(promoPriceXof) <= 0
          ? null
          : Number(promoPriceXof);
    if (parsedPromo !== undefined && parsedPromo !== null && parsedPromo >= effectivePrice) {
      return res.status(400).json({ success: false, error: 'O preço promocional deve ser menor que o preço normal.' });
    }
    if (categoryId !== undefined && categoryId !== null && categoryId !== '') {
      const cat = await prisma.storeCategory.findFirst({ where: { id: String(categoryId), storeId: prod.storeId } });
      if (!cat) return res.status(400).json({ success: false, error: 'Categoria inválida para esta loja.' });
    }
    const product = await prisma.storeProduct.update({
      where: { id: productId },
      data: {
        ...(categoryId !== undefined ? { categoryId: categoryId ? String(categoryId) : null } : {}),
        ...(name !== undefined ? { name: String(name).trim().slice(0, 140) } : {}),
        ...(description !== undefined ? { description: description ? String(description).trim() : null } : {}),
        ...(priceXof !== undefined ? { priceXof: new Prisma.Decimal(effectivePrice) } : {}),
        ...(parsedPromo !== undefined ? { promoPriceXof: parsedPromo === null ? null : new Prisma.Decimal(parsedPromo) } : {}),
        ...(imageUrl !== undefined ? { imageUrl: imageUrl || null } : {}),
        ...(typeof isAvailable === 'boolean' ? { isAvailable } : {}),
        ...(typeof isPerishable === 'boolean' ? { isPerishable } : {}),
        ...(prepTimeMinutes !== undefined ? { prepTimeMinutes: Math.max(1, Math.min(240, Number(prepTimeMinutes) || 15)) } : {}),
        ...(stockQuantity !== undefined
          ? {
              stockQuantity:
                stockQuantity === null || stockQuantity === ''
                  ? null
                  : Math.max(0, Math.floor(Number(stockQuantity))),
            }
          : {}),
        ...(optionsJson !== undefined ? { optionsJson } : {}),
      },
    });
    res.json({ success: true, product: enrichProductWithMeta(product) });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.delete('/merchant/products/:productId', authenticate, async (req: Request, res: Response) => {
  try {
    const productId = String(req.params.productId);
    const prod = await prisma.storeProduct.findUnique({ where: { id: productId }, include: { store: true } });
    if (!prod || prod.store.ownerPassengerId !== getUserId(req)) {
      return res.status(403).json({ success: false, error: 'Acesso negado.' });
    }
    await prisma.storeProduct.delete({ where: { id: productId } });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/merchant/stores/:storeId/pause', authenticate, async (req: Request, res: Response) => {
  try {
    const storeId = String(req.params.storeId);
    const existing = await prisma.store.findFirst({ where: { id: storeId, ownerPassengerId: getUserId(req) } });
    if (!existing) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    const minutes = Math.max(0, Math.min(240, Number(req.body?.minutes) || 0));
    const pausedUntil = minutes > 0 ? new Date(Date.now() + minutes * 60 * 1000).toISOString() : null;
    const nextJson = serializeStoreOperationalConfig(existing.openHoursJson, { pausedUntil });
    const store = await prisma.store.update({
      where: { id: storeId },
      data: { openHoursJson: nextJson, ...(minutes === 0 ? { isOpen: true } : {}) },
    });
    res.json({ success: true, store: enrichStoreWithMeta(store) });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/merchant/stores/:storeId/orders', authenticate, async (req: Request, res: Response) => {
  try {
    const storeId = String(req.params.storeId);
    const store = await prisma.store.findFirst({ where: { id: storeId, ownerPassengerId: getUserId(req) } });
    if (!store) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    await enforceStoreOrderSlaTimeouts(storeId).catch(() => {});
    const orders = await prisma.storeOrder.findMany({
      where: { storeId },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ success: true, orders: await attachOrdersMetadata(orders) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.patch('/merchant/orders/:orderId/serial', authenticate, async (req: Request, res: Response) => {
  try {
    const orderId = String(req.params.orderId);
    const serialNumber = String(req.body?.serialNumber || '').trim();
    const order = await prisma.storeOrder.findUnique({ where: { id: orderId }, include: { store: true } });
    if (!order || order.store.ownerPassengerId !== getUserId(req)) {
      return res.status(403).json({ success: false, error: 'Acesso negado.' });
    }
    const metadata = await updateOrderMetadata(orderId, { serialNumber });
    res.json({ success: true, metadata });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/merchant/orders/:orderId/accept', authenticate, async (req: Request, res: Response) => {
  try {
    const order = await prisma.storeOrder.findUnique({ where: { id: String(req.params.orderId) }, include: { store: true } });
    if (!order || order.store.ownerPassengerId !== getUserId(req)) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    res.json({
      success: true,
      order: await prisma.storeOrder.update({
        where: { id: order.id },
        data: { status: 'PREPARING', acceptedAt: new Date() },
        include: { items: true, store: true },
      }),
    });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/merchant/orders/:orderId/ready', authenticate, async (req: Request, res: Response) => {
  try {
    const order = await prisma.storeOrder.findUnique({ where: { id: String(req.params.orderId) }, include: { store: true } });
    if (!order || order.store.ownerPassengerId !== getUserId(req)) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    res.json({
      success: true,
      order: await prisma.storeOrder.update({
        where: { id: order.id },
        data: { status: order.driverId ? 'DRIVER_ASSIGNED' : 'READY_FOR_PICKUP', readyAt: new Date() },
        include: { items: true, store: true },
      }),
    });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/merchant/orders/:orderId/cancel', authenticate, async (req: Request, res: Response) => {
  try {
    const order = await prisma.storeOrder.findUnique({ where: { id: String(req.params.orderId) }, include: { store: true } });
    if (!order || order.store.ownerPassengerId !== getUserId(req)) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    res.json({ success: true, ...(await cancelStoreOrderWithRules({ orderId: order.id, actor: 'STORE', reason: req.body?.reason })) });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/merchant/stores/:storeId/payouts', authenticate, async (req: Request, res: Response) => {
  try {
    const storeId = String(req.params.storeId);
    const userId = getUserId(req);
    const store = await prisma.store.findFirst({ where: { id: storeId, ownerPassengerId: userId } });
    if (!store) return res.status(403).json({ success: false, error: 'Acesso negado.' });

    const destPhone = String(store.payoutPhone || '').trim();
    if (destPhone.replace(/\D/g, '').length < 7) {
      return res.status(400).json({
        success: false,
        error: 'Configure um telefone de repasse válido em Minha Loja antes de sacar.',
      });
    }

    const rawAmount = req.body?.amountXof;
    const parsedAmount =
      rawAmount === undefined
        ? Math.floor(Number(store.walletBalanceXof))
        : rawAmount === null || rawAmount === ''
          ? NaN
          : Math.floor(Number(rawAmount));

    if (!Number.isFinite(parsedAmount) || parsedAmount < 1000) {
      return res.status(400).json({ success: false, error: 'Valor mínimo para saque é 1.000 XOF.' });
    }

    const amountDec = new Prisma.Decimal(parsedAmount);
    const payout = await prisma.$transaction(async (tx) => {
      const debited = await tx.store.updateMany({
        where: {
          id: storeId,
          ownerPassengerId: userId,
          walletBalanceXof: { gte: amountDec },
        },
        data: {
          walletBalanceXof: { decrement: amountDec },
        },
      });
      if (debited.count !== 1) {
        throw new Error('INSUFFICIENT_BALANCE');
      }
      return tx.storePayout.create({
        data: {
          storeId,
          amountXof: amountDec,
          provider: store.payoutProvider,
          destinationPhone: destPhone,
          status: 'PROCESSING',
          reference: `PAYOUT-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        },
      });
    });

    res.status(201).json({ success: true, payout });
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_BALANCE') {
      return res.status(400).json({ success: false, error: 'Saldo insuficiente.' });
    }
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/driver/available', authenticate, async (_req: Request, res: Response) => {
  try {
    const orders = await prisma.storeOrder.findMany({
      where: { driverId: null, status: { in: ['PREPARING', 'READY_FOR_PICKUP'] } },
      include: { store: true, items: true },
      orderBy: { createdAt: 'asc' },
      take: 25,
    });
    res.json({ success: true, orders });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/driver/active', authenticate, async (req: Request, res: Response) => {
  try {
    const order = await prisma.storeOrder.findFirst({
      where: { driverId: getUserId(req), status: { in: ['PREPARING', 'READY_FOR_PICKUP', 'DRIVER_ASSIGNED', 'OUT_FOR_DELIVERY'] } },
      include: { store: true, items: true },
      orderBy: { updatedAt: 'desc' },
    });
    res.json({ success: true, order });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/driver/orders/:orderId/accept', authenticate, async (req: Request, res: Response) => {
  try {
    const orderId = String(req.params.orderId);
    const order = await prisma.storeOrder.findUnique({ where: { id: orderId } });
    if (!order || order.driverId) return res.status(409).json({ success: false, error: 'Entrega já aceita.' });
    const updated = await prisma.storeOrder.update({
      where: { id: orderId },
      data: { driverId: getUserId(req), status: order.status === 'READY_FOR_PICKUP' ? 'DRIVER_ASSIGNED' : order.status },
      include: { store: true, items: true },
    });
    res.json({ success: true, order: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/driver/orders/:orderId/pickup', authenticate, async (req: Request, res: Response) => {
  try {
    const order = await prisma.storeOrder.findUnique({ where: { id: String(req.params.orderId) } });
    if (!order || order.driverId !== getUserId(req)) return res.status(403).json({ success: false, error: 'Acesso negado.' });
    if (String(order.pickupPin).trim() !== String(req.body?.pickupPin || '').trim()) {
      return res.status(400).json({ success: false, error: 'PIN de retirada incorreto.' });
    }
    res.json({
      success: true,
      order: await prisma.storeOrder.update({
        where: { id: order.id },
        data: { status: 'OUT_FOR_DELIVERY', pickedUpAt: new Date() },
        include: { store: true, items: true },
      }),
    });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/driver/orders/:orderId/deliver', authenticate, async (req: Request, res: Response) => {
  try {
    res.json({
      success: true,
      order: await completeStoreOrderDeliveryWithPin({
        orderId: String(req.params.orderId),
        driverId: getUserId(req),
        deliveryPin: String(req.body?.deliveryPin || ''),
      }),
    });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.get('/admin/overview', authenticate, async (req: Request, res: Response) => {
  try {
    if (!isMarketplaceAdmin(req)) {
      return res.status(403).json({ success: false, error: 'Acesso restrito à equipe administrativa.' });
    }
    const [stores, brands, orders, payouts] = await Promise.all([
      prisma.store.findMany({
        include: {
          brand: true,
          products: { orderBy: { createdAt: 'desc' } },
          _count: { select: { products: true, orders: true } },
        },
        orderBy: [{ isApproved: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.storeBrand.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.storeOrder.findMany({ include: { store: true, items: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.storePayout.findMany({ include: { store: true }, orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    const enrichedStores = stores.map((s) => enrichStoreWithMeta(s));
    const activeStores = enrichedStores.filter((s) => !s.isDeleted);
    const deletedStoresCount = enrichedStores.filter((s) => Boolean(s.isDeleted)).length;
    const delivered = orders.filter((o) => o.status === 'DELIVERED');
    const pendingApproval = activeStores.filter((s) => !s.isApproved).length;
    const pendingDeletionRequests = activeStores.filter((s) => Boolean(s.deletionRequest)).length;
    res.json({
      success: true,
      stats: {
        totalStores: activeStores.length,
        deletedStores: deletedStoresCount,
        pendingApproval,
        pendingDeletionRequests,
        openStores: activeStores.filter((s) => s.isOpen && s.isApproved && !s.deletionRequest).length,
        totalBrands: brands.length,
        totalOrders: orders.length,
        gmvXof: delivered.reduce((a, o) => a + Number(o.totalXof), 0),
        platformCommissionXof: delivered.reduce((a, o) => a + Number(o.platformFeeXof), 0),
      },
      stores: enrichedStores,
      brands,
      orders,
      payouts,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.patch('/admin/stores/:storeId/approve', authenticate, async (req: Request, res: Response) => {
  try {
    if (!isMarketplaceAdmin(req)) {
      return res.status(403).json({ success: false, error: 'Acesso restrito à equipe administrativa.' });
    }
    const targetStore = await prisma.store.findUnique({ where: { id: String(req.params.storeId) } });
    if (!targetStore) return res.status(404).json({ success: false, error: 'Loja não encontrada.' });
    if (enrichStoreWithMeta(targetStore).isDeleted) {
      return res.status(400).json({ success: false, error: 'Esta loja já foi excluída e está no histórico administrativo.' });
    }
    const { isApproved, commissionRate, acceptsMtnMomo } = req.body;
    const store = await prisma.store.update({
      where: { id: String(req.params.storeId) },
      data: {
        ...(typeof isApproved === 'boolean' ? { isApproved } : {}),
        ...(commissionRate !== undefined ? { commissionRate: new Prisma.Decimal(Number(commissionRate)) } : {}),
        ...(typeof acceptsMtnMomo === 'boolean' ? { acceptsMtnMomo } : {}),
      },
    });
    res.json({ success: true, store });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.post('/admin/brands', authenticate, async (req: Request, res: Response) => {
  try {
    if (!isMarketplaceAdmin(req)) {
      return res.status(403).json({ success: false, error: 'Acesso restrito à equipe administrativa.' });
    }
    const { name, vertical, description, logoUrl, bannerUrl } = req.body;
    if (!name) return res.status(400).json({ success: false, error: 'Informe o nome da marca.' });
    const brand = await prisma.storeBrand.create({
      data: {
        name: String(name).trim(),
        slug: slugifyText(String(name)),
        vertical: (vertical as StoreVertical) || 'RESTAURANT',
        description: description || null,
        logoUrl: logoUrl || null,
        bannerUrl: bannerUrl || null,
      },
    });
    res.status(201).json({ success: true, brand });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

marketplaceRoutes.patch('/admin/payouts/:payoutId', authenticate, async (req: Request, res: Response) => {
  try {
    if (!isMarketplaceAdmin(req)) {
      return res.status(403).json({ success: false, error: 'Acesso restrito à equipe administrativa.' });
    }
    const payout = await prisma.storePayout.update({
      where: { id: String(req.params.payoutId) },
      data: {
        status: req.body?.status || 'COMPLETED',
        reference: req.body?.reference || `MM-${Date.now()}`,
        processedAt: new Date(),
      },
    });
    res.json({ success: true, payout });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message });
  }
});

// Chat auditável do pedido (Cliente <-> Loja <-> Entregador)
marketplaceRoutes.get('/orders/:orderId/messages', authenticate, async (req, res) => {
  try {
    const data = await getOrderChatMessages(
      String(req.params.orderId),
      req.user!.id,
      isMarketplaceAdmin(req)
    );
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message || 'Erro ao carregar mensagens.' });
  }
});

marketplaceRoutes.post('/orders/:orderId/messages', authenticate, async (req, res) => {
  try {
    const data = await postOrderChatMessage(
      String(req.params.orderId),
      req.user!.id,
      req.body?.text,
      isMarketplaceAdmin(req)
    );
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message || 'Erro ao enviar mensagem.' });
  }
});

// Finalizar / Confirmar Entrega do Pedido (via PIN de 4 dígitos ou confirmação do cliente)
marketplaceRoutes.post('/orders/:orderId/complete', authenticate, async (req, res) => {
  try {
    const order = await finalizeMarketplaceOrder(
      String(req.params.orderId),
      req.user!.id,
      req.body?.deliveryPin,
      isMarketplaceAdmin(req)
    );
    res.json({ success: true, order });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message || 'Erro ao finalizar pedido.' });
  }
});

// Auditoria administrativa completa de mensagens e logs SMS de qualquer pedido
marketplaceRoutes.get('/admin/orders/:orderId/audit', authenticate, async (req, res) => {
  try {
    if (!isMarketplaceAdmin(req)) {
      return res.status(403).json({ success: false, error: 'Acesso restrito ao administrador.' });
    }
    const data = await getOrderChatMessages(String(req.params.orderId), req.user!.id, true);
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message || 'Erro na auditoria.' });
  }
});


// Lojista solicita exclusão/encerramento da própria loja
marketplaceRoutes.post('/merchant/stores/:storeId/request-deletion', authenticate, async (req, res) => {
  try {
    const store = await requestMerchantStoreDeletion(
      getUserId(req),
      String(req.params.storeId),
      req.body?.reason
    );
    res.json({ success: true, store });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message || 'Erro ao solicitar exclusão da loja.' });
  }
});

// Lojista cancela pedido de exclusão pendente
marketplaceRoutes.post('/merchant/stores/:storeId/cancel-deletion', authenticate, async (req, res) => {
  try {
    const store = await cancelMerchantStoreDeletion(getUserId(req), String(req.params.storeId));
    res.json({ success: true, store });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message || 'Erro ao cancelar solicitação.' });
  }
});

// Administrador processa a exclusão solicitada pelo lojista
marketplaceRoutes.post('/admin/stores/:storeId/process-deletion', authenticate, async (req, res) => {
  try {
    if (!isMarketplaceAdmin(req)) {
      return res.status(403).json({ success: false, error: 'Acesso restrito ao administrador.' });
    }
    const action = req.body?.action === 'REJECT_REQUEST' ? 'REJECT_REQUEST' : 'APPROVE_DELETE';
    const adminActor = String((req as any).admin?.name || (req as any).admin?.email || (req as any).user?.email || 'Administrador');
    const result = await adminProcessStoreDeletion(String(req.params.storeId), action, adminActor);
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message || 'Erro ao processar exclusão.' });
  }
});

export default marketplaceRoutes;
