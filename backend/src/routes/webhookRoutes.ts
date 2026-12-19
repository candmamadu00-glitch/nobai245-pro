import { notifyRentalPaymentOutcome } from '../services/rentalSettlementService';
import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { prisma } from '../config/prisma';
import { getIo } from '../server';
import { processWebhookConfirmation } from '../services/mobileMoneyService';
import { notifyDriversNewRide } from '../services/rideService';

const router = Router();

const ORANGE_WEBHOOK_SECRET = process.env.ORANGE_WEBHOOK_SECRET || '';
const MTN_WEBHOOK_SECRET = process.env.MTN_WEBHOOK_SECRET || '';
const SMS_GATEWAY_SECRET = process.env.SMS_GATEWAY_SECRET || '';

const ALLOWED_IPS = (process.env.ALLOWED_WEBHOOK_IPS || '127.0.0.1,192.168.1.1')
  .split(',')
  .map((ip) => ip.trim());

const ipWhitelistMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  if (process.env.NODE_ENV !== 'production' || process.env.DISABLE_WEBHOOK_IP_CHECK === 'true') {
    return next();
  }

  const forwardedFor = req.headers['x-forwarded-for'];
  const forwardedString = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
  const rawIp = typeof forwardedString === 'string'
    ? forwardedString.split(',')[0].trim()
    : req.socket.remoteAddress || '';

  const cleanIp = rawIp.startsWith('::ffff:') ? rawIp.replace('::ffff:', '') : rawIp;

  if (!ALLOWED_IPS.includes(cleanIp)) {
    console.warn(`🚨 [WEBHOOK SECURITY] Acesso negado para IP: ${cleanIp}`);
    res.status(403).json({ error: 'Acesso negado. Origem não confiável.' });
    return;
  }
  next();
};

function secureCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  try {
    const aBuffer = Buffer.from(a);
    const bBuffer = Buffer.from(b);
    if (aBuffer.length !== bBuffer.length) return false;
    return crypto.timingSafeEqual(aBuffer, bBuffer);
  } catch {
    return false;
  }
}

async function emitSuccessSockets(
  rideId?: string | null,
  passengerId?: string | null,
  driverId?: string | null,
  newBalance?: number,
  amount?: number
) {
  const io = getIo();

  if (rideId) {
    const updateResult = await prisma.ride.updateMany({
      where: { id: rideId, status: 'AWAITING_PAYMENT' },
      data: { status: 'SEARCHING' }
    });

    if (updateResult.count > 0) {
      const confirmedRide = await prisma.ride.findUnique({ where: { id: rideId } });
      if (io && confirmedRide) {
        io.to(rideId).to(confirmedRide.passengerId).to(`passenger_${confirmedRide.passengerId}`).emit('payment:confirmed', {
          rideId, status: 'SEARCHING', paymentMethod: confirmedRide.paymentMethod,
          message: 'Pagamento confirmado! Buscando motoristas próximos...'
        });
      }

      await notifyDriversNewRide(rideId).catch((err) => {
        console.warn('⚠️ [WEBHOOK] Falha ao despachar notificação para motoristas:', err?.message || err);
      });
    }
    return;
  }

  if (driverId) {
    const driver = await prisma.driver.findUnique({ where: { id: driverId }, select: { walletBalance: true } });
    const finalBal = newBalance !== undefined ? newBalance : Number(driver?.walletBalance || 0);
    if (io) {
      io.to(driverId)
        .to(`driver_${driverId}`)
        .to(`driver:${driverId}`)
        .to(`user_${driverId}`)
        .emit('wallet:updated', {
          message: amount ? `Recarga de ${amount} XOF confirmada com sucesso!` : 'Recarga confirmada com sucesso!',
          walletBalance: finalBal,
          balance: finalBal
        });
    }
  } else if (passengerId) {
    const passenger = await prisma.passenger.findUnique({ where: { id: passengerId }, select: { walletBalance: true } });
    const finalBal = newBalance !== undefined ? newBalance : Number(passenger?.walletBalance || 0);
    if (io) {
      io.to(passengerId)
        .to(`passenger_${passengerId}`)
        .to(`user_${passengerId}`)
        .emit('wallet:updated', {
          message: amount ? `Recarga de ${amount} XOF realizada com sucesso!` : 'Recarga realizada com sucesso!',
          walletBalance: finalBal,
          balance: finalBal
        });
    }
  }
}

