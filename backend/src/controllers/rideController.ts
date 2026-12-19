import { isLaunchPromoActive, ensureDriverLaunchPromoTopUp } from '../services/promoLaunchService';
import { blockUserPairing, getBlockedCounterpartIds } from '../services/safetyService';
import { Request, Response } from 'express';
import { safeRedis, getIo } from '../server';
import { prisma } from '../config/prisma';
import {
  calculateRidePrice,
  createRideAndInitiateEscrow,
  acceptRideLogic,
  driverArrivedLogic,
  startRideLogic,
  finalizeRideAndCharge,
  cancelRideLogic,
  calculateDistance
} from '../services/rideService';
import { sendPushNotification, PUSH_CHANNELS } from '../services/pushNotifications';
import { getRouteDistanceAndDuration, submitRatingLogic } from '../services/rideService';
import { refundPassengerOnCancellation } from '../services/mobileMoneyService';
import {
  buildDriverSharedGroupPayload,
  buildPassengerSharedSummary,
  computeSharedPriceXof,
  findCompatibleSharedGroupDrivers,
  getEffectiveMaxSeats,
  getSharedRidePolicy,
  isCategoryEligibleForShared,
} from '../services/sharedRideService';

// -----------------------------------------------------------------------------
// HELPERS DE VALIDAÇÃO E SANITIZAÇÃO
// -----------------------------------------------------------------------------

const isValidCoordinate = (lat: any, lng: any): boolean => {
  if (lat === null || lng === null || typeof lat === 'boolean' || typeof lng === 'boolean') return false;
  const l = Number(lat);
  const lg = Number(lng);
  return Number.isFinite(l) && Number.isFinite(lg) && l >= -90 && l <= 90 && lg >= -180 && lg <= 180;
};

const sanitizeText = (input: any, maxLength = 255): string => {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLength);
};

const sanitizeRide = <T extends Record<string, any>>(ride: T): T => {
  if (!ride) return ride;
  const sanitized = JSON.parse(JSON.stringify(ride));

  if (sanitized.passenger) {
    delete sanitized.passenger.phone;
    delete sanitized.passenger.phoneNumber;
  }
  if (sanitized.driver) {
    delete sanitized.driver.phone;
    delete sanitized.driver.phoneNumber;
  }
  delete sanitized.passengerPhone;
  delete sanitized.driverPhone;

  return sanitized;
};

const ALLOWED_PAYMENT_METHODS = ['CASH', 'ORANGE_MONEY', 'MTN_MOMO', 'TELECEL', 'TELECEL_MOMO', 'WALLET'];
const ALLOWED_VEHICLES = ['PARTICULAR', 'TAXI', 'MOTO', 'MOTO_CARRO', 'TOCA_TOCA'];

// -----------------------------------------------------------------------------
// CONTROLLER DE CORRIDAS
// -----------------------------------------------------------------------------

export const estimateRidePrice = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      pickupLat, pickupLng, dropoffLat, dropoffLng,
      originAddress, destinationAddress,
      serviceType = 'RIDE', rentalRegion = 'BISSAU'
    } = req.body;

    if (!isValidCoordinate(pickupLat, pickupLng)) {
      res.status(400).json({ success: false, error: 'Coordenadas de partida inválidas ou ausentes.' });
      return;
    }

    const pLat = Number(pickupLat);
    const pLng = Number(pickupLng);

    if (serviceType === 'RENTAL') {
      const tariff = await prisma.tariffConfig.findFirst({
        where: { serviceType: 'RENTAL', isActive: true }
      });

      const fixedPrice = tariff ? Math.max(0, Number(tariff.baseFare)) : 13000;

      res.json({
        success: true,
        serviceType: 'RENTAL',
        region: sanitizeText(rentalRegion, 50),
        estimates: [{
          vehicleType: 'PARTICULAR',
          priceXOF: fixedPrice,
          isFixed: true,
          description: 'Diária base de aluguel'
        }]
      });
      return;
    }

    if (!isValidCoordinate(dropoffLat, dropoffLng)) {
      res.status(400).json({ success: false, error: 'Coordenadas de destino inválidas ou ausentes.' });
      return;
    }

    const dLat = Number(dropoffLat);
    const dLng = Number(dropoffLng);

    const { distanceKm, durationMin } = await getRouteDistanceAndDuration(pLat, pLng, dLat, dLng);

    const activeTariffs = await prisma.tariffConfig.findMany({
      where: { serviceType, isActive: true }
    });

    if (activeTariffs.length === 0) {
      res.status(400).json({ success: false, error: 'Nenhuma tarifa configurada para este serviço no momento.' });
      return;
    }

    const sharedPolicy = serviceType === 'RIDE' ? await getSharedRidePolicy() : null;
    let appliedRuleLabel: string | null = null;
    const estimates = await Promise.all(
      activeTariffs.map(async (tariff) => {
        const calc: any = await calculateRidePrice(
          distanceKm,
          durationMin,
          tariff.vehicleType as any,
          serviceType as any,
          { originLat: pLat, originLng: pLng, destinationLat: dLat, destinationLng: dLng, originAddress, destinationAddress }
        );
        if (calc?.appliedRuleLabel) appliedRuleLabel = calc.appliedRuleLabel;
        const soloPrice = Math.max(0, Math.round(Number(calc?.totalPrice ?? calc)));
        let sharedOption: any = null;
        if (sharedPolicy && sharedPolicy.enabled && isCategoryEligibleForShared(String(tariff.vehicleType), sharedPolicy)) {
          const calc1 = computeSharedPriceXof(soloPrice, 1, sharedPolicy.discountPercent);
          sharedOption = {
            available: true,
            discountPercent: calc1.appliedDiscountPercent,
            pricePerSeatXof: calc1.pricePerSeatXof,
            maxSeatsPerBooking: sharedPolicy.maxSeatsPerBooking,
            waitLimitMinutes: sharedPolicy.waitLimitMinutes,
          };
        }
        return {
          vehicleType: tariff.vehicleType,
          priceXOF: soloPrice,
          appliedRuleLabel: calc?.appliedRuleLabel || null,
          isOfficialDgvtt: Boolean(calc?.isOfficialDgvtt),
          sharedOption,
        };
      })
    );

    res.json({
      success: true,
      distanceKm: Number(distanceKm.toFixed(2)),
      durationMin: Math.ceil(durationMin),
      estimates,
      sharedConfig: sharedPolicy
        ? {
            enabled: sharedPolicy.enabled,
            discountPercent: sharedPolicy.discountPercent,
            maxSeatsPerBooking: sharedPolicy.maxSeatsPerBooking,
            waitLimitMinutes: sharedPolicy.waitLimitMinutes,
            allowedCategories: sharedPolicy.allowedCategories,
          }
        : null,
    });
  } catch (error: any) {
    console.error(`❌ [ESTIMATIVA] Erro: ${error?.message || error}`);
    res.status(500).json({ success: false, error: 'Erro interno ao estimar preço. Tente novamente em instantes.' });
  }
};

