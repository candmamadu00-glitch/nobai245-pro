import crypto from 'crypto';
import { Request, Response } from 'express';
import { PaymentMethod, TransactionStatus, TransactionType } from '@prisma/client';
import { prisma } from '../config/prisma';
import {
  chargePassengerMobileMoney,
  formatPhoneNumber,
  isValidBissauPhone,
  verifyAndSettlePaymentIntent,
} from '../services/mobileMoneyService';
import {
  computeRentalPaymentPlan,
  generatePickupPin,
  isRentalUnlocked,
  maskContactAttempts,
  RentalPaymentMode,
  verifyPickupPin,
} from '../services/rentalSafetyService';
import {
  confirmRentalAfterDigitalPayment,
  emitRentalSocket,
  emitSocket,
  finalizeRentalSettlement,
  notifyRentalPaymentOutcome,
  pushToTokens,
} from '../services/rentalSettlementService';
import {
  hydrateRequests,
  RENTAL_CONFIG_ID,
  requireDriver,
  requirePassenger,
} from './RentalController';

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const COMPANY_WALLET_ID = 'bai245-main-wallet';

async function loadRentalConfig() {
  const cfg = await prisma.rentalConfig.findUnique({ where: { id: RENTAL_CONFIG_ID } });
  return {
    commissionPercent: Number(cfg?.commissionPercent ?? 10),
    depositPercent: Math.min(100, Math.max(10, Number(cfg?.depositPercent ?? 30))),
    paymentExpiryMinutes: Math.max(15, Number(cfg?.paymentExpiryMinutes ?? 60)),
    allowCashWithWalletHold: cfg?.allowCashWithWalletHold !== false,
  };
}

async function driverCanAccessRentalChat(request: any, driverId: string): Promise<boolean> {
  if (
    request.targetDriverId === driverId ||
    request.acceptedDriverId === driverId ||
    request.lastOfferDriverId === driverId
  ) {
    return true;
  }
  const hasOffer = await prisma.rentalOffer.findFirst({
    where: { requestId: request.id, driverId },
    select: { id: true },
  });
  return Boolean(hasOffer);
}

async function resolveChatPeerForDriver(request: any, driverId: string) {
  const allowed = await driverCanAccessRentalChat(request, driverId);
  if (!allowed) return null;
  return request.passengerId;
}

function resolveChatPeerForPassenger(request: any): string | null {
  return request.acceptedDriverId || request.lastOfferDriverId || request.targetDriverId || null;
}

async function listMessagesInternal(reqId: string) {
  return prisma.rentalMessage.findMany({
    where: { requestId: reqId },
    orderBy: { createdAt: 'asc' },
    take: 200,
  });
}

async function sendMessageInternal(params: {
  request: any;
  senderRole: 'PASSENGER' | 'DRIVER';
  senderId: string;
  rawText: string;
  peerDriverId?: string | null;
}) {
  const cleaned = String(params.rawText || '').trim();
  if (!cleaned) {
    return { status: 400, body: { success: false, error: 'Escreva uma mensagem antes de enviar.' } };
  }

  const unlocked = isRentalUnlocked(params.request);
  const check = unlocked
    ? { sanitized: cleaned.slice(0, 600), wasSanitized: false, flaggedBypass: false, bypassReason: null }
    : maskContactAttempts(cleaned);

  if (!check.sanitized) {
    return { status: 400, body: { success: false, error: 'Mensagem inválida.' } };
  }

  const msg = await prisma.rentalMessage.create({
    data: {
      requestId: params.request.id,
      senderRole: params.senderRole,
      senderId: params.senderId,
      content: check.sanitized,
      wasSanitized: check.wasSanitized,
      flaggedBypass: check.flaggedBypass,
      bypassReason: check.bypassReason,
    },
  });

  if (check.flaggedBypass) {
    emitSocket('admin_dashboard', 'rental:bypass_flagged', {
      requestId: params.request.id,
      code: params.request.code,
      senderRole: params.senderRole,
      senderId: params.senderId,
      reason: check.bypassReason,
      createdAt: msg.createdAt,
    });
  }

  const preview = check.sanitized.slice(0, 90);
  const nowIso = new Date().toISOString();

  if (params.senderRole === 'PASSENGER') {
    const targetDrvId = params.peerDriverId || resolveChatPeerForPassenger(params.request);
    if (targetDrvId) {
      const drv = await prisma.driver.findUnique({ where: { id: targetDrvId }, select: { deviceToken: true } });
      emitRentalSocket('DRIVER', targetDrvId, 'rental:message', { requestId: params.request.id, message: msg });
      emitRentalSocket('DRIVER', targetDrvId, 'rental:updated', {
        requestId: params.request.id,
        code: params.request.code,
        status: params.request.status,
        event: 'MESSAGE',
        title: `Nova mensagem (${params.request.code})`,
        summary: preview,
        updatedAt: nowIso,
      });
      pushToTokens(
        [drv?.deviceToken],
        `Nova mensagem (${params.request.code})`,
        preview,
        { type: 'RENTAL_UPDATE', rentalId: params.request.id, code: params.request.code, event: 'MESSAGE' }
      );
    }
  } else {
    const pax = await prisma.passenger.findUnique({
      where: { id: params.request.passengerId },
      select: { deviceToken: true },
    });
    emitRentalSocket('PASSENGER', params.request.passengerId, 'rental:message', {
      requestId: params.request.id,
      message: msg,
    });
    emitRentalSocket('PASSENGER', params.request.passengerId, 'rental:updated', {
      requestId: params.request.id,
      code: params.request.code,
      status: params.request.status,
      event: 'MESSAGE',
      title: `Nova mensagem (${params.request.code})`,
      summary: preview,
      updatedAt: nowIso,
    });
    pushToTokens(
      [pax?.deviceToken],
      `Nova mensagem (${params.request.code})`,
      preview,
      { type: 'RENTAL_UPDATE', rentalId: params.request.id, code: params.request.code, event: 'MESSAGE' }
    );
  }

  return {
    status: 201,
    body: {
      success: true,
      item: msg,
      contactLocked: !unlocked,
      warning: check.wasSanitized
        ? 'Por segurança e garantia da reserva, telefones, links e WhatsApp são liberados somente após a confirmação no app.'
        : null,
    },
  };
}