// -----------------------------------------------------------------------------
// 🤖 RECARGA DE MOTORISTA VIA LEITURA DE SMS (COMPATÍVEL COM FCFA E XOF)
// -----------------------------------------------------------------------------
router.all('/sms-gateway', async (req: Request, res: Response): Promise<any> => {
  try {
    // 🔍 Log de diagnóstico bruto para inspecionar o envio do celular
    console.log('🔍 [PAYLOAD BRUTO RECEBIDO]:', JSON.stringify({ body: req.body, query: req.query }, null, 2));

    let payload: any = req.body;

    if (typeof req.body === 'string') {
      try {
        payload = JSON.parse(req.body);
      } catch {
        const params = new URLSearchParams(req.body);
        payload = Object.fromEntries(params.entries());
      }
    }

    if (!payload || typeof payload !== 'object' || Object.keys(payload).length === 0) {
      payload = req.query;
    }

    // 2. Extração do secret de autenticação
    const secret = (req.headers['x-secret'] || payload?.secret || req.query?.secret) as string;

    if (!SMS_GATEWAY_SECRET) {
      console.error('🚨 [SMS GATEWAY] SMS_GATEWAY_SECRET não configurado no ambiente (.env).');
      return res.status(503).json({ error: 'Gateway SMS não configurado no servidor.' });
    }

    if (!secureCompare(secret, SMS_GATEWAY_SECRET)) {
      console.warn('🚨 [SMS GATEWAY] Tentativa de acesso com secret inválido.');
      return res.status(401).json({ error: 'Secret de autenticação inválido.' });
    }

    // 3. Busca de campos com nomes alternativos enviáveis por gateways de SMS
    let rawMessage = payload?.message || payload?.text || payload?.content || payload?.body || req.query?.message || req.query?.text || '';
    let rawSender = payload?.sender || payload?.from || payload?.phone || req.query?.sender || req.query?.from || '';

    // 4. Decodificação de URL (remove %20, %25, etc.)
    if (typeof rawMessage === 'string') {
      try { rawMessage = decodeURIComponent(rawMessage); } catch {}
    }
    if (typeof rawSender === 'string') {
      try { rawSender = decodeURIComponent(rawSender); } catch {}
    }

    const message = String(rawMessage).trim();
    const sender = String(rawSender).trim();

    if (!message) {
      return res.status(400).json({ error: 'Mensagem do SMS não informada.' });
    }

    console.log(`📩 [SMS RECEBIDO] De: ${sender || 'Desconhecido'} | Conteúdo: "${message}"`);

    // 🟢 REGEX FLEXÍVEL: Aceita tanto FCFA quanto XOF (ex: "1000.00 FCFA", "5000 XOF", "5000FCFA")
    const amountMatch = message.match(/(\d+(?:[\.,]\d+)?)\s*(?:FCFA|XOF)/i) || 
                        message.match(/(?:FCFA|XOF)\s*(\d+(?:[\.,]\d+)?)/i);

    const phoneMatch = message.match(/(?:de|para|from|to)\s+o?\s*(\d{7,12})/i);

    if (!amountMatch) {
      console.warn('⚠️ [SMS GATEWAY] Valor em FCFA/XOF não encontrado no texto do SMS.');
      return res.status(200).json({ status: 'ignored', reason: 'Valor FCFA/XOF não identificado' });
    }

    // Trata valores com decimais tipo "1000.00" removendo os centavos zerados antes de converter
    let amountStr = amountMatch[1];
    if (/[\.,]\d{2}$/.test(amountStr)) {
      amountStr = amountStr.slice(0, -3);
    }
    const amountXOF = Math.floor(Number(amountStr.replace(/\D/g, '')));

    let driverPhone = phoneMatch ? phoneMatch[1].replace(/\D/g, '') : '';

    // Se o número não veio no texto do SMS, pega do campo sender
    if (!driverPhone && sender) {
      driverPhone = sender.replace(/\D/g, '');
    }

    if (!driverPhone) {
      return res.status(400).json({ error: 'Não foi possível identificar o telefone do remetente.' });
    }

    // Pega os últimos 8 dígitos do telefone para buscar no banco
    const last8Digits = driverPhone.slice(-8);

    const driver = await prisma.driver.findFirst({
      where: {
        phone: { contains: last8Digits }
      }
    });

    if (!driver) {
      console.warn(`⚠️ [SMS GATEWAY] Nenhum motorista encontrado com o telefone contendo: ${last8Digits}`);
      return res.status(404).json({ error: 'Motorista não encontrado no sistema.' });
    }

    if (!Number.isFinite(amountXOF) || amountXOF < 100 || amountXOF > 500000) {
      console.warn(`⚠️ [SMS GATEWAY] Valor fora dos limites permitidos: ${amountXOF} XOF`);
      return res.status(400).json({ error: 'Valor de recarga fora dos limites permitidos (100 a 500.000 XOF).' });
    }

    // 🛡️ ANTI-REPLAY BANCÁRIO: Fingerprint determinístico impede crédito duplo em reenvios de SMS
    const normalizedSmsText = message.toLowerCase().replace(/\s+/g, ' ').trim();
    const smsFingerprint = crypto
      .createHash('sha256')
      .update(`${driver.id}|${last8Digits}|${amountXOF}|${normalizedSmsText}`)
      .digest('hex')
      .slice(0, 32);
    const smsEventId = `SMS-${smsFingerprint}`;

    // Executa a recarga transacional no banco com idempotência atômica
    const result = await prisma.$transaction(async (tx) => {
      try {
        await tx.webhookEvent.create({
          data: {
            eventId: smsEventId,
            provider: 'SMS_GATEWAY',
            payload: { sender, message, amountXOF, driverId: driver.id },
            isProcessed: true,
          },
        });
      } catch (err: any) {
        if (err?.code === 'P2002') {
          return { duplicated: true, driverId: driver.id, newBalance: Number(driver.walletBalance || 0), fullName: driver.fullName };
        }
        throw err;
      }

      const freshDriver = await tx.driver.findUnique({
        where: { id: driver.id },
        select: { id: true, fullName: true, walletBalance: true },
      });
      if (!freshDriver) throw new Error('DRIVER_NOT_FOUND');

      const currentBalance = Number(freshDriver.walletBalance || 0);
      const newBalance = currentBalance + amountXOF;

      await tx.driver.update({
        where: { id: freshDriver.id },
        data: { walletBalance: newBalance, version: { increment: 1 } }
      });

      await tx.companyWallet.upsert({
        where: { id: 'bai245-main-wallet' },
        update: {
          balance: { increment: amountXOF },
          totalCollected: { increment: amountXOF },
          version: { increment: 1 }
        },
        create: {
          id: 'bai245-main-wallet',
          balance: amountXOF,
          totalCollected: amountXOF,
          version: 1
        }
      });

      await tx.transaction.create({
        data: {
          driverId: freshDriver.id,
          type: 'MANUAL_RECHARGE',
          status: 'COMPLETED',
          amount: amountXOF,
          balanceBefore: currentBalance,
          balanceAfter: newBalance,
          paymentMethod: 'ORANGE_MONEY',
          reference: `SMS-AUTO-${smsFingerprint.slice(0, 16)}`,
          externalRef: smsEventId,
          idempotencyKey: smsEventId,
          description: `Recarga automática por SMS de ${amountXOF} XOF/FCFA`
        }
      });

      return { duplicated: false, driverId: freshDriver.id, newBalance, fullName: freshDriver.fullName };
    });

    if ((result as any).duplicated) {
      console.log(`♻️ [SMS GATEWAY] SMS duplicado ignorado com segurança (${smsEventId}).`);
      return res.status(200).json({
        success: true,
        duplicated: true,
        message: 'SMS já processado anteriormente.'
      });
    }

    console.log(`✅ [RECARGA SMS CONCLUÍDA] Motorista: ${result.fullName} | Saldo Creditado: ${amountXOF} FCFA | Novo Saldo: ${result.newBalance} FCFA`);

    // Notifica o app do motorista em tempo real via Socket
    const io = getIo();
    if (io) {
      io.to(driver.id)
        .to(`driver_${driver.id}`)
        .to(`driver:${driver.id}`)
        .emit('wallet:updated', {
          message: `Recarga de ${amountXOF} FCFA confirmada com sucesso!`,
          walletBalance: result.newBalance
        });
    }

    return res.status(200).json({
      success: true,
      message: 'Recarga processada com sucesso!',
      driverName: result.fullName,
      creditedAmount: amountXOF,
      newBalance: result.newBalance
    });

  } catch (error: any) {
    console.error('❌ [SMS GATEWAY ERR]:', error);
    return res.status(500).json({ error: 'Erro ao processar recarga.' });
  }
});