export const requestRide = async (req: Request, res: Response): Promise<void> => {
  try {
    const passengerId = (req as any).user?.id;
    if (!passengerId) {
      res.status(401).json({ success: false, error: 'Sessão expirada ou não autorizada.' });
      return;
    }

    if (!isLaunchPromoActive()) {
      const passengerRecord = await prisma.passenger.findUnique({
        where: { id: passengerId },
        select: { walletBalance: true }
      }).catch(() => null);
      const passengerBal = Number(passengerRecord?.walletBalance || 0);
      if (passengerBal < 0) {
        const debtAmount = Math.abs(Math.round(passengerBal));
        res.status(402).json({
          success: false,
          code: 'PASSENGER_DEBT_BLOCKED',
          debtXof: debtAmount,
          error: `Você possui uma dívida pendente de ${debtAmount.toLocaleString('pt-GW')} XOF referente a taxa de cancelamento. Recarregue sua carteira para quitar o débito e solicitar novas viagens.`
        });
        return;
      }
    }

    const {
      pickupLat, pickupLng, dropoffLat, dropoffLng,
      vehicleType, serviceType = 'RIDE', paymentMethod = 'CASH', payerPhone,
      originAddress, destinationAddress, rentalRegion = 'BISSAU',
      idempotencyKey, stops = [], isShared = false, seatsRequested = 1
    } = req.body;

    const cleanIdempotencyKey = sanitizeText(idempotencyKey, 100);

    if (cleanIdempotencyKey) {
      const existingTransaction = await prisma.transaction.findFirst({
        where: { idempotencyKey: cleanIdempotencyKey }
      });
      if (existingTransaction && existingTransaction.rideId) {
        const existingRide = await prisma.ride.findUnique({ where: { id: existingTransaction.rideId } });
        if (existingRide) {
          res.status(200).json({ success: true, ride: sanitizeRide(existingRide), message: 'Corrida recuperada via chave de idempotência.' });
          return;
        }
      }
    }

    const ongoing = await prisma.ride.findFirst({
      where: {
        passengerId,
        status: { in: ['PENDING', 'SEARCHING', 'AWAITING_PAYMENT', 'ACCEPTED', 'QUEUED', 'ARRIVED', 'IN_PROGRESS'] as any[] }
      }
    });

    if (ongoing) {
      res.status(409).json({ success: false, error: 'Você já possui uma corrida em andamento.', rideId: ongoing.id });
      return;
    }

    if (!isValidCoordinate(pickupLat, pickupLng)) {
      res.status(400).json({ success: false, error: 'Coordenada de partida inválida.' });
      return;
    }

    const pLat = Number(pickupLat);
    const pLng = Number(pickupLng);
    const isRental = serviceType === 'RENTAL';

    const dLat = isRental ? pLat : Number(dropoffLat);
    const dLng = isRental ? pLng : Number(dropoffLng);

    if (!isRental && !isValidCoordinate(dropoffLat, dropoffLng)) {
      res.status(400).json({ success: false, error: 'Coordenadas de destino inválidas ou ausentes.' });
      return;
    }

    let finalVehicleType = String(isRental ? (vehicleType || 'PARTICULAR') : vehicleType).toUpperCase();
    if (finalVehicleType === 'MOTO_CAR') finalVehicleType = 'MOTO_CARRO';

    if (!ALLOWED_VEHICLES.includes(finalVehicleType)) {
      res.status(400).json({ success: false, error: 'Tipo de veículo não suportado pelo sistema.' });
      return;
    }

    if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) {
      res.status(400).json({ success: false, error: 'Método de pagamento inválido.' });
      return;
    }

    const sanitizedStops = Array.isArray(stops)
      ? stops.slice(0, 5).filter((s: any) => isValidCoordinate(s.lat, s.lng)).map((s: any) => ({
          address: sanitizeText(s.address, 150),
          lat: Number(s.lat),
          lng: Number(s.lng),
          status: 'PENDING'
        }))
      : [];

    const cleanOriginAddress = sanitizeText(originAddress, 200);
    const cleanDestinationAddress = isRental
      ? sanitizeText(destinationAddress || `Aluguel (${rentalRegion})`, 200)
      : sanitizeText(destinationAddress, 200);

    const result = await createRideAndInitiateEscrow(passengerId, {
      originLat: pLat,
      originLng: pLng,
      destinationLat: dLat,
      destinationLng: dLng,
      requestedVehicleType: finalVehicleType as any,
      serviceType,
      paymentMethod,
      payerPhone: payerPhone ? sanitizeText(payerPhone, 30) : undefined,
      originAddress: cleanOriginAddress,
      destinationAddress: cleanDestinationAddress,
      stops: sanitizedStops,
      estimatedPrice: req.body.estimatedPrice ? Number(req.body.estimatedPrice) : undefined,
      distanceKm: req.body.distanceKm ? Number(req.body.distanceKm) : undefined,
      durationMin: req.body.durationMin ? Number(req.body.durationMin) : undefined,
      couponCode: req.body.couponCode ? sanitizeText(req.body.couponCode, 40) : undefined,
      useCorporateAccount: Boolean(req.body.useCorporateAccount),
      requireStartPin: req.body.requireStartPin !== undefined ? Boolean(req.body.requireStartPin) : true,
      requireFinishPin: String(req.body.serviceType || '').toUpperCase() === 'DELIVERY' ? (req.body.requireFinishPin !== undefined ? Boolean(req.body.requireFinishPin) : true) : false,
      isShared: String(serviceType || 'RIDE').toUpperCase() === 'RIDE' && Boolean(isShared),
      seatsRequested: seatsRequested ? Number(seatsRequested) : 1,
      idempotencyKey: cleanIdempotencyKey || undefined,
    });

    if (result.ride && result.ride.status === 'SEARCHING') {
      const latDelta = 0.045;
      const lngDelta = 0.045;

      const rideIsShared = Boolean((result.ride as any).isShared);
      const rideSeatsReq = Math.max(1, Number((result.ride as any).seatsRequested || 1));

      const availableDrivers = await prisma.driver.findMany({
        where: {
          isOnline: true,
          isAvailable: true,
          vehicleType: finalVehicleType as any,
          status: 'APPROVED',
          ...(rideIsShared ? { acceptsSharedRides: true } : {}),
          lastLat: { gte: pLat - latDelta, lte: pLat + latDelta },
          lastLng: { gte: pLng - lngDelta, lte: pLng + lngDelta }
        },
        select: { id: true, lastLat: true, lastLng: true, deviceToken: true, walletBalance: true, vehicleSeats: true, acceptsSharedRides: true }
      });

      const sharedCompatMap = new Map<string, any>();
      let mergedCandidateDrivers: Array<any> = [...availableDrivers];
      if (rideIsShared) {
        const compatDrivers = await findCompatibleSharedGroupDrivers({
          vehicleType: finalVehicleType,
          originLat: pLat,
          originLng: pLng,
          destinationLat: dLat,
          destinationLng: dLng,
          seatsRequested: rideSeatsReq,
        }).catch(() => []);
        const existingIds = new Set(mergedCandidateDrivers.map((d) => d.id));
        for (const c of compatDrivers) {
          sharedCompatMap.set(c.driverId, c);
          if (!existingIds.has(c.driverId)) {
            existingIds.add(c.driverId);
            mergedCandidateDrivers.push({
              id: c.driverId,
              lastLat: c.lastLat,
              lastLng: c.lastLng,
              deviceToken: c.deviceToken,
              walletBalance: c.walletBalance,
              vehicleSeats: c.vehicleSeats,
              acceptsSharedRides: true,
            });
          }
        }
      }

      // 🟢 VALIDAÇÃO DE SALDO MÍNIMO (1.000 XOF) E COBERTURA DE COMISSÃO ADMINISTRATIVA
      const [ctrlSysCfg, ctrlTariff] = await Promise.all([
        prisma.systemConfig.findFirst().catch(() => null),
        prisma.tariffConfig.findFirst({
          where: {
            vehicleType: finalVehicleType as any,
            ...((result.ride as any).serviceType ? { serviceType: (result.ride as any).serviceType } : {}),
          },
        }).catch(() => null),
      ]);
      const ctrlCommRate = Number(ctrlTariff?.commissionRate ?? (ctrlSysCfg as any)?.defaultCommissionRate ?? 15);
      const ctrlEstimatedFee = Math.round((Number(result.ride.priceXof || 0) * ctrlCommRate) / 100);
      const ctrlMinRequired = isLaunchPromoActive()
        ? Math.max(1000, ctrlEstimatedFee)
        : (result.ride.paymentMethod === 'CASH' ? Math.max(1, ctrlEstimatedFee) : 1);

      const blockedDriverIds = await getBlockedCounterpartIds(passengerId);
      const promoLaunchOn = isLaunchPromoActive();
      if (promoLaunchOn) {
        for (const d of mergedCandidateDrivers) {
          if (!blockedDriverIds.has(d.id) && Number(d.walletBalance || 0) < ctrlMinRequired) {
            const topUp = await ensureDriverLaunchPromoTopUp(d.id, ctrlMinRequired).catch(() => null);
            if (topUp) (d as any).walletBalance = topUp.walletBalance;
          }
        }
      }
      const nearbyDrivers = mergedCandidateDrivers.filter(d => {
        if (blockedDriverIds.has(d.id)) return false;
        if (d.lastLat === null || d.lastLng === null) return false;
        if (Number(d.walletBalance || 0) < ctrlMinRequired) return false;
        if (rideIsShared) {
          const cap = getEffectiveMaxSeats(finalVehicleType, d.vehicleSeats);
          if (!sharedCompatMap.has(d.id) && rideSeatsReq > cap) return false;
          if (sharedCompatMap.has(d.id)) return true;
        }
        return calculateDistance(pLat, pLng, Number(d.lastLat), Number(d.lastLng)) <= 3.0;
      });

      const rideStops = (result.ride.stops as any[]) && (result.ride.stops as any[]).length > 0
        ? result.ride.stops
        : (req.body.extraStopAddress ? [{ address: req.body.extraStopAddress, lat: req.body.extraStopLat, lng: req.body.extraStopLng }] : []);

      const passengerData = await prisma.passenger.findUnique({
        where: { id: passengerId },
        select: { fullName: true, ratingAverage: true, profilePicture: true }
      });

      const payload = {
        rideId: result.ride.id,
        passengerId: result.ride.passengerId,
        passengerName: passengerData?.fullName || 'Passageiro',
        passengerRating: Number(passengerData?.ratingAverage || 5.0),
        passengerPhoto: passengerData?.profilePicture || null,
        pickupLat: Number(result.ride.originLat),
        pickupLng: Number(result.ride.originLng),
        originAddress: result.ride.originAddress,
        destinationLat: Number(result.ride.destinationLat),
        destinationLng: Number(result.ride.destinationLng),
        destinationAddress: result.ride.destinationAddress,
        stops: rideStops,
        extraStopAddress: req.body.extraStopAddress || ((rideStops as any[])[0]?.address || null),
        fareXOF: Math.round(Number(result.ride.priceXof || 0)),
        priceXof: Math.round(Number(result.ride.priceXof || 0)),
        estimatedPrice: Math.round(Number(result.ride.priceXof || 0)),
        distanceKm: Number(Number(result.ride.distanceKm || 0).toFixed(2)),
        durationMin: Number(result.ride.durationMin || 0),
        vehicleType: result.ride.requestedVehicleType,
        serviceType: result.ride.serviceType,
        paymentMethod: result.ride.paymentMethod,
        isShared: rideIsShared,
        seatsRequested: rideSeatsReq,
        sharedDiscountPercent: Number((result.ride as any).sharedDiscountPercent || 0),
        expiresAt: Date.now() + 25000
      };

      try {
        const io = getIo();
        if (io) {
          nearbyDrivers.forEach(driver => {
            const sMatch = sharedCompatMap.get(driver.id) || null;
            const driverDist = Number(calculateDistance(pLat, pLng, Number(driver.lastLat), Number(driver.lastLng)).toFixed(2));
            const sharedInfo = rideIsShared
              ? {
                  isAddingToGroup: Boolean(sMatch),
                  seatsRequested: rideSeatsReq,
                  currentOccupied: sMatch ? sMatch.currentOccupied : 0,
                  maxSeats: sMatch ? sMatch.maxSeats : getEffectiveMaxSeats(finalVehicleType, driver.vehicleSeats),
                  pickupDetourKm: sMatch ? sMatch.pickupDetourKm : driverDist,
                  bearingDiffDeg: sMatch ? sMatch.bearingDiffDeg : 0,
                }
              : null;
            io.to(driver.id).to(`driver_${driver.id}`).emit('ride:new_request', { ...payload, sharedInfo });
          });
        }

        Promise.allSettled(
          nearbyDrivers
            .filter(d => Boolean(d.deviceToken))
            .map(driver => {
              const sMatch = sharedCompatMap.get(driver.id) || null;
              const pushTitle = rideIsShared
                ? `👥 Corrida Partilhada (+${rideSeatsReq} ${rideSeatsReq === 1 ? 'lugar' : 'lugares'})`
                : "🔔 Nova Corrida Próxima!";
              const payLabel = result.ride.paymentMethod === 'CASH'
                ? 'Dinheiro'
                : result.ride.paymentMethod === 'ORANGE_MONEY'
                  ? 'Orange Money'
                  : 'Telecel / MTN';
              const pushBody = rideIsShared
                ? `${sMatch ? 'Na sua rota! ' : ''}Valor deste pedido: ${result.ride.priceXof} XOF (${payLabel}). Toque para aceitar.`
                : `Valor total: ${result.ride.priceXof} XOF (${payLabel}). Toque para aceitar.`;
              return sendPushNotification(
                driver.deviceToken!,
                pushTitle,
                pushBody,
                { ...payload, type: 'NEW_RIDE_REQUEST', rideId: result.ride.id },
                PUSH_CHANNELS.NEW_RIDE_ALARM
              );
            })
        ).catch(err => console.warn('⚠️ [PUSH_BATCH] Erro no envio de notificações:', err?.message || err));

      } catch (wsErr: any) {
        console.warn(`⚠️ [SOCKET/PUSH] Falha ao notificar motoristas: ${wsErr?.message || wsErr}`);
      }
    }

    res.status(201).json({ success: true, paymentRequired: Boolean(result.pendingVerification), payment: (result as any).payment || null, ride: sanitizeRide(result.ride) });
  } catch (error: any) {
    console.error(`❌ [SOLICITAR_CORRIDA] Erro: ${error?.message || error}`);
    res.status(400).json({ success: false, error: error?.message || 'Falha ao processar solicitação de corrida.' });
  }
};