export async function passengerGetMessages(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const request = await prisma.rentalRequest.findFirst({ where: { id: requestId, passengerId: passenger.id } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });

    const items = await listMessagesInternal(request.id);
    await prisma.rentalMessage.updateMany({
      where: { requestId: request.id, senderRole: 'DRIVER', readAt: null },
      data: { readAt: new Date() },
    }).catch(() => {});

    return res.json({ success: true, items, isContactUnlocked: isRentalUnlocked(request) });
  } catch (err) {
    console.error('[PAX_RNT_MSG_GET_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar mensagens.' });
  }
}

export async function passengerSendMessage(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const request = await prisma.rentalRequest.findFirst({ where: { id: requestId, passengerId: passenger.id } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    if (['CANCELLED', 'DECLINED', 'EXPIRED'].includes(request.status)) {
      return res.status(400).json({ success: false, error: 'Este pedido não aceita mais mensagens.' });
    }
    const result = await sendMessageInternal({
      request,
      senderRole: 'PASSENGER',
      senderId: passenger.id,
      rawText: String(req.body?.content || ''),
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[PAX_RNT_MSG_POST_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao enviar mensagem.' });
  }
}

export async function driverGetMessages(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const request = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    const peer = await resolveChatPeerForDriver(request, driver.id);
    if (!peer) return res.status(403).json({ success: false, error: 'Você não participa deste pedido.' });

    const items = await listMessagesInternal(request.id);
    await prisma.rentalMessage.updateMany({
      where: { requestId: request.id, senderRole: 'PASSENGER', readAt: null },
      data: { readAt: new Date() },
    }).catch(() => {});

    return res.json({ success: true, items, isContactUnlocked: isRentalUnlocked(request) });
  } catch (err) {
    console.error('[DRV_RNT_MSG_GET_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar mensagens.' });
  }
}

export async function driverSendMessage(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const request = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    const peer = await resolveChatPeerForDriver(request, driver.id);
    if (!peer) return res.status(403).json({ success: false, error: 'Você não participa deste pedido.' });
    if (['CANCELLED', 'DECLINED', 'EXPIRED'].includes(request.status)) {
      return res.status(400).json({ success: false, error: 'Este pedido não aceita mais mensagens.' });
    }
    const result = await sendMessageInternal({
      request,
      senderRole: 'DRIVER',
      senderId: driver.id,
      rawText: String(req.body?.content || ''),
      peerDriverId: driver.id,
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[DRV_RNT_MSG_POST_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao enviar mensagem.' });
  }
}

export async function passengerGetPaymentOptions(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const request = await prisma.rentalRequest.findFirst({ where: { id: requestId, passengerId: passenger.id } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });

    const cfg = await loadRentalConfig();
    const finalPriceXof = Number(request.finalPriceXof ?? request.currentOfferXof ?? 0);
    const commissionPercent = Number(request.commissionPercent ?? cfg.commissionPercent);
    const depositPercent = Number(request.depositPercent ?? cfg.depositPercent);

    const fullPlan = computeRentalPaymentPlan({ finalPriceXof, commissionPercent, depositPercent, mode: 'FULL_ESCROW' });
    const depositPlan = computeRentalPaymentPlan({
      finalPriceXof,
      commissionPercent,
      depositPercent,
      mode: 'DEPOSIT_ESCROW',
    });
    const cashPlan = computeRentalPaymentPlan({ finalPriceXof, commissionPercent, depositPercent, mode: 'CASH_HOLD' });

    let cashDriverReady = false;
    if (cfg.allowCashWithWalletHold && request.acceptedDriverId) {
      const drv = await prisma.driver.findUnique({
        where: { id: request.acceptedDriverId },
        select: { walletBalance: true },
      });
      cashDriverReady = Number(drv?.walletBalance || 0) >= cashPlan.commissionHoldRequiredXof;
    }

    return res.json({
      success: true,
      requestId: request.id,
      status: request.status,
      paymentStatus: request.paymentStatus,
      paymentExpiresAt: request.paymentExpiresAt,
      passengerWalletBalanceXof: Math.floor(Number(passenger.walletBalance || 0)),
      passengerPhone: passenger.phone,
      allowCashWithWalletHold: cfg.allowCashWithWalletHold,
      cashDriverReady,
      plans: {
        FULL_ESCROW: fullPlan,
        DEPOSIT_ESCROW: depositPlan,
        CASH_HOLD: {
          ...cashPlan,
          available: cfg.allowCashWithWalletHold,
          requiresDriverHold: !cashDriverReady,
        },
      },
    });
  } catch (err) {
    console.error('[PAX_RNT_PAYOPTS_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao carregar opções de pagamento.' });
  }
}

export async function passengerInitPayment(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });

    const request = await prisma.rentalRequest.findFirst({ where: { id: requestId, passengerId: passenger.id } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
    if (request.status !== 'AWAITING_PAYMENT') {
      return res.status(400).json({ success: false, error: 'Este pedido não está aguardando pagamento.' });
    }
    if (request.paymentExpiresAt && request.paymentExpiresAt.getTime() < Date.now()) {
      await prisma.rentalRequest.update({ where: { id: request.id }, data: { status: 'EXPIRED' } }).catch(() => {});
      return res.status(400).json({ success: false, error: 'O prazo de pagamento expirou.' });
    }

    const rawMode = String(req.body?.mode || 'DEPOSIT_ESCROW').toUpperCase();
    const rawMethod = String(req.body?.method || 'ORANGE_MONEY').toUpperCase();
    if (!['FULL_ESCROW', 'DEPOSIT_ESCROW'].includes(rawMode)) {
      return res.status(400).json({ success: false, error: 'Modalidade inválida. Use FULL_ESCROW ou DEPOSIT_ESCROW.' });
    }
    if (!['WALLET', 'ORANGE_MONEY', 'MTN_MOMO'].includes(rawMethod)) {
      return res.status(400).json({ success: false, error: 'Método inválido. Use WALLET, ORANGE_MONEY ou MTN_MOMO.' });
    }

    const mode = rawMode as 'FULL_ESCROW' | 'DEPOSIT_ESCROW';
    const cfg = await loadRentalConfig();
    const plan = computeRentalPaymentPlan({
      finalPriceXof: Number(request.finalPriceXof ?? request.currentOfferXof ?? 0),
      commissionPercent: Number(request.commissionPercent ?? cfg.commissionPercent),
      depositPercent: Number(request.depositPercent ?? cfg.depositPercent),
      mode,
    });

    if (plan.amountDueNowXof <= 0) {
      return res.status(400).json({ success: false, error: 'Valor inválido para cobrança.' });
    }

    const shortId = crypto.randomBytes(3).toString('hex').toUpperCase();
    const paymentRef = `RNT-${request.code}-${shortId}`;

    if (rawMethod === 'WALLET') {
      const outcome = await prisma.$transaction(async (tx) => {
        const debit = await tx.passenger.updateMany({
          where: { id: passenger.id, walletBalance: { gte: plan.amountDueNowXof } },
          data: { walletBalance: { decrement: plan.amountDueNowXof } },
        });
        if (debit.count === 0) return { insufficient: true as const };

        const settled = await confirmRentalAfterDigitalPayment(tx, {
          rentalId: request.id,
          paidAmountXof: plan.amountDueNowXof,
          paymentMethod: PaymentMethod.WALLET,
          paymentRef,
          uniqueKey: `wallet-${paymentRef}`,
          paymentModeOverride: mode,
          depositPercentOverride: plan.effectiveDepositPercent,
          remainingOnPickupOverride: plan.remainingOnPickupXof,
          abortIfUnavailable: true,
        });
        return { insufficient: false as const, settled };
      }).catch((err) => {
        if (err?.message === 'RENTAL_STATUS_CONFLICT') return { conflict: true as const };
        throw err;
      });

      if ('insufficient' in outcome && outcome.insufficient) {
        return res.status(402).json({
          success: false,
          code: 'INSUFFICIENT_WALLET_BALANCE',
          requiredXof: plan.amountDueNowXof,
          currentBalanceXof: Math.floor(Number(passenger.walletBalance || 0)),
          error: 'Saldo insuficiente na carteira. Recarregue ou pague via Orange Money / MTN MoMo.',
        });
      }
      if (!('settled' in outcome)) {
        return res.status(409).json({ success: false, error: 'O pedido mudou de status. Atualize a tela.' });
      }

      await notifyRentalPaymentOutcome(outcome.settled);
      const refreshed = await prisma.rentalRequest.findUnique({
        where: { id: request.id },
        include: { offers: { orderBy: { createdAt: 'asc' } } },
      });
      const [hydrated] = refreshed
        ? await hydrateRequests([refreshed], { role: 'PASSENGER', userId: passenger.id })
        : [null];
      return res.json({ success: true, status: 'CONFIRMED', item: hydrated, plan });
    }

    const formattedPhone = formatPhoneNumber(String(req.body?.phone || passenger.phone || ''));
    if (!isValidBissauPhone(formattedPhone)) {
      return res.status(400).json({ success: false, error: 'Informe um número válido da Guiné-Bissau (+245).' });
    }

    const lock = await prisma.rentalRequest.updateMany({
      where: {
        id: request.id,
        status: 'AWAITING_PAYMENT',
        OR: [
          { paymentStatus: { in: ['UNPAID', 'AWAITING_DRIVER_HOLD'] } },
          { paymentStatus: 'PENDING_PROVIDER', updatedAt: { lt: new Date(Date.now() - 2 * 60000) } },
        ],
      },
      data: {
        paymentMode: mode,
        paymentMethod: rawMethod,
        paymentStatus: 'PENDING_PROVIDER',
        amountDueNowXof: plan.amountDueNowXof,
        remainingOnPickupXof: plan.remainingOnPickupXof,
        depositPercent: plan.effectiveDepositPercent,
        paymentRef,
      },
    });
    if (lock.count === 0) {
      return res.status(409).json({
        success: false,
        error: 'Já existe uma cobrança em andamento. Aguarde a confirmação ou toque em verificar pagamento.',
      });
    }

    const charge = await chargePassengerMobileMoney({
      passengerId: passenger.id,
      rideId: request.id,
      phone: formattedPhone,
      amount: plan.amountDueNowXof,
      provider: rawMethod,
      transactionId: paymentRef,
      isWalletRecharge: false,
    });

    if (!charge.success) {
      await prisma.rentalRequest.updateMany({
        where: { id: request.id, paymentRef, paymentStatus: 'PENDING_PROVIDER' },
        data: { paymentStatus: 'UNPAID' },
      }).catch(() => {});
      return res.status(502).json({
        success: false,
        error: (charge as any).details || 'Não foi possível iniciar a cobrança no Mobile Money. Tente novamente.',
      });
    }

    return res.json({
      success: true,
      status: 'PENDING_WEBHOOK',
      reference: charge.reference || paymentRef,
      paymentUrl: (charge as any).paymentUrl || null,
      amountDueNowXof: plan.amountDueNowXof,
      plan,
    });
  } catch (err) {
    console.error('[PAX_RNT_PAY_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao iniciar pagamento do aluguel.' });
  }
}

