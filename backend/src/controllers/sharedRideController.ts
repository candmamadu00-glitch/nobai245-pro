import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import {
  buildDriverSharedGroupPayload,
  emitSharedGroupUpdate,
  getDefaultVehicleSeats,
  getEffectiveMaxSeats,
  getSharedRidePolicy,
} from '../services/sharedRideService';

export const getSharedPolicy = async (_req: Request, res: Response): Promise<void> => {
  try {
    const policy = await getSharedRidePolicy();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({ success: true, policy });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Erro ao carregar politica de corrida partilhada.' });
  }
};

export const getDriverSharedGroup = async (req: Request, res: Response): Promise<void> => {
  try {
    const driverId = (req as any).user?.id;
    if (!driverId) {
      res.status(401).json({ success: false, error: 'Motorista nao autenticado.' });
      return;
    }

    const activeGroup = await prisma.sharedTripGroup.findFirst({
      where: {
        driverId,
        status: { in: ['OPEN', 'FULL'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    if (!activeGroup) {
      res.json({ success: true, group: null });
      return;
    }

    const payload = await buildDriverSharedGroupPayload(activeGroup.id);
    res.json({ success: true, group: payload });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Erro ao buscar grupo partilhado.' });
  }
};

export const toggleDriverSharedGroup = async (req: Request, res: Response): Promise<void> => {
  try {
    const driverId = (req as any).user?.id;
    if (!driverId) {
      res.status(401).json({ success: false, error: 'Motorista nao autenticado.' });
      return;
    }

    const activeGroup = await prisma.sharedTripGroup.findFirst({
      where: {
        driverId,
        status: { in: ['OPEN', 'FULL'] },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!activeGroup) {
      res.status(404).json({ success: false, error: 'Nenhum grupo partilhado ativo encontrado.' });
      return;
    }

    const nextAccepting =
      typeof req.body?.acceptingMore === 'boolean'
        ? req.body.acceptingMore
        : !activeGroup.acceptingMore;

    await prisma.sharedTripGroup.update({
      where: { id: activeGroup.id },
      data: { acceptingMore: nextAccepting },
    });

    await emitSharedGroupUpdate(activeGroup.id);
    const updatedPayload = await buildDriverSharedGroupPayload(activeGroup.id);
    res.json({ success: true, group: updatedPayload });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Erro ao atualizar embarques da viagem.' });
  }
};

export const getDriverSharedPreference = async (req: Request, res: Response): Promise<void> => {
  try {
    const driverId = (req as any).user?.id;
    if (!driverId) {
      res.status(401).json({ success: false, error: 'Motorista nao autenticado.' });
      return;
    }

    const driver = await prisma.driver.findUnique({
      where: { id: driverId },
      select: { vehicleType: true, vehicleSeats: true, acceptsSharedRides: true },
    });

    if (!driver) {
      res.status(404).json({ success: false, error: 'Motorista nao encontrado.' });
      return;
    }

    const policy = await getSharedRidePolicy();
    const effectiveSeats = getEffectiveMaxSeats(driver.vehicleType, driver.vehicleSeats);

    res.json({
      success: true,
      preference: {
        vehicleType: driver.vehicleType,
        acceptsSharedRides: driver.vehicleType === 'MOTO' ? false : Boolean(driver.acceptsSharedRides),
        vehicleSeats: effectiveSeats,
        defaultSeats: getDefaultVehicleSeats(driver.vehicleType),
        categoryEligible: driver.vehicleType !== 'MOTO' && policy.allowedCategories.includes(String(driver.vehicleType)),
        policyEnabled: policy.enabled,
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Erro ao buscar preferencias.' });
  }
};

export const updateDriverSharedPreference = async (req: Request, res: Response): Promise<void> => {
  try {
    const driverId = (req as any).user?.id;
    if (!driverId) {
      res.status(401).json({ success: false, error: 'Motorista nao autenticado.' });
      return;
    }

    const driver = await prisma.driver.findUnique({
      where: { id: driverId },
      select: { vehicleType: true, vehicleSeats: true, acceptsSharedRides: true },
    });

    if (!driver) {
      res.status(404).json({ success: false, error: 'Motorista nao encontrado.' });
      return;
    }

    const updateData: { acceptsSharedRides?: boolean; vehicleSeats?: number } = {};
    if (typeof req.body?.acceptsSharedRides === 'boolean') {
      updateData.acceptsSharedRides = driver.vehicleType === 'MOTO' ? false : req.body.acceptsSharedRides;
    }

    if (req.body?.vehicleSeats !== undefined && req.body?.vehicleSeats !== null) {
      const parsed = Math.floor(Number(req.body.vehicleSeats));
      const maxCap = driver.vehicleType === 'TOCA_TOCA' ? 30 : driver.vehicleType === 'MOTO_CARRO' ? 4 : 8;
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > maxCap) {
        res.status(400).json({ success: false, error: `Lugares invalidos para esta categoria (1 a ${maxCap}).` });
        return;
      }
      updateData.vehicleSeats = parsed;
    }

    const updated = await prisma.driver.update({
      where: { id: driverId },
      data: updateData,
      select: { vehicleType: true, vehicleSeats: true, acceptsSharedRides: true },
    });

    res.json({
      success: true,
      preference: {
        vehicleType: updated.vehicleType,
        acceptsSharedRides: updated.vehicleType === 'MOTO' ? false : Boolean(updated.acceptsSharedRides),
        vehicleSeats: getEffectiveMaxSeats(updated.vehicleType, updated.vehicleSeats),
        defaultSeats: getDefaultVehicleSeats(updated.vehicleType),
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Erro ao salvar preferencias de corrida partilhada.' });
  }
};

export const updateSharedPolicyAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const data: Record<string, any> = {};
    if (typeof req.body?.enabled === 'boolean') data.sharedRidesEnabled = req.body.enabled;
    if (req.body?.discountPercent !== undefined) {
      data.sharedDiscountPercent = Math.min(60, Math.max(5, Math.round(Number(req.body.discountPercent))));
    }
    if (req.body?.maxSeatsPerBooking !== undefined) {
      data.sharedMaxSeatsPerBooking = Math.min(4, Math.max(1, Math.round(Number(req.body.maxSeatsPerBooking))));
    }
    if (req.body?.maxPickupDetourKm !== undefined) {
      data.sharedMaxPickupDetourKm = Math.min(5, Math.max(0.3, Number(req.body.maxPickupDetourKm)));
    }
    if (req.body?.maxDetourMinutes !== undefined) {
      data.sharedMaxDetourMinutes = Math.min(25, Math.max(2, Math.round(Number(req.body.maxDetourMinutes))));
    }
    if (req.body?.waitLimitMinutes !== undefined) {
      data.sharedWaitLimitMinutes = Math.min(10, Math.max(1, Math.round(Number(req.body.waitLimitMinutes))));
    }
    if (Array.isArray(req.body?.allowedCategories)) {
      const valid = ['TAXI', 'PARTICULAR', 'MOTO_CARRO', 'TOCA_TOCA'];
      const filtered = req.body.allowedCategories
        .map((c: any) => String(c || '').toUpperCase())
        .filter((c: string) => valid.includes(c));
      if (filtered.length > 0) data.sharedAllowedCategories = Array.from(new Set(filtered));
    }

    await prisma.systemConfig.upsert({
      where: { id: 'bai245-system-config' },
      update: data,
      create: { id: 'bai245-system-config', ...data },
    });

    const policy = await getSharedRidePolicy();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({ success: true, policy });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Erro ao atualizar regras de corrida partilhada.' });
  }
};

export const listActiveSharedGroupsAdmin = async (_req: Request, res: Response): Promise<void> => {
  try {
    const groups = await prisma.sharedTripGroup.findMany({
      where: { status: { in: ['OPEN', 'FULL'] } },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      select: { id: true },
    });
    const payloads = (
      await Promise.all(groups.map((g) => buildDriverSharedGroupPayload(g.id).catch(() => null)))
    ).filter(Boolean);
    res.json({ success: true, groups: payloads });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Erro ao listar grupos partilhados.' });
  }
};