export const acceptRide = async (req: Request, res: Response): Promise<void> => {
  try {
    const driverId = (req as any).user?.id;
    const { rideId } = req.body;

    if (!driverId) {
      res.status(401).json({ success: false, error: 'Sessão expirada ou não autorizada.' });
      return;
    }

    if (!rideId) {
      res.status(400).json({ success: false, error: 'ID da corrida é obrigatório.' });
      return;
    }

    const updatedRide = await acceptRideLogic(String(rideId), driverId);
    const sanitizedRide = sanitizeRide(updatedRide);

    // Notificacao socket e push ja disparadas de forma unica dentro de acceptRideLogic
    res.json({ success: true, ride: sanitizedRide });
  } catch (error: any) {
    console.error(`❌ [ACEITAR_CORRIDA] Erro: ${error?.message || error}`);

    if (error?.message?.includes('INSUFFICIENT_DRIVER_BALANCE')) {
      res.status(402).json({
        success: false,
        error: 'Seu saldo na carteira digital está zerado ou negativo. Recarregue para aceitar corridas.'
      });
      return;
    }

    res.status(400).json({ success: false, error: error?.message || 'Não foi possível aceitar a corrida.' });
  }
};

export const driverArrived = async (req: Request, res: Response): Promise<void> => {
  try {
    const driverId = (req as any).user?.id;
    const { rideId } = req.params;

    if (!driverId) {
      res.status(401).json({ success: false, error: 'Não autorizado.' });
      return;
    }

    const updatedRide = await driverArrivedLogic(String(rideId), driverId);

    if (!updatedRide) {
      res.status(400).json({ success: false, error: 'Corrida não encontrada.' });
      return;
    }

    const sanitizedRide = sanitizeRide(updatedRide);

    try {
      const io = getIo();
      if (io) {
        io.to(sanitizedRide.id).emit('ride:arrived', { rideId: sanitizedRide.id });
        io.to(`passenger_${sanitizedRide.passengerId}`).emit('ride:arrived', { rideId: sanitizedRide.id });
      }
    } catch (wsErr) {
      console.warn('⚠️ [SOCKET] Erro ao emitir chegada do motorista:', wsErr);
    }

    res.json({ success: true, ride: sanitizedRide });
  } catch (error: any) {
    console.error(`❌ [MOTORISTA_CHEGOU] Erro: ${error?.message || error}`);
    res.status(400).json({ success: false, error: error?.message || 'Falha ao registrar chegada.' });
  }
};