export async function passengerSelectCashMode(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const cfg = await loadRentalConfig();
    if (!cfg.allowCashWithWalletHold) {
      return res.status(400).json({ success: false, error: 'Pagamento em dinheiro está desativado no momento.' });
    }

    const request = await prisma.rentalRequest.findFirst({ where: { id: requestId, passengerId: passenger.id } });
    if (!request || request.status !== 'AWAITING_PAYMENT') {
      return res.status(400).json({ success: false, error: 'Pedido não está aguardando pagamento.' });
    }
    if (request.paymentStatus === 'PENDING_PROVIDER') {
      return res.status(400).json({ success: false, error: 'Aguarde a verificação da cobrança Mobile Money pendente.' });
    }

    const plan = computeRentalPaymentPlan({
      finalPriceXof: Number(request.finalPriceXof ?? request.currentOfferXof ?? 0),
      commissionPercent: Number(request.commissionPercent ?? cfg.commissionPercent),
      depositPercent: Number(request.depositPercent ?? cfg.depositPercent),
      mode: 'CASH_HOLD',
    });

    await prisma.rentalRequest.update({
      where: { id: request.id },
      data: {
        paymentMode: 'CASH_HOLD',
        paymentMethod: 'CASH',
        paymentStatus: 'AWAITING_DRIVER_HOLD',
        amountDueNowXof: 0,
        remainingOnPickupXof: plan.remainingOnPickupXof,
      },
    });

    if (request.acceptedDriverId) {
      const drv = await prisma.driver.findUnique({ where: { id: request.acceptedDriverId }, select: { deviceToken: true } });
      const commText = plan.commissionAmountXof.toLocaleString('pt-BR');
      emitRentalSocket('DRIVER', request.acceptedDriverId, 'rental:updated', {
        requestId: request.id,
        code: request.code,
        status: 'AWAITING_PAYMENT',
        event: 'CASH_REQUESTED',
        title: `Reserva em dinheiro (${request.code})`,
        summary: `Cliente quer pagar na retirada. Garanta a taxa de ${commText} XOF pela carteira para liberar contato.`,
        updatedAt: new Date().toISOString(),
      });
      pushToTokens(
        [drv?.deviceToken],
        `Reserva em dinheiro (${request.code})`,
        `Confirme a reserva da taxa (${commText} XOF) na carteira para liberar os contatos e o PIN.`,
        { type: 'RENTAL_UPDATE', rentalId: request.id, code: request.code, status: 'AWAITING_PAYMENT', event: 'CASH_REQUESTED' }
      );
    }

    const refreshed = await prisma.rentalRequest.findUnique({
      where: { id: request.id },
      include: { offers: { orderBy: { createdAt: 'asc' } } },
    });
    const [hydrated] = refreshed
      ? await hydrateRequests([refreshed], { role: 'PASSENGER', userId: passenger.id })
      : [null];
    return res.json({ success: true, item: hydrated, plan });
  } catch (err) {
    console.error('[PAX_RNT_CASH_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao selecionar pagamento em dinheiro.' });
  }
}