// -----------------------------------------------------------------------------
// WEBHOOK ORANGE MONEY (WebPay gw/v1/webpayment)
// -----------------------------------------------------------------------------
router.post(['/orange', '/orange/webhook'], async (req: Request, res: Response): Promise<any> => {
  try {
    const requestSecret = (req.query.secret || req.headers['x-webhook-secret']) as string;
    const hasValidSecret = Boolean(ORANGE_WEBHOOK_SECRET && requestSecret && secureCompare(requestSecret, ORANGE_WEBHOOK_SECRET));

    const body = req.body || {};
    const order_id = body.order_id || req.query.order_id;
    const notif_token = body.notif_token || req.query.notif_token;
    const txnid = body.txnid || body.transaction_id || req.query.txnid;
    const rawStatus = body.status || body.txstat || req.query.status || '';

    if (!order_id && !notif_token) {
      console.warn('⚠️ [WEBHOOK ORANGE] Payload sem order_id e sem notif_token:', JSON.stringify(body));
      return res.status(400).json({ error: 'Payload incompleto: order_id ou notif_token obrigatório.' });
    }

    // Localiza a intenção de pagamento pelo order_id ou pelo notif_token salvo na criação
    const matchedIntent = await prisma.paymentIntent.findFirst({
      where: order_id
        ? { reference: String(order_id) }
        : {
            provider: 'ORANGE_MONEY',
            rawResponse: {
              path: ['notif_token'],
              equals: String(notif_token),
            },
          },
      orderBy: { createdAt: 'desc' },
    });

    if (!matchedIntent) {
      console.warn(`🚨 [WEBHOOK ORANGE] Intenção não encontrada (order_id=${order_id}, notif_token=${notif_token}).`);
      return res.status(404).json({ error: 'Transação não encontrada.' });
    }

    // Autentica via secret interno OU via notif_token emitido pela própria Orange para esta transação
    const storedRaw = (matchedIntent.rawResponse && typeof matchedIntent.rawResponse === 'object')
      ? (matchedIntent.rawResponse as Record<string, any>)
      : {};
    const storedNotifToken = storedRaw.notif_token ? String(storedRaw.notif_token) : '';
    const hasValidNotifToken = Boolean(notif_token && storedNotifToken && secureCompare(String(notif_token), storedNotifToken));

    if (!hasValidSecret && !hasValidNotifToken) {
      console.warn('🚨 [WEBHOOK ORANGE] notif_token ou assinatura inválida.');
      return res.status(401).json({ error: 'Não autorizado. Token de notificação inválido.' });
    }

    const resolvedOrderId = matchedIntent.reference;
    const resolvedProviderRef = String(txnid || notif_token || `${resolvedOrderId}-${Date.now()}`);
    const normalizedStatus = String(rawStatus).toUpperCase();
    const isSuccess = ['SUCCESS', 'COMPLETED', 'SUCCESSFUL', 'SUCCESS_TRANSACTION', '200', '201'].includes(normalizedStatus);

    console.log(`📩 [WEBHOOK ORANGE] Confirmando order_id=${resolvedOrderId} | status=${normalizedStatus} | ref=${resolvedProviderRef}`);

    const result = await processWebhookConfirmation(
      resolvedOrderId, 
      isSuccess ? 'SUCCESS' : 'FAILED', 
      resolvedProviderRef, 
      body,
      'ORANGE_MONEY'
    );

    if (result.alreadyProcessed) {
      return res.status(200).send('OK - Evento duplicado ignorado de forma segura.');
    }

    const resAny = result as any;
    const io = getIo();

    if (resAny.status === 'REFUND_QUEUED_LATE_PAYMENT') {
      if (io && resAny.rideId) {
        io.to(resAny.rideId).emit('payment:late_refund', {
          rideId: resAny.rideId,
          message: 'Pagamento aprovado após expiração da corrida. Estorno automático iniciado.'
        });
      }
      if (io && resAny.passengerId) {
        io.to(resAny.passengerId).to(`passenger_${resAny.passengerId}`).emit('payment:late_refund', {
          rideId: resAny.rideId,
          message: 'Pagamento aprovado após expiração da corrida. Estorno automático iniciado.'
        });
      }
    } else if (resAny.isStoreOrder) {
      if (io) {
        io.emit('store:new_order', {
          orderId: resAny.storeOrderId,
          storeId: resAny.storeId,
          orderCode: resAny.orderCode,
        });
        io.emit('marketplace:order_updated', {
          orderId: resAny.storeOrderId,
          status: 'AWAITING_STORE',
          paymentStatus: 'PAID',
        });
      }
    } else if (resAny.isRentalRequest) {
      await notifyRentalPaymentOutcome(resAny).catch((e) => console.error('[WH_RNT_NOTIFY_ERR]', e));
    } else {
      if (io && resAny.rideId) io.to(resAny.rideId).emit('payment:failed', { message: 'Pagamento falhou ou foi cancelado.' });
      if (io && resAny.passengerId) io.to(resAny.passengerId).to(`passenger_${resAny.passengerId}`).emit('wallet:payment_failed', { message: 'Transação recusada pela Orange Money.' });
      if (io && resAny.driverId) io.to(resAny.driverId).to(`driver_${resAny.driverId}`).to(`driver:${resAny.driverId}`).emit('wallet:payment_failed', { message: 'Transação recusada pela Orange Money.' });
    }

    return res.status(200).send('OK');

  } catch (error: any) {
    console.error('❌ [WEBHOOK ORANGE] Erro interno:', error);
    return res.status(500).send('Erro interno do servidor');
  }
});