export const startRide = async (req: Request, res: Response): Promise<void> => {
  try {
    const driverId = (req as any).user?.id;
    const { rideId } = req.params;
    const { otp } = req.body;

    if (!driverId) {
      res.status(401).json({ success: false, error: 'Não autorizado.' });
      return;
    }

    const updatedRide = await startRideLogic(String(rideId), driverId, String(otp || ''));

    if (!updatedRide) {
      res.status(400).json({ success: false, error: 'Corrida não encontrada ou OTP inválido.' });
      return;
    }

    const sanitizedRide = sanitizeRide(updatedRide);

    try {
      const io = getIo();
      if (io) {
        io.to(sanitizedRide.id).emit('ride:started', { rideId: sanitizedRide.id, status: 'IN_PROGRESS' });
        io.to(`passenger_${sanitizedRide.passengerId}`).emit('ride:started', { rideId: sanitizedRide.id, status: 'IN_PROGRESS' });
      }
    } catch (wsErr) {
      console.warn('⚠️ [SOCKET] Erro ao emitir início de corrida:', wsErr);
    }

    res.json({ success: true, ride: sanitizedRide });
  } catch (error: any) {
    console.error(`❌ [INICIAR_CORRIDA] Erro: ${error?.message || error}`);
    res.status(400).json({ success: false, error: error?.message || 'Falha ao iniciar a corrida.' });
  }
};