export async function passengerVerifyPayment(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const request = await prisma.rentalRequest.findFirst({ where: { id: requestId, passengerId: passenger.id } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });

    let verification: any = { status: request.paymentStatus, settled: request.paymentStatus === 'PAID' };
    if (request.status === 'AWAITING_PAYMENT' && request.paymentRef) {
      verification = await verifyAndSettlePaymentIntent(request.paymentRef);
      if (verification?.settlement?.isRentalRequest) {
        await notifyRentalPaymentOutcome(verification.settlement);
      }
    }

    const refreshed = await prisma.rentalRequest.findUnique({
      where: { id: request.id },
      include: { offers: { orderBy: { createdAt: 'asc' } } },
    });
    const [hydrated] = refreshed
      ? await hydrateRequests([refreshed], { role: 'PASSENGER', userId: passenger.id })
      : [null];
    return res.json({ success: true, verification, item: hydrated });
  } catch (err) {
    console.error('[PAX_RNT_VERIFY_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao verificar pagamento.' });
  }
}

export async function driverConfirmCashHold(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const cfg = await loadRentalConfig();
    if (!cfg.allowCashWithWalletHold) {
      return res.status(400).json({ success: false, error: 'Reserva em dinheiro com trava de carteira está desativada.' });
    }

    const request = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!request || request.acceptedDriverId !== driver.id) {
      return res.status(404).json({ success: false, error: 'Pedido não encontrado para esta conta.' });
    }
    if (request.status !== 'AWAITING_PAYMENT') {
      return res.status(400).json({ success: false, error: 'Este pedido não está mais aguardando garantia.' });
    }
    if (request.paymentStatus === 'PENDING_PROVIDER') {
      return res.status(400).json({ success: false, error: 'O passageiro tem um pagamento Mobile Money em andamento.' });
    }

    const finalPriceXof = Number(request.finalPriceXof ?? request.currentOfferXof ?? 0);
    const plan = computeRentalPaymentPlan({
      finalPriceXof,
      commissionPercent: Number(request.commissionPercent ?? cfg.commissionPercent),
      depositPercent: Number(request.depositPercent ?? cfg.depositPercent),
      mode: 'CASH_HOLD',
    });

    const holdAmount = plan.commissionHoldRequiredXof;
    const shortId = crypto.randomBytes(3).toString('hex').toUpperCase();
    const now = new Date();
    const { pin, hash } = generatePickupPin(request.id);

    const outcome = await prisma.$transaction(async (tx) => {
      const claim = await tx.rentalRequest.updateMany({
        where: {
          id: request.id,
          acceptedDriverId: driver.id,
          status: 'AWAITING_PAYMENT',
          paymentStatus: { in: ['UNPAID', 'AWAITING_DRIVER_HOLD'] },
        },
        data: {
          status: 'CONFIRMED',
          paymentMode: 'CASH_HOLD',
          paymentMethod: 'CASH',
          paymentStatus: 'COMMISSION_HELD',
          amountDueNowXof: 0,
          remainingOnPickupXof: finalPriceXof,
          amountPaidXof: 0,
          commissionHeldXof: holdAmount,
          paymentRef: `RNT-HOLD-${request.code}-${shortId}`,
          paidAt: now,
          confirmedAt: now,
          pickupPinHash: hash,
          pickupPinPlain: pin,
          pickupPinAttempts: 0,
          payoutStatus: 'CASH_PENDING',
        },
      });
      if (claim.count === 0) return { conflict: true as const };

      if (holdAmount > 0) {
        const drvBefore = await tx.driver.findUnique({ where: { id: driver.id }, select: { walletBalance: true } });
        const debit = await tx.driver.updateMany({
          where: { id: driver.id, walletBalance: { gte: holdAmount } },
          data: { walletBalance: { decrement: holdAmount } },
        });
        if (debit.count === 0) {
          throw new Error('INSUFFICIENT_BALANCE');
        }
        const drvAfter = await tx.driver.findUnique({ where: { id: driver.id }, select: { walletBalance: true } });
        await tx.transaction.create({
          data: {
            rideId: null,
            driverId: driver.id,
            type: TransactionType.COMMISSION_FEE,
            status: TransactionStatus.COMPLETED,
            paymentMethod: PaymentMethod.WALLET,
            amount: holdAmount,
            balanceBefore: Number(drvBefore?.walletBalance || 0),
            balanceAfter: Number(drvAfter?.walletBalance || 0),
            reference: `RNT-HOLD-${request.code}-${shortId}`,
            idempotencyKey: `rental-cash-hold-${request.id}`,
            description: `Comissão (${plan.commissionPercent}%) garantida para reserva em dinheiro ${request.code}`,
          },
        });
        await tx.companyWallet.upsert({
          where: { id: COMPANY_WALLET_ID },
          update: { balance: { increment: holdAmount }, totalCollected: { increment: holdAmount }, version: { increment: 1 } },
          create: { id: COMPANY_WALLET_ID, balance: holdAmount, totalCollected: holdAmount, version: 1 },
        });
      }

      return { conflict: false as const };
    }).catch((err) => {
      if (err?.message === 'INSUFFICIENT_BALANCE') return { insufficient: true as const };
      throw err;
    });

    if ('insufficient' in outcome && outcome.insufficient) {
      const current = Math.floor(Number(driver.walletBalance || 0));
      return res.status(402).json({
        success: false,
        code: 'INSUFFICIENT_WALLET_BALANCE',
        requiredXof: holdAmount,
        currentBalanceXof: current,
        shortfallXof: Math.max(0, holdAmount - current),
        error: `Saldo insuficiente. Recarregue ${Math.max(0, holdAmount - current).toLocaleString('pt-BR')} XOF na carteira para garantir a comissão e liberar os contatos.`,
      });
    }
    if ('conflict' in outcome && outcome.conflict) {
      return res.status(409).json({ success: false, error: 'Conflito ao confirmar a reserva. Atualize a tela.' });
    }

    const pax = await prisma.passenger.findUnique({ where: { id: request.passengerId }, select: { deviceToken: true } });
    emitRentalSocket('PASSENGER', request.passengerId, 'rental:updated', {
      requestId: request.id,
      code: request.code,
      status: 'CONFIRMED',
      event: 'CONFIRMED',
      title: `Reserva confirmada! (${request.code})`,
      summary: `Pagamento em dinheiro na retirada (${finalPriceXof.toLocaleString('pt-BR')} XOF). Contatos e PIN liberados!`,
      updatedAt: now.toISOString(),
    });
    pushToTokens(
      [pax?.deviceToken],
      `Reserva confirmada! (${request.code})`,
      `Pagamento em dinheiro combinado na retirada. Abra o app para ver o contato e seu PIN.`,
      { type: 'RENTAL_UPDATE', rentalId: request.id, code: request.code, status: 'CONFIRMED', event: 'CONFIRMED' }
    );
    emitSocket('admin_dashboard', 'rental:confirmed', {
      requestId: request.id,
      code: request.code,
      mode: 'CASH_HOLD',
      commissionHeldXof: holdAmount,
    });

    const refreshed = await prisma.rentalRequest.findUnique({
      where: { id: request.id },
      include: { offers: { orderBy: { createdAt: 'asc' } } },
    });
    const [hydrated] = refreshed
      ? await hydrateRequests([refreshed], { role: 'DRIVER', userId: driver.id })
      : [null];
    return res.json({ success: true, item: hydrated });
  } catch (err) {
    console.error('[DRV_RNT_CASH_HOLD_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao garantir comissão pela carteira.' });
  }
}