// -----------------------------------------------------------------------------
// WEBHOOK MTN MOMO
// -----------------------------------------------------------------------------
router.post('/mtn', ipWhitelistMiddleware, async (req: Request, res: Response): Promise<any> => {
  try {
    const requestSecret = (req.query.secret || req.headers['x-webhook-secret']) as string;

    if (!MTN_WEBHOOK_SECRET || !secureCompare(requestSecret, MTN_WEBHOOK_SECRET)) {
      console.warn('🚨 [WEBHOOK MTN] Tentativa de acesso com chave secreta inválida.');
      return res.status(401).json({ error: 'Não autorizado. Assinatura inválida.' });
    }

    const { financialTransactionId, externalId, status, amount } = req.body;
    const refId = externalId || (req.headers['x-reference-id'] as string);
    const eventId = financialTransactionId || refId;

    const parsedMtnAmount = Number(amount);
    if (!refId || !Number.isFinite(parsedMtnAmount) || parsedMtnAmount <= 0) {
      return res.status(400).json({ error: 'Payload incompleto ou valor inválido.' });
    }

    const normalizedStatus = String(status || '').toUpperCase();
    const isSuccess = normalizedStatus === 'SUCCESSFUL';

    const result = await processWebhookConfirmation(
      refId, 
      isSuccess ? 'SUCCESS' : 'FAILED', 
      String(eventId), 
      req.body,
      'MTN_MOMO'
    );

    if (result.alreadyProcessed) {
      return res.status(200).send('OK - Evento duplicado ignorado de forma segura.');
    }

    const resAny = result as any;
    const io = getIo();

    if (resAny.status === 'REFUND_QUEUED_LATE_PAYMENT') {
      if (io && resAny.rideId) {
        io.to(resAny.rideId).emit('payment:late_refund', {
          rideId: resAny.rideId,
          message: 'Pagamento aprovado após expiração da corrida. Estorno automático iniciado.'
        });
      }
      if (io && resAny.passengerId) {
        io.to(resAny.passengerId).to(`passenger_${resAny.passengerId}`).emit('payment:late_refund', {
          rideId: resAny.rideId,
          message: 'Pagamento aprovado após expiração da corrida. Estorno automático iniciado.'
        });
      }
    } else if (resAny.isRentalRequest) {
      await notifyRentalPaymentOutcome(resAny).catch((e) => console.error('[WH_MTN_RNT_NOTIFY_ERR]', e));
    } else if (resAny.success) {
      await emitSuccessSockets(resAny.rideId, resAny.passengerId, resAny.driverId, resAny.newBalance, resAny.amount);
    } else {
      if (io && resAny.rideId) io.to(resAny.rideId).emit('payment:failed', { message: 'Pagamento falhou ou foi cancelado.' });
      if (io && resAny.passengerId) io.to(resAny.passengerId).to(`passenger_${resAny.passengerId}`).emit('wallet:payment_failed', { message: 'Transação recusada pela Telecel / MTN MoMo.' });
      if (io && resAny.driverId) io.to(resAny.driverId).to(`driver_${resAny.driverId}`).to(`driver:${resAny.driverId}`).emit('wallet:payment_failed', { message: 'Transação recusada pela Telecel / MTN MoMo.' });
    }

    return res.status(200).send('OK');

  } catch (error: any) {
    console.error('❌ [WEBHOOK MTN] Erro interno:', error);
    return res.status(500).send('Erro interno do servidor');
  }
});

router.get('/orange/return', (_q, r) => r.status(200).send('<html><body style="font-family:sans-serif;text-align:center;padding:40px;background:#0f172a;color:#fff"><h2 style="color:#10b981">✅ Pagamento Processado!</h2><p>Volte ao aplicativo Nô Bai 245.</p></body></html>'));
router.get('/orange/cancel', (_q, r) => r.status(200).send('<html><body style="font-family:sans-serif;text-align:center;padding:40px;background:#0f172a;color:#fff"><h2 style="color:#ef4444">❌ Pagamento Cancelado</h2><p>Volte ao aplicativo Nô Bai 245.</p></body></html>'));
export { router as webhookRoutes };
export default router;