export const finishRide = async (req: Request, res: Response): Promise<void> => {
  try {
    const driverId = (req as any).user?.id;
    const { rideId } = req.params;
    const { finalLat, finalLng, finishOtp, otp } = req.body;

    if (!driverId) {
      res.status(401).json({ success: false, error: 'Não autorizado.' });
      return;
    }

    if (!isValidCoordinate(finalLat, finalLng)) {
      res.status(400).json({ success: false, error: 'Coordenadas de finalização inválidas.' });
      return;
    }

    const currentRide = await prisma.ride.findUnique({
      where: { id: String(rideId) },
      select: { id: true, driverId: true, status: true, passenger: { select: { deviceToken: true } } }
    });

    if (!currentRide) {
      res.status(404).json({ success: false, error: 'Corrida não encontrada.' });
      return;
    }

    if (currentRide.driverId !== driverId) {
      res.status(403).json({ success: false, error: 'Você não tem autorização para finalizar esta corrida.' });
      return;
    }

    const otpInput = finishOtp || otp;

    // Finaliza a corrida e deduz a comissão da plataforma da carteira digital do motorista
    const result: any = await (finalizeRideAndCharge as any)(
      currentRide.id,
      Number(finalLat),
      Number(finalLng),
      otpInput
    );

    // Limpeza no Redis
    await safeRedis.del(`active_ride:${currentRide.id}`).catch(() => null);

    if (result?.hasQueuedRide && result?.nextRideId) {
      console.log(`🔄 [REDIS QUEUE] Promovendo próxima corrida na fila: ${result.nextRideId}`);
      await safeRedis.set(`driver_active_ride:${driverId}`, result.nextRideId).catch(() => null);
    } else {
      await safeRedis.del(`driver_active_ride:${driverId}`).catch(() => null);
      if (isValidCoordinate(Number(finalLat), Number(finalLng))) {
        await safeRedis.geoAdd('drivers:locations', {
          longitude: Number(finalLng),
          latitude: Number(finalLat),
          member: driverId
        }).catch(() => null);
      }
    }

    try {
      const io = getIo();
      if (io) {
        io.to('admin_dashboard').emit('admin:ride_update', { rideId: currentRide.id, status: 'FINISHED' });
        const driverSockets = await io.in(driverId).fetchSockets();
        for (const s of driverSockets) {
          s.leave(currentRide.id);
          if (!result?.hasQueuedRide) {
            s.join('available_drivers');
          } else if (result?.nextRideId) {
            s.join(result.nextRideId);
          }
        }
      }
    } catch (wsErr) {
      console.warn('⚠️ [SOCKET] Erro ao atualizar salas do motorista:', wsErr);
    }

    res.json({ success: true, message: 'Corrida finalizada com sucesso!', data: result });
  } catch (error: any) {
    console.error(`❌ [FINALIZAR_CORRIDA] Erro: ${error?.message || error}`);
    res.status(400).json({ success: false, error: error?.message || 'Falha ao finalizar a corrida.' });
  }
};