export async function driverVerifyPickupPin(req: any, res: Response): Promise<Response> {
  const driver = await requireDriver(req, res);
  if (!driver) return res;
  try {
    const requestId = String(req.params.id || '');
    const pinInput = String(req.body?.pin || '').replace(/\D/g, '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    if (pinInput.length !== 6) return res.status(400).json({ success: false, error: 'Digite o PIN de 6 dígitos do passageiro.' });

    const request = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!request || request.acceptedDriverId !== driver.id) {
      return res.status(404).json({ success: false, error: 'Aluguel não encontrado.' });
    }
    if (request.status !== 'CONFIRMED') {
      return res.status(400).json({ success: false, error: 'O PIN só pode ser validado em reservas confirmadas.' });
    }
    if (Number(request.pickupPinAttempts || 0) >= 5) {
      return res.status(429).json({
        success: false,
        error: 'Muitas tentativas inválidas. Fale com o suporte Nô Bai 245 para liberar a retirada.',
      });
    }

    const ok = verifyPickupPin(request.id, pinInput, request.pickupPinHash);
    if (!ok) {
      await prisma.rentalRequest.update({
        where: { id: request.id },
        data: { pickupPinAttempts: { increment: 1 } },
      });
      const left = Math.max(0, 4 - Number(request.pickupPinAttempts || 0));
      return res.status(400).json({
        success: false,
        error: `PIN incorreto. Restam ${left} tentativa(s).`,
      });
    }

    const now = new Date();
    await prisma.rentalRequest.update({
      where: { id: request.id },
      data: {
        status: 'IN_PROGRESS',
        pickupPinVerifiedAt: now,
        startedAt: now,
      },
    });

    const pax = await prisma.passenger.findUnique({ where: { id: request.passengerId }, select: { deviceToken: true } });
    emitRentalSocket('PASSENGER', request.passengerId, 'rental:updated', {
      requestId: request.id,
      code: request.code,
      status: 'IN_PROGRESS',
      event: 'STARTED',
      title: `Retirada confirmada (${request.code})`,
      summary: 'PIN validado! Seu aluguel está em andamento. Bom trajeto!',
      updatedAt: now.toISOString(),
    });
    pushToTokens(
      [pax?.deviceToken],
      `Retirada confirmada (${request.code})`,
      'O PIN foi validado e seu aluguel já começou.',
      { type: 'RENTAL_UPDATE', rentalId: request.id, code: request.code, status: 'IN_PROGRESS', event: 'STARTED' }
    );

    const refreshed = await prisma.rentalRequest.findUnique({
      where: { id: request.id },
      include: { offers: { orderBy: { createdAt: 'asc' } } },
    });
    const [hydrated] = refreshed
      ? await hydrateRequests([refreshed], { role: 'DRIVER', userId: driver.id })
      : [null];
    return res.json({ success: true, item: hydrated });
  } catch (err) {
    console.error('[DRV_RNT_PIN_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao validar PIN de retirada.' });
  }
}

