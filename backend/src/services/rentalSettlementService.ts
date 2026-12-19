import crypto from 'crypto';
import { PaymentMethod, Prisma, TransactionStatus, TransactionType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { getIo } from '../server';
import { sendPushNotification, PUSH_CHANNELS } from './pushNotifications';
import { generatePickupPin } from './rentalSafetyService';

const COMPANY_WALLET_ID = 'bai245-main-wallet';

export function emitSocket(room: string, event: string, payload: any) {
  try {
    const io = getIo();
    if (io) io.to(room).emit(event, payload);
  } catch {}
}

export function emitRentalSocket(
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

export function pushToTokens(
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

export interface RentalDigitalSettlementResult {
  success: boolean;
  status: string;
  isRentalRequest: true;
  rentalRequestId: string;
  code: string;
  passengerId: string;
  driverId: string | null;
  amount: number;
  isLatePayment?: boolean;
  alreadyConfirmed?: boolean;
  alreadyProcessed?: boolean;
  duplicated?: boolean;
}

export async function confirmRentalAfterDigitalPayment(
  tx: Prisma.TransactionClient,
  params: {
    rentalId: string;
    paidAmountXof: number;
    paymentMethod: PaymentMethod;
    paymentRef: string;
    providerRef?: string | null;
    uniqueKey: string;
    paymentModeOverride?: 'FULL_ESCROW' | 'DEPOSIT_ESCROW';
    depositPercentOverride?: number;
    remainingOnPickupOverride?: number;
    abortIfUnavailable?: boolean;
  }
): Promise<RentalDigitalSettlementResult> {
  const rental = await tx.rentalRequest.findUnique({ where: { id: params.rentalId } });
  if (!rental) {
    throw new Error('Solicitação de aluguel não encontrada para liquidação.');
  }

  const paidAmount = Math.max(0, Math.round(Number(params.paidAmountXof || 0)));
  const finalPrice = Number(rental.finalPriceXof ?? rental.currentOfferXof ?? paidAmount);
  const resolvedMode =
    params.paymentModeOverride ||
    (rental.paymentMode === 'FULL_ESCROW' || paidAmount >= finalPrice ? 'FULL_ESCROW' : 'DEPOSIT_ESCROW');
  const resolvedRemaining =
    params.remainingOnPickupOverride !== undefined
      ? Math.max(0, Math.round(params.remainingOnPickupOverride))
      : Math.max(0, finalPrice - paidAmount);
  const resolvedDepositPct =
    params.depositPercentOverride !== undefined
      ? Math.min(100, Math.max(10, Math.round(params.depositPercentOverride)))
      : finalPrice > 0
      ? Math.round((paidAmount / finalPrice) * 100)
      : Number(rental.depositPercent || 30);

  if (['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(rental.status) && rental.paymentRef === params.paymentRef) {
    return {
      success: true,
      status: 'RENTAL_ALREADY_CONFIRMED',
      isRentalRequest: true,
      rentalRequestId: rental.id,
      code: rental.code,
      passengerId: rental.passengerId,
      driverId: rental.acceptedDriverId,
      amount: paidAmount,
      alreadyConfirmed: true,
    };
  }

  const now = new Date();
  const { pin, hash } = generatePickupPin(rental.id);

  const claim = await tx.rentalRequest.updateMany({
    where: {
      id: rental.id,
      status: 'AWAITING_PAYMENT',
      paymentStatus: { in: ['UNPAID', 'PENDING_PROVIDER', 'AWAITING_DRIVER_HOLD'] },
    },
    data: {
      status: 'CONFIRMED',
      paymentMode: resolvedMode,
      paymentMethod: String(params.paymentMethod),
      paymentStatus: 'PAID',
      amountDueNowXof: paidAmount,
      remainingOnPickupXof: resolvedRemaining,
      amountPaidXof: paidAmount,
      depositPercent: resolvedDepositPct,
      paymentRef: params.paymentRef,
      paidAt: now,
      confirmedAt: now,
      pickupPinHash: hash,
      pickupPinPlain: pin,
      pickupPinAttempts: 0,
      payoutStatus: 'HELD_ESCROW',
    },
  });

  if (claim.count === 0) {
    if (params.abortIfUnavailable) {
      throw new Error('RENTAL_STATUS_CONFLICT');
    }
    const shortId = crypto.randomBytes(3).toString('hex').toUpperCase();
    await tx.transaction.create({
      data: {
        rideId: null,
        passengerId: rental.passengerId,
        type: TransactionType.RIDE_PAYMENT,
        status: TransactionStatus.REVERSED,
        paymentMethod: params.paymentMethod,
        amount: paidAmount,
        reference: `RNT-LATE-${rental.code}-${shortId}`,
        externalRef: params.providerRef || undefined,
        idempotencyKey: `rental-late-${params.uniqueKey}`,
        description: `Pagamento tardio de aluguel ${rental.code} (estorno automático)`,
      },
    });
    await tx.transaction.create({
      data: {
        rideId: null,
        passengerId: rental.passengerId,
        type: TransactionType.REFUND,
        status: TransactionStatus.PENDING,
        paymentMethod: params.paymentMethod,
        amount: paidAmount,
        reference: `RNT-REF-${rental.code}-${shortId}`,
        idempotencyKey: `rental-late-ref-${params.uniqueKey}`,
        description: `Estorno pendente de pagamento tardio do aluguel ${rental.code}`,
      },
    });

    return {
      success: true,
      status: 'RENTAL_LATE_PAYMENT_REFUND',
      isRentalRequest: true,
      rentalRequestId: rental.id,
      code: rental.code,
      passengerId: rental.passengerId,
      driverId: rental.acceptedDriverId,
      amount: paidAmount,
      isLatePayment: true,
    };
  }

  await tx.transaction.create({
    data: {
      rideId: null,
      passengerId: rental.passengerId,
      type: TransactionType.RIDE_PAYMENT,
      status: TransactionStatus.HELD_IN_ESCROW,
      paymentMethod: params.paymentMethod,
      amount: paidAmount,
      reference: params.paymentRef,
      externalRef: params.providerRef || undefined,
      idempotencyKey: `rental-pay-${params.uniqueKey}`,
      description:
        resolvedMode === 'FULL_ESCROW'
          ? `Pagamento integral em custódia - aluguel ${rental.code}`
          : `Sinal (${resolvedDepositPct}%) em custódia - aluguel ${rental.code}`,
    },
  });

  await tx.companyWallet.upsert({
    where: { id: COMPANY_WALLET_ID },
    update: {
      balance: { increment: paidAmount },
      totalCollected: { increment: paidAmount },
      version: { increment: 1 },
    },
    create: {
      id: COMPANY_WALLET_ID,
      balance: paidAmount,
      totalCollected: paidAmount,
      version: 1,
    },
  });

  return {
    success: true,
    status: 'RENTAL_CONFIRMED',
    isRentalRequest: true,
    rentalRequestId: rental.id,
    code: rental.code,
    passengerId: rental.passengerId,
    driverId: rental.acceptedDriverId,
    amount: paidAmount,
  };
}

export async function notifyRentalPaymentOutcome(outcome: Partial<RentalDigitalSettlementResult>) {
  if (!outcome.rentalRequestId || outcome.alreadyConfirmed) return;
  const code = outcome.code || 'ALUGUEL';
  const amountText = Number(outcome.amount || 0).toLocaleString('pt-BR');
  const nowIso = new Date().toISOString();

  if (outcome.isLatePayment) {
    if (outcome.passengerId) {
      const pax = await prisma.passenger.findUnique({ where: { id: outcome.passengerId }, select: { deviceToken: true } });
      emitRentalSocket('PASSENGER', outcome.passengerId, 'rental:updated', {
        requestId: outcome.rentalRequestId,
        code,
        status: 'EXPIRED',
        event: 'PAYMENT_REFUND',
        title: `Pagamento estornado (${code})`,
        summary: `Pagamento de ${amountText} XOF chegou após o prazo. Estorno automático iniciado.`,
        updatedAt: nowIso,
      });
      pushToTokens(
        [pax?.deviceToken],
        `Pagamento estornado (${code})`,
        `O pagamento de ${amountText} XOF chegou após o vencimento e entrou em estorno.`,
        { type: 'RENTAL_UPDATE', rentalId: outcome.rentalRequestId, code, event: 'PAYMENT_REFUND' }
      );
    }
    emitSocket('admin_dashboard', 'rental:late_payment', { requestId: outcome.rentalRequestId, code, amount: outcome.amount });
    return;
  }

  const [pax, drv] = await Promise.all([
    outcome.passengerId
      ? prisma.passenger.findUnique({ where: { id: outcome.passengerId }, select: { deviceToken: true } })
      : null,
    outcome.driverId
      ? prisma.driver.findUnique({ where: { id: outcome.driverId }, select: { deviceToken: true } })
      : null,
  ]);

  if (outcome.passengerId) {
    emitRentalSocket('PASSENGER', outcome.passengerId, 'rental:updated', {
      requestId: outcome.rentalRequestId,
      code,
      status: 'CONFIRMED',
      event: 'CONFIRMED',
      title: `Reserva confirmada! (${code})`,
      summary: `Pagamento de ${amountText} XOF confirmado. Contatos liberados e PIN de retirada disponível.`,
      updatedAt: nowIso,
    });
    pushToTokens(
      [pax?.deviceToken],
      `Reserva confirmada! (${code})`,
      `Pagamento de ${amountText} XOF recebido. Abra o app para ver o contato e seu PIN de retirada.`,
      { type: 'RENTAL_UPDATE', rentalId: outcome.rentalRequestId, code, status: 'CONFIRMED', event: 'CONFIRMED' }
    );
  }

  if (outcome.driverId) {
    emitRentalSocket('DRIVER', outcome.driverId, 'rental:updated', {
      requestId: outcome.rentalRequestId,
      code,
      status: 'CONFIRMED',
      event: 'CONFIRMED',
      title: `Reserva garantida! (${code})`,
      summary: `Pagamento de ${amountText} XOF retido com segurança. Contatos liberados — peça o PIN na retirada.`,
      updatedAt: nowIso,
    });
    pushToTokens(
      [drv?.deviceToken],
      `Reserva garantida! (${code})`,
      `Pagamento de ${amountText} XOF confirmado. Contatos liberados. Peça o PIN ao entregar o veículo.`,
      { type: 'RENTAL_UPDATE', rentalId: outcome.rentalRequestId, code, status: 'CONFIRMED', event: 'CONFIRMED' }
    );
  }

  emitSocket('admin_dashboard', 'rental:confirmed', {
    requestId: outcome.rentalRequestId,
    code,
    amount: outcome.amount,
    mode: 'DIGITAL',
  });
}

export async function finalizeRentalSettlement(params: {
  requestId: string;
  actorRole: 'PASSENGER' | 'DRIVER' | 'ADMIN';
  actorId?: string;
}): Promise<{ ok: boolean; statusCode: number; error?: string; payoutAmountXof?: number; code?: string; passengerId?: string; driverId?: string | null }> {
  const row = await prisma.rentalRequest.findUnique({ where: { id: params.requestId } });
  if (!row) return { ok: false, statusCode: 404, error: 'Pedido de aluguel não encontrado.' };

  if (params.actorRole === 'PASSENGER' && row.passengerId !== params.actorId) {
    return { ok: false, statusCode: 403, error: 'Você não tem permissão para concluir este aluguel.' };
  }
  if (params.actorRole === 'DRIVER' && row.acceptedDriverId !== params.actorId) {
    return { ok: false, statusCode: 403, error: 'Este aluguel não está atribuído à sua conta.' };
  }
  if (row.status === 'DISPUTED' && params.actorRole !== 'ADMIN') {
    return { ok: false, statusCode: 400, error: 'Este aluguel está em disputa e aguarda análise do suporte.' };
  }
  if (row.status === 'COMPLETED') {
    return { ok: false, statusCode: 400, error: 'Este aluguel já foi concluído.' };
  }

  const isLegacyAccepted = row.status === 'ACCEPTED' && !row.paymentMode;
  const isDigitalEscrow = row.paymentMode === 'FULL_ESCROW' || row.paymentMode === 'DEPOSIT_ESCROW';
  const isCashHold = row.paymentMode === 'CASH_HOLD';

  if (params.actorRole === 'DRIVER') {
    if (!isLegacyAccepted && !['CONFIRMED', 'IN_PROGRESS'].includes(row.status)) {
      return { ok: false, statusCode: 400, error: 'Este aluguel ainda não está confirmado.' };
    }
    if (isDigitalEscrow) {
      if (row.status !== 'IN_PROGRESS') {
        return {
          ok: false,
          statusCode: 400,
          error: 'Valide primeiro o PIN de retirada do passageiro antes de concluir o aluguel.',
        };
      }
      const expectedEndMs = new Date(row.startDate).getTime() + Math.max(1, Number(row.days || 1)) * 86400000;
      if (Date.now() < expectedEndMs) {
        return {
          ok: false,
          statusCode: 400,
          error:
            'Peça ao passageiro para confirmar a devolução no app e liberar o pagamento agora, ou conclua após o término do período.',
        };
      }
    }
  } else if (params.actorRole === 'PASSENGER') {
    if (!isLegacyAccepted && !['CONFIRMED', 'IN_PROGRESS'].includes(row.status)) {
      return { ok: false, statusCode: 400, error: 'O aluguel só pode ser concluído após confirmação.' };
    }
  } else if (params.actorRole === 'ADMIN') {
    if (!['CONFIRMED', 'IN_PROGRESS', 'DISPUTED', 'ACCEPTED'].includes(row.status)) {
      return { ok: false, statusCode: 400, error: 'Status não permite liberação.' };
    }
  }

  const finalPrice = Number(row.finalPriceXof ?? row.currentOfferXof ?? 0);
  const commissionAmount = Number(
    row.commissionAmountXof ?? Math.round((finalPrice * Number(row.commissionPercent ?? 10)) / 100)
  );
  const amountPaid = Number(row.amountPaidXof || 0);
  const payoutAmount = isDigitalEscrow ? Math.max(0, amountPaid - commissionAmount) : 0;
  const now = new Date();
  const shortId = crypto.randomBytes(3).toString('hex').toUpperCase();
  const allowedStatuses =
    params.actorRole === 'ADMIN'
      ? ['CONFIRMED', 'IN_PROGRESS', 'DISPUTED', 'ACCEPTED']
      : ['CONFIRMED', 'IN_PROGRESS', 'ACCEPTED'];

  const settled = await prisma.$transaction(async (tx) => {
    const claim = await tx.rentalRequest.updateMany({
      where: { id: row.id, status: { in: allowedStatuses } },
      data: {
        status: 'COMPLETED',
        completedAt: now,
        payoutStatus: isLegacyAccepted
          ? 'LEGACY'
          : isCashHold
          ? 'CASH_SETTLED'
          : payoutAmount > 0
          ? 'PAID_WALLET'
          : 'COMMISSION_ONLY',
        payoutAmountXof: isLegacyAccepted ? null : payoutAmount,
        payoutRef: !isLegacyAccepted && payoutAmount > 0 ? `RNT-PAY-${row.code}-${shortId}` : row.payoutRef,
        payoutAt: isLegacyAccepted ? null : now,
      },
    });
    if (claim.count === 0) return false;

    if (isDigitalEscrow && row.acceptedDriverId) {
      if (commissionAmount > 0) {
        await tx.transaction.create({
          data: {
            rideId: null,
            driverId: row.acceptedDriverId,
            type: TransactionType.COMMISSION_FEE,
            status: TransactionStatus.COMPLETED,
            paymentMethod: PaymentMethod.WALLET,
            amount: commissionAmount,
            reference: `RNT-COMM-${row.code}-${shortId}`,
            idempotencyKey: `rental-comm-${row.id}`,
            description: `Taxa Nô Bai 245 (${row.commissionPercent}%) - aluguel ${row.code}`,
          },
        });
      }

      if (payoutAmount > 0) {
        const drvBefore = await tx.driver.findUnique({
          where: { id: row.acceptedDriverId },
          select: { walletBalance: true },
        });
        const balBefore = Number(drvBefore?.walletBalance || 0);
        const drvAfter = await tx.driver.update({
          where: { id: row.acceptedDriverId },
          data: { walletBalance: { increment: payoutAmount } },
          select: { walletBalance: true },
        });
        const balAfter = Number(drvAfter.walletBalance || 0);

        await tx.transaction.create({
          data: {
            rideId: null,
            driverId: row.acceptedDriverId,
            type: TransactionType.DRIVER_PAYOUT,
            status: TransactionStatus.COMPLETED,
            paymentMethod: PaymentMethod.WALLET,
            amount: payoutAmount,
            balanceBefore: balBefore,
            balanceAfter: balAfter,
            reference: `RNT-PAY-${row.code}-${shortId}`,
            idempotencyKey: `rental-payout-${row.id}`,
            description: `Repasse líquido aluguel ${row.code} (${row.paymentMode === 'DEPOSIT_ESCROW' ? 'excedente do sinal' : 'integral'})`,
          },
        });

        const cwDec = await tx.companyWallet.updateMany({
          where: { id: COMPANY_WALLET_ID, balance: { gte: payoutAmount } },
          data: { balance: { decrement: payoutAmount }, version: { increment: 1 } },
        });
        if (cwDec.count === 0) {
          console.warn(`[RENTAL_CW_WARN] CompanyWallet abaixo de ${payoutAmount} ao repassar aluguel ${row.code}`);
        }
      }
    }

    return true;
  });

  if (!settled) {
    return { ok: false, statusCode: 409, error: 'Conflito ao concluir aluguel. Atualize a tela e tente novamente.' };
  }

  const nowIso = now.toISOString();
  const [pax, drv] = await Promise.all([
    prisma.passenger.findUnique({ where: { id: row.passengerId }, select: { deviceToken: true } }),
    row.acceptedDriverId
      ? prisma.driver.findUnique({ where: { id: row.acceptedDriverId }, select: { deviceToken: true } })
      : null,
  ]);

  if (params.actorRole !== 'PASSENGER') {
    emitRentalSocket('PASSENGER', row.passengerId, 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: 'COMPLETED',
      event: 'COMPLETED',
      title: `Aluguel concluído (${row.code})`,
      summary: 'Seu aluguel foi encerrado com sucesso. Obrigado por usar o Nô Bai 245!',
      updatedAt: nowIso,
    });
    pushToTokens(
      [pax?.deviceToken],
      `Aluguel concluído (${row.code})`,
      'Seu aluguel foi encerrado com sucesso.',
      { type: 'RENTAL_UPDATE', rentalId: row.id, code: row.code, status: 'COMPLETED', event: 'COMPLETED' }
    );
  }

  if (row.acceptedDriverId && params.actorRole !== 'DRIVER') {
    const netText = payoutAmount > 0 ? ` ${payoutAmount.toLocaleString('pt-BR')} XOF creditados na sua carteira.` : '';
    emitRentalSocket('DRIVER', row.acceptedDriverId, 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: 'COMPLETED',
      event: 'COMPLETED',
      title: `Aluguel concluído! (${row.code})`,
      summary: `Devolução confirmada.${netText}`,
      updatedAt: nowIso,
    });
    pushToTokens(
      [drv?.deviceToken],
      `Aluguel concluído! (${row.code})`,
      `Devolução confirmada.${netText}`,
      { type: 'RENTAL_UPDATE', rentalId: row.id, code: row.code, status: 'COMPLETED', event: 'COMPLETED' }
    );
  }

  emitSocket('admin_dashboard', 'rental:completed', {
    requestId: row.id,
    code: row.code,
    payoutAmountXof: payoutAmount,
  });

  return {
    ok: true,
    statusCode: 200,
    payoutAmountXof: payoutAmount,
    code: row.code,
    passengerId: row.passengerId,
    driverId: row.acceptedDriverId,
  };
}