export const cancelRide = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as any).user?.id;
    const userRole = (req as any).user?.role === 'DRIVER' ? 'DRIVER' : 'PASSENGER';
    const { rideId, reason } = req.body;

    if (!userId) {
      res.status(401).json({ success: false, error: 'Sessão expirada ou não autorizada.' });
      return;
    }

    if (!rideId) {
      res.status(400).json({ success: false, error: 'ID da corrida é obrigatório.' });
      return;
    }

    const currentRide = await prisma.ride.findUnique({
      where: { id: String(rideId) },
      select: {
        id: true,
        passengerId: true,
        driverId: true,
        status: true
      }
    });

    if (!currentRide) {
      res.status(404).json({ success: false, error: 'Corrida não localizada.' });
      return;
    }

    if (userRole === 'PASSENGER' && currentRide.passengerId !== userId) {
      res.status(403).json({ success: false, error: 'Você não tem permissão para cancelar esta corrida.' });
      return;
    }

    if (userRole === 'DRIVER' && currentRide.driverId !== userId) {
      res.status(403).json({ success: false, error: 'Você não tem permissão para cancelar esta corrida.' });
      return;
    }

    const cleanReason = sanitizeText(reason || `Cancelado pelo ${userRole === 'DRIVER' ? 'motorista' : 'passageiro'}`, 200);

    const cancelResult = await cancelRideLogic(currentRide.id, userId, userRole as any, cleanReason);
    const refundResult = { success: Boolean((cancelResult as any)?.refundTxId) };

    res.json({
      success: true,
      message: 'Corrida cancelada com sucesso.',
      penaltyApplied: cancelResult?.appliedPenalty || false,
      penaltyAmount: Number(cancelResult?.penaltyAmount || 0),
      refundExecuted: refundResult?.success || false
    });
  } catch (error: any) {
    const msg = String(error?.message || '');
    console.error(`❌ [CANCELAR_CORRIDA] Erro: ${msg || error}`);
    if (msg.includes('STATE_CONFLICT')) {
      res.status(409).json({ success: false, error: msg.replace(/^STATE_CONFLICT:\s*/, '') || 'Esta corrida já foi concluída ou encerrada.' });
      return;
    }
    res.status(500).json({ success: false, error: msg || 'Erro crítico ao cancelar a corrida.' });
  }
};

export const getRideChatHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { rideId } = req.params;
    const userId = (req as any).user?.id;

    if (!userId) {
      res.status(401).json({ success: false, error: 'Sessão não autorizada.' });
      return;
    }

    const ride = await prisma.ride.findUnique({
      where: { id: String(rideId) },
      select: { passengerId: true, driverId: true }
    });

    if (!ride) {
      res.status(404).json({ success: false, error: 'Corrida não encontrada.' });
      return;
    }

    if (ride.passengerId !== userId && ride.driverId !== userId) {
      res.status(403).json({ success: false, error: 'Acesso negado às mensagens desta viagem.' });
      return;
    }

    const messages = await prisma.rideChatMessage.findMany({
      where: { rideId: String(rideId) },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        senderType: true,
        message: true,
        isRead: true,
        createdAt: true,
      }
    });

    const formattedMessages = messages.map((m: any) => {
      const raw = String(m.message || '');
      if (raw.startsWith('[AUDIO]')) {
        const parts = raw.replace('[AUDIO]', '').split('|');
        return {
          ...m,
          message: '',
          text: '',
          audioUrl: parts[0] || null,
          audioDuration: Number(parts[1] || 0),
        };
      }
      return m;
    });

    res.status(200).json({ success: true, messages: formattedMessages });
  } catch (error: any) {
    console.error('❌ Erro ao buscar chat da corrida:', error?.message || error);
    res.status(500).json({ success: false, error: 'Erro ao carregar histórico do chat.' });
  }
};