export async function passengerCompleteRental(req: any, res: Response): Promise<Response> {
  const passenger = await requirePassenger(req, res);
  if (!passenger) return res;
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const result = await finalizeRentalSettlement({
      requestId,
      actorRole: 'PASSENGER',
      actorId: passenger.id,
    });
    if (!result.ok) return res.status(result.statusCode).json({ success: false, error: result.error });
    return res.json({ success: true, payoutAmountXof: result.payoutAmountXof || 0 });
  } catch (err) {
    console.error('[PAX_RNT_COMPLETE_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao concluir aluguel.' });
  }
}

export async function openRentalDispute(req: any, res: Response): Promise<Response> {
  const userId = String(req.user?.id || '');
  const roleHeader = String(req.path || '').includes('/driver/') ? 'DRIVER' : 'PASSENGER';
  try {
    const requestId = String(req.params.id || '');
    const reason = String(req.body?.reason || '').trim().slice(0, 400);
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    if (reason.length < 5) {
      return res.status(400).json({ success: false, error: 'Descreva o motivo da disputa ou cancelamento (mín. 5 caracteres).' });
    }

    const request = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });

    const isOwner =
      (roleHeader === 'PASSENGER' && request.passengerId === userId) ||
      (roleHeader === 'DRIVER' && request.acceptedDriverId === userId);
    if (!isOwner) return res.status(403).json({ success: false, error: 'Sem permissão neste aluguel.' });
    if (!['CONFIRMED', 'IN_PROGRESS', 'ACCEPTED'].includes(request.status)) {
      return res.status(400).json({ success: false, error: 'Disputa só pode ser aberta em aluguéis confirmados ou em andamento.' });
    }

    const now = new Date();
    await prisma.rentalRequest.update({
      where: { id: request.id },
      data: {
        status: 'DISPUTED',
        disputeReason: reason,
        disputedAt: now,
        disputedByRole: roleHeader,
        disputedById: UUID_RE.test(userId) ? userId : null,
      },
    });

    if (roleHeader === 'PASSENGER' && request.acceptedDriverId) {
      emitRentalSocket('DRIVER', request.acceptedDriverId, 'rental:updated', {
        requestId: request.id,
        code: request.code,
        status: 'DISPUTED',
        event: 'DISPUTED',
        title: `Disputa aberta (${request.code})`,
        summary: 'O passageiro solicitou revisão do suporte. O saldo fica protegido até análise.',
        updatedAt: now.toISOString(),
      });
    } else if (roleHeader === 'DRIVER') {
      emitRentalSocket('PASSENGER', request.passengerId, 'rental:updated', {
        requestId: request.id,
        code: request.code,
        status: 'DISPUTED',
        event: 'DISPUTED',
        title: `Disputa aberta (${request.code})`,
        summary: 'O proprietário solicitou revisão do suporte. Nossa equipe vai analisar.',
        updatedAt: now.toISOString(),
      });
    }
    emitSocket('admin_dashboard', 'rental:disputed', { requestId: request.id, code: request.code, reason, by: roleHeader });
    return res.json({ success: true });
  } catch (err) {
    console.error('[RNT_DISPUTE_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao abrir disputa.' });
  }
}