export const uploadChatAudio = async (req: Request, res: Response): Promise<void> => {
  try {
    const { rideId } = req.params;
    const file = (req as any).file;
    const senderId = (req as any).user?.id;
    const senderType = (req as any).user?.role === 'DRIVER' ? 'DRIVER' : 'PASSENGER';

    if (!senderId) {
      res.status(401).json({ success: false, error: 'Não autorizado.' });
      return;
    }

    if (!file) {
      res.status(400).json({ success: false, error: 'Nenhum arquivo de áudio enviado.' });
      return;
    }

    const ride = await prisma.ride.findUnique({
      where: { id: String(rideId) },
      select: {
        passengerId: true,
        driverId: true,
        passenger: { select: { deviceToken: true } },
        driver: { select: { deviceToken: true } }
      }
    });

    if (!ride || (ride.passengerId !== senderId && ride.driverId !== senderId)) {
      res.status(403).json({ success: false, error: 'Não autorizado a enviar mensagens nesta corrida.' });
      return;
    }

    const baseUrl = process.env.APP_URL ? process.env.APP_URL.replace(/\/$/, '') : `${req.protocol}://${req.get('host')}`;
    const safeFilename = encodeURIComponent(file.filename);
    const audioUrl = `${baseUrl}/uploads/${safeFilename}`;
    const parsedDuration = Math.max(0, Number(req.body?.audioDuration || req.body?.duration || 0));
    const formattedMessage = `[AUDIO]${audioUrl}|${parsedDuration}`;

    const chatMessage = await prisma.rideChatMessage.create({
      data: {
        rideId: String(rideId),
        senderId,
        senderType: senderType as any,
        message: formattedMessage,
        isRead: false
      },
    });

    try {
      const io = getIo();
      if (io) {
        const messagePayload = {
          id: chatMessage.id,
          rideId: String(rideId),
          sender: senderType.toLowerCase(),
          senderType,
          text: '',
          message: '',
          audioUrl,
          audioDuration: parsedDuration,
          senderPhoto: null,
          createdAt: chatMessage.createdAt.toISOString()
        };
        const targetRooms = [
          String(rideId),
          `ride_${rideId}`,
          ride.passengerId,
          `passenger_${ride.passengerId}`,
          ride.driverId,
          `driver_${ride.driverId}`,
        ].filter(Boolean) as string[];

        targetRooms.forEach((room) => {
          io.to(room).emit('chat:receive_message', messagePayload);
          io.to(room).emit('chat:message', messagePayload);
          io.to(room).emit('chat:new_message', messagePayload);
        });
      }
    } catch (wsErr) {
      console.warn('⚠️ [SOCKET] Erro ao emitir mensagem de áudio:', wsErr);
    }

    try {
      const recipientToken = senderType === 'DRIVER'
        ? ride.passenger?.deviceToken
        : ride.driver?.deviceToken;

      if (recipientToken) {
        sendPushNotification(
          recipientToken,
          "🎙️ Nova Mensagem de Áudio",
          `Você recebeu um áudio no chat da corrida de ${senderType === 'DRIVER' ? 'seu motorista' : 'seu passageiro'}.`,
          { type: 'CHAT_MESSAGE', rideId: String(rideId) },
          PUSH_CHANNELS.CHAT
        ).catch(err => console.warn('⚠️ [PUSH] Erro no envio de notificação do chat:', err));
      }
    } catch (pushErr) {
      console.warn('⚠️ Erro no envio de Push do chat:', pushErr);
    }

    res.status(201).json({ success: true, chatMessage });
  } catch (error: any) {
    console.error('❌ Erro no upload de áudio do chat:', error?.message || error);
    res.status(500).json({ success: false, error: 'Falha ao processar áudio do chat.' });
  }
};

export const rateRide = async (req: Request, res: Response): Promise<void> => {
  try {
    const reviewerId = (req as any).user?.id;
    const reviewerType = (req as any).user?.role === 'DRIVER' ? 'DRIVER' : 'PASSENGER';
    const { rideId, receiverId, stars, tags, comment } = req.body;

    if (!reviewerId) {
      res.status(401).json({ success: false, error: 'Sessão expirada.' });
      return;
    }

    if (!rideId || !receiverId || stars === undefined || stars === null) {
      res.status(400).json({ success: false, error: 'Campos obrigatórios ausentes para avaliação.' });
      return;
    }

    const numericStars = Math.round(Number(stars));
    if (isNaN(numericStars) || numericStars < 1 || numericStars > 5) {
      res.status(400).json({ success: false, error: 'A avaliação deve ser um número inteiro entre 1 e 5 estrelas.' });
      return;
    }

    const rating = await submitRatingLogic({
      rideId: String(rideId),
      reviewerId,
      reviewerType: reviewerType as any,
      receiverId: String(receiverId),
      stars: numericStars,
      tags: Array.isArray(tags) ? tags.map(t => String(t).slice(0, 50)) : [],
      comment: sanitizeText(comment, 500)
    });

    if (req.body?.blockUser === true || req.body?.blockDriver === true || req.body?.blockPassenger === true) {
      await blockUserPairing({
        blockerId: reviewerId,
        blockerType: reviewerType === 'DRIVER' ? 'DRIVER' : 'PASSENGER',
        blockedId: String(receiverId),
        blockedType: reviewerType === 'DRIVER' ? 'PASSENGER' : 'DRIVER',
        rideId: String(rideId),
        reason: sanitizeText(req.body?.blockReason || comment || 'Bloqueado após corrida', 200) || 'Bloqueado após corrida',
      }).catch(() => {});
    }

    const updatedTarget = reviewerType === 'PASSENGER'
      ? await prisma.driver.findUnique({ where: { id: String(receiverId) }, select: { ratingAverage: true, totalRatings: true } }).catch(() => null)
      : await prisma.passenger.findUnique({ where: { id: String(receiverId) }, select: { ratingAverage: true, totalRatings: true } }).catch(() => null);

    res.json({
      success: true,
      message: 'Avaliação enviada com sucesso!',
      rating,
      updatedRatingAverage: updatedTarget ? Number(updatedTarget.ratingAverage) : undefined,
      updatedTotalRatings: updatedTarget ? Number(updatedTarget.totalRatings) : undefined,
    });
  } catch (error: any) {
    console.error('❌ Erro ao enviar avaliação:', error?.message || error);
    res.status(400).json({ success: false, error: error?.message || 'Falha ao registrar avaliação.' });
  }
};