export async function reportBypassAttempt(req: any, res: Response): Promise<Response> {
  const userId = String(req.user?.id || '');
  const roleHeader = String(req.path || '').includes('/driver/') ? 'DRIVER' : 'PASSENGER';
  try {
    const requestId = String(req.params.id || '');
    const details = String(req.body?.details || 'Relatou tentativa de fechar fora do aplicativo.').trim().slice(0, 300);
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });

    const request = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!request) return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });

    const isPart =
      (roleHeader === 'PASSENGER' && request.passengerId === userId) ||
      (roleHeader === 'DRIVER' && (await driverCanAccessRentalChat(request, userId)));
    if (!isPart) return res.status(403).json({ success: false, error: 'Sem permissão neste pedido.' });

    await prisma.$transaction([
      prisma.rentalRequest.update({
        where: { id: request.id },
        data: { bypassReportCount: { increment: 1 } },
      }),
      prisma.rentalMessage.create({
        data: {
          requestId: request.id,
          senderRole: 'SYSTEM',
          content: `Denúncia registrada para auditoria do suporte Nô Bai 245.`,
          flaggedBypass: true,
          bypassReason: `USER_REPORT_${roleHeader}: ${details}`.slice(0, 80),
        },
      }),
    ]);

    emitSocket('admin_dashboard', 'rental:bypass_reported', {
      requestId: request.id,
      code: request.code,
      reportedBy: roleHeader,
      details,
    });
    return res.json({ success: true, message: 'Relato enviado ao suporte para análise.' });
  } catch (err) {
    console.error('[RNT_BYPASS_REP_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao registrar denúncia.' });
  }
}

export async function adminListMessages(req: Request, res: Response): Promise<Response> {
  try {
    const requestId = String(req.params.id || '');
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    const items = await listMessagesInternal(requestId);
    return res.json({ success: true, items });
  } catch (err) {
    console.error('[ADM_RNT_MSG_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao listar mensagens.' });
  }
}

async function logEscrowAdminAudit(req: any, action: string, targetId: string, payload: Record<string, any>) {
  try {
    const adminId = String(req?.user?.id || '');
    if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(adminId)) return;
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
        targetType: 'RENTAL_REQUEST',
        targetId: String(targetId).slice(0, 100),
        ipAddress: ipAddress ? String(ipAddress).slice(0, 45) : null,
        payload,
      },
    });
  } catch (err) {
    console.warn('[RENTAL_ESCROW_AUDIT_SKIP]', err);
  }
}