// -----------------------------------------------------------------------------
// 🔄 OBTER CORRIDA ATIVA DO MOTORISTA (SINCRONIZAÇÃO APÓS MINIMIZAR/REABRIR APP)
// -----------------------------------------------------------------------------
export const getDriverActiveRide = async (req: any, res: any) => {
  try {
    const driverId = req.user?.id;
    if (!driverId) {
      return res.status(401).json({ error: 'Motorista não autenticado.' });
    }

    const activeRide = await prisma.ride.findFirst({
      where: {
        driverId,
        status: { in: ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'] },
      },
      orderBy: { createdAt: 'desc' },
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
    });

    if (activeRide) {
      const { startOtp: _sOtp, finishOtp: _fOtp, ...driverSafeRide } = activeRide as any;
      const sharedGroup = (activeRide as any).sharedGroupId
        ? await buildDriverSharedGroupPayload(String((activeRide as any).sharedGroupId)).catch(() => null)
        : null;
      return res.json({
        ride: {
          ...driverSafeRide,
          hasStartPin: Boolean(_sOtp),
          hasFinishPin: String((activeRide as any).serviceType || '').toUpperCase() === 'DELIVERY' && Boolean(_fOtp),
          sharedGroup,
        },
        lastRide: null
      });
    }

    const lastRide = await prisma.ride.findFirst({
      where: {
        driverId,
        status: { in: ['COMPLETED', 'CANCELLED'] },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        status: true,
        cancelledBy: true,
        cancellationReason: true,
        updatedAt: true,
      },
    });

    const formattedLastRide = lastRide
      ? { ...lastRide, cancelReason: lastRide.cancellationReason }
      : null;

    return res.json({ ride: null, lastRide: formattedLastRide });
  } catch (error: any) {
    console.error('❌ [GET_DRIVER_ACTIVE_RIDE_ERROR]:', error?.message);
    return res.status(500).json({ error: 'Erro ao buscar corrida ativa do motorista.' });
  }
};

// 🔄 OBTER CORRIDA ATIVA (OU TERMINAL RECENTE) DO PASSAGEIRO
// -----------------------------------------------------------------------------
export const getPassengerActiveRide = async (req: any, res: any) => {
  try {
    const passengerId = req.user?.id;
    if (!passengerId) {
      return res.status(401).json({ error: 'Passageiro não autenticado.' });
    }

    const driverSelect = {
      id: true,
      fullName: true,
      phone: true,
      profilePicture: true,
      ratingAverage: true,
      vehicleType: true,
      vehicleBrand: true,
      vehicleColor: true,
      vehiclePlate: true,
      lastLat: true,
      lastLng: true,
      currentHeading: true,
    };

    const mapDriverLoc = (r: any) => {
      if (!r || !r.driver) return r;
      return {
        ...r,
        driver: {
          ...r.driver,
          currentLat: r.driver.lastLat ?? null,
          currentLng: r.driver.lastLng ?? null,
          heading: r.driver.currentHeading ?? null,
        },
      };
    };

    const activeRide = await prisma.ride.findFirst({
      where: {
        passengerId,
        status: {
          in: ['AWAITING_PAYMENT', 'SEARCHING', 'PENDING', 'QUEUED', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS'],
        },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        driver: { select: driverSelect },
      },
    });

    if (activeRide) {
      const sharedSummary = (activeRide as any).sharedGroupId
        ? await buildPassengerSharedSummary(String((activeRide as any).sharedGroupId), activeRide.id).catch(() => null)
        : null;
      const mapped = mapDriverLoc(activeRide);
      return res.json({ ride: { ...mapped, sharedSummary }, lastRide: null });
    }

    // 🛡️ SEM JANELA DE EXPIRAÇÃO: Mesmo se a corrida durou dias/meses ou o passageiro saiu do app,
    // retorna a última corrida finalizada/cancelada e informa se o passageiro já a avaliou no banco.
    const lastRide = await prisma.ride.findFirst({
      where: {
        passengerId,
        status: { in: ['COMPLETED', 'CANCELLED'] },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        driver: { select: driverSelect },
      },
    });

    let lastRidePayload: any = lastRide || null;
    if (lastRide) {
      const existingPassengerRating = await prisma.rating.findUnique({
        where: {
          rideId_reviewerId: { rideId: lastRide.id, reviewerId: passengerId },
        },
        select: { id: true, stars: true },
      });
      lastRidePayload = {
        ...lastRide,
        isRated: Boolean(existingPassengerRating),
        passengerRating: existingPassengerRating || null,
      };
    }

    return res.json({ ride: null, lastRide: mapDriverLoc(lastRidePayload) });
  } catch (error: any) {
    console.error('❌ [GET_PASSENGER_ACTIVE_RIDE_ERROR]:', error?.message);
    return res.status(500).json({ error: 'Erro ao buscar corrida ativa do passageiro.' });
  }
};

export const getRidePaymentStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { rideId } = req.params;
    const ride = await prisma.ride.findUnique({
      where: { id: String(rideId) },
      select: { id: true, status: true, paymentMethod: true, priceXof: true },
    });
    if (!ride) { res.status(404).json({ success: false, error: 'Corrida não encontrada.' }); return; }
    const intent = await prisma.paymentIntent.findFirst({
      where: { rideId: ride.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, provider: true, reference: true, failureReason: true },
    });
    res.json({
      success: true, rideId: ride.id, rideStatus: ride.status, paymentMethod: ride.paymentMethod,
      amountXOF: Number(ride.priceXof), paymentStatus: intent?.status || (ride.paymentMethod === 'CASH' ? 'NOT_APPLICABLE' : 'PENDING'),
      provider: intent?.provider || ride.paymentMethod, reference: intent?.reference || null, failureReason: intent?.failureReason || null,
    });
  } catch {
    res.status(500).json({ success: false, error: 'Erro ao verificar status do pagamento.' });
  }
};