export async function adminResolveDispute(req: any, res: Response): Promise<Response> {
  try {
    const requestId = String(req.params.id || '');
    const decision = String(req.body?.decision || '').toUpperCase();
    const note = String(req.body?.note || '').trim().slice(0, 240);
    if (!UUID_RE.test(requestId)) return res.status(400).json({ success: false, error: 'Pedido inválido.' });
    if (!['RELEASE_DRIVER', 'REFUND_PASSENGER'].includes(decision)) {
      return res.status(400).json({ success: false, error: 'Decisão inválida. Use RELEASE_DRIVER ou REFUND_PASSENGER.' });
    }

    if (decision === 'RELEASE_DRIVER') {
      const result = await finalizeRentalSettlement({
        requestId,
        actorRole: 'ADMIN',
        actorId: String(req.user?.id || ''),
      });
      if (!result.ok) return res.status(result.statusCode).json({ success: false, error: result.error });
      emitSocket('admin_dashboard', 'rental:updated', {
        requestId,
        decision,
        event: 'RELEASED',
        updatedAt: new Date().toISOString(),
      });
      await logEscrowAdminAudit(req, 'RENTAL_DISPUTE_RELEASE', requestId, {
        code: result.code || undefined,
        decision,
        note: note || undefined,
        payoutAmountXof: result.payoutAmountXof || 0,
      });
      return res.json({ success: true, decision, payoutAmountXof: result.payoutAmountXof || 0 });
    }

    const row = await prisma.rentalRequest.findUnique({ where: { id: requestId } });
    if (!row || !['DISPUTED', 'CONFIRMED', 'IN_PROGRESS'].includes(row.status)) {
      return res.status(400).json({ success: false, error: 'Pedido não está elegível para estorno.' });
    }

    const shortId = crypto.randomBytes(3).toString('hex').toUpperCase();
    const refundPax = Number(row.amountPaidXof || 0);
    const refundDrvComm = Number(row.commissionHeldXof || 0);

    const ok = await prisma.$transaction(async (tx) => {
      const claim = await tx.rentalRequest.updateMany({
        where: { id: row.id, status: { in: ['DISPUTED', 'CONFIRMED', 'IN_PROGRESS'] } },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelReason: note || 'Cancelado e estornado pelo suporte',
          paymentStatus: refundPax > 0 || refundDrvComm > 0 ? 'REFUNDED' : row.paymentStatus,
          payoutStatus: 'REFUNDED',
        },
      });
      if (claim.count === 0) return false;

      if (refundPax > 0) {
        const paxBefore = await tx.passenger.findUnique({
          where: { id: row.passengerId },
          select: { walletBalance: true },
        });
        const paxAfter = await tx.passenger.update({
          where: { id: row.passengerId },
          data: { walletBalance: { increment: refundPax } },
          select: { walletBalance: true },
        });
        await tx.transaction.create({
          data: {
            rideId: null,
            passengerId: row.passengerId,
            type: TransactionType.REFUND,
            status: TransactionStatus.COMPLETED,
            paymentMethod: PaymentMethod.WALLET,
            amount: refundPax,
            balanceBefore: Number(paxBefore?.walletBalance || 0),
            balanceAfter: Number(paxAfter.walletBalance || 0),
            reference: `RNT-ADMREF-${row.code}-${shortId}`,
            idempotencyKey: `rental-adm-ref-pax-${row.id}`,
            description: `Estorno administrativo do aluguel ${row.code}`,
          },
        });
        const cwPax = await tx.companyWallet.updateMany({
          where: { id: COMPANY_WALLET_ID, balance: { gte: refundPax } },
          data: { balance: { decrement: refundPax }, version: { increment: 1 } },
        });
        if (cwPax.count === 0) {
          console.warn('[ADM_RNT_REFUND_CW_PAX_SKIP]', { requestId: row.id, code: row.code, refundPax });
        }
      }

      if (refundDrvComm > 0 && row.acceptedDriverId) {
        const drvBefore = await tx.driver.findUnique({
          where: { id: row.acceptedDriverId },
          select: { walletBalance: true },
        });
        const drvAfter = await tx.driver.update({
          where: { id: row.acceptedDriverId },
          data: { walletBalance: { increment: refundDrvComm } },
          select: { walletBalance: true },
        });
        await tx.transaction.create({
          data: {
            rideId: null,
            driverId: row.acceptedDriverId,
            type: TransactionType.REFUND,
            status: TransactionStatus.COMPLETED,
            paymentMethod: PaymentMethod.WALLET,
            amount: refundDrvComm,
            balanceBefore: Number(drvBefore?.walletBalance || 0),
            balanceAfter: Number(drvAfter.walletBalance || 0),
            reference: `RNT-ADMCREF-${row.code}-${shortId}`,
            idempotencyKey: `rental-adm-ref-drv-${row.id}`,
            description: `Devolução de comissão reservada - aluguel ${row.code}`,
          },
        });
        const cwDrv = await tx.companyWallet.updateMany({
          where: { id: COMPANY_WALLET_ID, balance: { gte: refundDrvComm } },
          data: { balance: { decrement: refundDrvComm }, version: { increment: 1 } },
        });
        if (cwDrv.count === 0) {
          console.warn('[ADM_RNT_REFUND_CW_DRV_SKIP]', { requestId: row.id, code: row.code, refundDrvComm });
        }
      }

      return true;
    });

    if (!ok) return res.status(409).json({ success: false, error: 'Conflito ao estornar pedido.' });

    emitRentalSocket('PASSENGER', row.passengerId, 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: 'CANCELLED',
      event: 'REFUNDED',
      title: `Estorno concluído (${row.code})`,
      summary: refundPax > 0 ? `${refundPax.toLocaleString('pt-BR')} XOF devolvidos na sua carteira.` : 'Reserva cancelada pelo suporte.',
      updatedAt: new Date().toISOString(),
    });
    if (row.acceptedDriverId) {
      emitRentalSocket('DRIVER', row.acceptedDriverId, 'rental:updated', {
        requestId: row.id,
        code: row.code,
        status: 'CANCELLED',
        event: 'REFUNDED',
        title: `Disputa encerrada (${row.code})`,
        summary: refundDrvComm > 0 ? `Taxa de ${refundDrvComm.toLocaleString('pt-BR')} XOF devolvida à sua carteira.` : 'Reserva cancelada pelo suporte.',
        updatedAt: new Date().toISOString(),
      });
    }
    emitSocket('admin_dashboard', 'rental:updated', {
      requestId: row.id,
      code: row.code,
      status: 'CANCELLED',
      event: 'REFUNDED',
      updatedAt: new Date().toISOString(),
    });
    await logEscrowAdminAudit(req, 'RENTAL_DISPUTE_REFUND', row.id, {
      code: row.code,
      decision,
      note: note || undefined,
      refundPaxXof: refundPax,
      refundDriverCommXof: refundDrvComm,
    });
    return res.json({ success: true, decision, refundPaxXof: refundPax, refundDriverCommXof: refundDrvComm });
  } catch (err) {
    console.error('[ADM_RNT_RESOLVE_ERR]', err);
    return res.status(500).json({ success: false, error: 'Erro ao resolver disputa.' });
  }
}