import { confirmRentalAfterDigitalPayment } from './rentalSettlementService';
import axios, { AxiosError } from 'axios';
import crypto from 'crypto';
import { 
  PaymentMethod, 
  MobileMoneyProvider, 
  PaymentIntentStatus, 
  TransactionType, 
  TransactionStatus,
  RideStatus,
  UserType
} from '@prisma/client';
import { prisma } from '../config/prisma';

// Configurações de ambiente TELECEL / MTN MoMo
const MTN_BASE_URL = process.env.MTN_MOMO_BASE_URL || 'https://sandbox.momodeveloper.mtn.com';
const MTN_SUBSCRIPTION_KEY = process.env.MTN_MOMO_SUBSCRIPTION_KEY || process.env.MTN_MOMO_PRIMARY_KEY || process.env.MTN_SUBSCRIPTION_KEY || '';
const MTN_TARGET_ENV = process.env.MTN_MOMO_TARGET_ENV || process.env.MTN_MOMO_ENVIRONMENT || 'sandbox';

// Configurações de ambiente ORANGE
const ORANGE_BASE_URL = process.env.ORANGE_MONEY_API_URL || process.env.ORANGE_BASE_URL || 'https://api.orange.com';
const ORANGE_CLIENT_ID = process.env.ORANGE_CLIENT_ID || process.env.ORANGE_MONEY_CLIENT_ID || '';
const ORANGE_CLIENT_SECRET = process.env.ORANGE_CLIENT_SECRET || process.env.ORANGE_MONEY_CLIENT_SECRET || '';
const ORANGE_MERCHANT_KEY = process.env.ORANGE_MERCHANT_KEY || process.env.ORANGE_MONEY_MERCHANT_KEY || '';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const IS_MOCK_MODE = !IS_PRODUCTION && (process.env.ENABLE_MOCK_PAYMENTS === 'true');

const apiClient = axios.create({ 
  timeout: 15000, 
  headers: { 'Accept': 'application/json' }
});

interface TokenCacheEntry {
  token: string;
  expiresAt: number;
}

const tokenCache: Record<'orange' | 'mtnCollection' | 'mtnDisbursement', TokenCacheEntry> = {
  orange: { token: '', expiresAt: 0 },
  mtnCollection: { token: '', expiresAt: 0 },
  mtnDisbursement: { token: '', expiresAt: 0 }
};

const tokenPromises: Record<string, Promise<string> | null> = {
  orange: null,
  mtnCollection: null,
  mtnDisbursement: null
};

export function formatPhoneNumber(phone: string): string {
  if (!phone) return '';
  let cleanPhone = phone.replace(/\D/g, '');
  if (!cleanPhone) return '';

  while (cleanPhone.startsWith('245245')) {
    cleanPhone = cleanPhone.substring(3);
  }

  if (cleanPhone.startsWith('245')) return `+${cleanPhone}`;
  return `+245${cleanPhone}`;
}

export function isValidBissauPhone(phone: string): boolean {
  const formatted = formatPhoneNumber(phone).replace(/^\+/, '');
  return /^245[5679]\d{6,8}$/.test(formatted);
}

function toDeterministicUuid(input: string): string {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (uuidRegex.test(input)) return input;

  const hash = crypto.createHash('sha256').update(input).digest('hex');
  return [
    hash.substring(0, 8),
    hash.substring(8, 12),
    '4' + hash.substring(13, 16),
    (parseInt(hash.substring(16, 17), 16) & 0x3 | 0x8).toString(16) + hash.substring(17, 20),
    hash.substring(20, 32)
  ].join('-');
}

function isUuid(str?: string): boolean {
  if (!str || typeof str !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
}

// -----------------------------------------------------------------------------
// 1. TOKENS OAUTH
// -----------------------------------------------------------------------------

export async function getOrangeAccessToken(): Promise<string> {
  const SAFETY_BUFFER_MS = 5 * 60 * 1000;
  if (tokenCache.orange.token && Date.now() < tokenCache.orange.expiresAt - SAFETY_BUFFER_MS) {
    return tokenCache.orange.token;
  }

  if (tokenPromises.orange) return tokenPromises.orange;

  tokenPromises.orange = (async () => {
    try {
      if (!ORANGE_CLIENT_ID || !ORANGE_CLIENT_SECRET) {
        throw new Error('MISSING_CONFIG: Credenciais Orange Money não configuradas.');
      }

      const authHeader = Buffer.from(`${ORANGE_CLIENT_ID}:${ORANGE_CLIENT_SECRET}`).toString('base64');
      const params = new URLSearchParams();
      params.append('grant_type', 'client_credentials');

      const response = await apiClient.post(`${ORANGE_BASE_URL}/oauth/v3/token`, params.toString(), {
        headers: { 
          Authorization: `Basic ${authHeader}`, 
          'Content-Type': 'application/x-www-form-urlencoded' 
        }
      });

      const token = response.data?.access_token;
      if (!token) throw new Error('INVALID_TOKEN_RESPONSE: Resposta sem access_token.');

      const expiresInSeconds = Number(response.data?.expires_in) || 3600;
      tokenCache.orange = { token, expiresAt: Date.now() + expiresInSeconds * 1000 };
      return tokenCache.orange.token;
    } catch (error: any) {
      console.error('[CRITICAL] Falha ao obter token da Orange Money:', error?.response?.data || error.message);
      throw new Error('PROVIDER_AUTH_FAILED');
    } finally {
      tokenPromises.orange = null;
    }
  })();

  return tokenPromises.orange;
}

export async function getMtnToken(type: 'COLLECTION' | 'DISBURSEMENT'): Promise<string> {
  const cacheKey = type === 'COLLECTION' ? 'mtnCollection' : 'mtnDisbursement';
  const SAFETY_BUFFER_MS = 5 * 60 * 1000;

  if (tokenCache[cacheKey].token && Date.now() < tokenCache[cacheKey].expiresAt - SAFETY_BUFFER_MS) {
    return tokenCache[cacheKey].token;
  }

  if (tokenPromises[cacheKey]) return tokenPromises[cacheKey]!;

  tokenPromises[cacheKey] = (async () => {
    try {
      const apiUser = type === 'COLLECTION'
        ? (process.env.MTN_API_USER || process.env.MTN_MOMO_USER_ID)
        : (process.env.MTN_DISB_API_USER || process.env.MTN_API_USER || process.env.MTN_MOMO_USER_ID);
      const apiKey = type === 'COLLECTION'
        ? (process.env.MTN_API_KEY || process.env.MTN_MOMO_API_SECRET)
        : (process.env.MTN_DISB_API_KEY || process.env.MTN_API_KEY || process.env.MTN_MOMO_API_SECRET);
      const subKey = type === 'COLLECTION' ? MTN_SUBSCRIPTION_KEY : (process.env.MTN_DISB_SUBSCRIPTION_KEY || MTN_SUBSCRIPTION_KEY);
      const urlPath = type === 'COLLECTION' ? 'collection' : 'disbursement';

      if (!apiUser || !apiKey || !subKey) {
        throw new Error(`MISSING_CONFIG: Credenciais MTN MoMo (${type}) incompletas.`);
      }

      const authHeader = Buffer.from(`${apiUser}:${apiKey}`).toString('base64');
      const response = await apiClient.post(`${MTN_BASE_URL}/${urlPath}/token/`, {}, {
        headers: { 
          Authorization: `Basic ${authHeader}`, 
          'Ocp-Apim-Subscription-Key': subKey 
        },
      });

      const token = response.data?.access_token;
      if (!token) throw new Error(`INVALID_TOKEN_RESPONSE: Resposta sem access_token.`);

      const expiresInSeconds = Number(response.data?.expires_in) || 3600;
      tokenCache[cacheKey] = { token, expiresAt: Date.now() + expiresInSeconds * 1000 };
      return tokenCache[cacheKey].token;
    } catch (error: any) {
      console.error(`[CRITICAL] Falha ao obter token MTN ${type}:`, error?.response?.data || error.message);
      throw new Error('PROVIDER_AUTH_FAILED');
    } finally {
      tokenPromises[cacheKey] = null;
    }
  })();

  return tokenPromises[cacheKey]!;
}

// -----------------------------------------------------------------------------
// 2. COBRANÇA
// -----------------------------------------------------------------------------

export interface ChargeParams {
  passengerId?: string;
  driverId?: string;
  userType?: 'PASSENGER' | 'DRIVER';
  phone: string;
  amount: number;
  provider: PaymentMethod | MobileMoneyProvider | string;
  rideId?: string;
  transactionId?: string;
  isWalletRecharge?: boolean;
}

export async function chargePassengerMobileMoney(
  phoneOrParams: string | ChargeParams,
  amount?: number,
  provider?: string
) {
  const params: ChargeParams = typeof phoneOrParams === 'object' ? phoneOrParams : {
    passengerId: '',
    phone: String(phoneOrParams || ''),
    amount: amount || 0,
    provider: provider || PaymentMethod.ORANGE_MONEY
  };

  const formattedPhone = formatPhoneNumber(params.phone);
  if (!isValidBissauPhone(formattedPhone)) {
    return { success: false, error: 'INVALID_PHONE', details: 'Número inválido para a Guiné-Bissau (+245).' };
  }

  let cleanMsisdn = formattedPhone.replace(/^\+/, '');
  while (cleanMsisdn.startsWith('245245')) cleanMsisdn = cleanMsisdn.substring(3);

  const cleanAmount = Math.round(Number(params.amount));
  if (isNaN(cleanAmount) || cleanAmount <= 0) {
    return { success: false, error: 'INVALID_AMOUNT', details: 'O valor da cobrança deve ser superior a zero.' };
  }

  const targetProviderStr = (params.provider || PaymentMethod.ORANGE_MONEY).toString().toUpperCase();
  const rawTransactionId = params.transactionId || `TX-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const mtnReferenceId = toDeterministicUuid(rawTransactionId);

  const enumProvider = (targetProviderStr.includes('MTN') || targetProviderStr.includes('TELECEL') || targetProviderStr.includes('MOMO'))
    ? MobileMoneyProvider.MTN_MOMO 
    : MobileMoneyProvider.ORANGE_MONEY;

  const paymentMethodEnum = enumProvider === MobileMoneyProvider.MTN_MOMO
    ? PaymentMethod.MTN_MOMO
    : PaymentMethod.ORANGE_MONEY;

  let passengerId = params.passengerId || undefined;
  const driverId = params.driverId || undefined;
  const resolvedUserType: UserType = driverId ? UserType.DRIVER : UserType.PASSENGER;

  if (!passengerId && !driverId && params.rideId) {
    const ride = await prisma.ride.findUnique({
      where: { id: params.rideId },
      select: { passengerId: true }
    });
    if (ride) passengerId = ride.passengerId;
  }

  const isRecharge = Boolean(params.isWalletRecharge || (!params.rideId && (passengerId || driverId)));

  let createdIntentId: string | null = null;
  let createdTxId: string | null = isUuid(params.transactionId) ? params.transactionId! : null;

  if (passengerId || driverId) {
    if (isRecharge && !createdTxId) {
      const operatorLabel = enumProvider === MobileMoneyProvider.ORANGE_MONEY ? 'Orange Money' : 'Telecel / MTN MoMo';
      const pendingTx = await prisma.transaction.create({
        data: {
          passengerId: passengerId || null,
          driverId: driverId || null,
          type: TransactionType.DEPOSIT,
          status: TransactionStatus.PENDING,
          paymentMethod: paymentMethodEnum,
          amount: cleanAmount,
          reference: rawTransactionId,
          description: `Recarga de Carteira via ${operatorLabel}`
        }
      });
      createdTxId = pendingTx.id;
    }

    const createdIntent = await prisma.paymentIntent.create({
      data: {
        passengerId: passengerId || null,
        driverId: driverId || null,
        userType: resolvedUserType,
        rideId: params.rideId || null,
        transactionId: createdTxId,
        provider: enumProvider,
        phone: formattedPhone,
        amount: cleanAmount,
        reference: rawTransactionId,
        status: PaymentIntentStatus.PENDING
      }
    });
    createdIntentId = createdIntent.id;
  }

  try {
    if (enumProvider === MobileMoneyProvider.ORANGE_MONEY) {
      const accessToken = await getOrangeAccessToken();
      const baseDomain = process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com';
      const webhookUrl = process.env.ORANGE_WEBHOOK_URL || `${baseDomain}/api/payments/orange/webhook`;

      const payload = {
        merchant_key: ORANGE_MERCHANT_KEY,
        currency: 'XOF',
        order_id: rawTransactionId,
        amount: cleanAmount,
        return_url: `${baseDomain}/api/payments/orange/return`,
        cancel_url: `${baseDomain}/api/payments/orange/cancel`,
        notif_url: webhookUrl,
        lang: 'pt',
        reference: params.rideId
          ? `RIDE-${params.rideId.substring(0, 8)}`
          : `REC-${rawTransactionId.substring(0, 12)}`
      };

      const response = await apiClient.post(`${ORANGE_BASE_URL}/orange-money-webpay/gw/v1/webpayment`, payload, {
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
      });

      const notifToken = response.data?.notif_token ? String(response.data.notif_token) : null;
      const payToken = response.data?.pay_token ? String(response.data.pay_token) : null;
      const paymentUrl = response.data?.payment_url ? String(response.data.payment_url) : undefined;

      if (createdIntentId) {
        await prisma.paymentIntent.update({
          where: { id: createdIntentId },
          data: {
            rawResponse: {
              notif_token: notifToken,
              pay_token: payToken,
              payment_url: paymentUrl || null,
              order_id: rawTransactionId
            }
          }
        }).catch(() => null);
      }

      return {
        success: true,
        providerRef: notifToken || rawTransactionId,
        reference: rawTransactionId,
        paymentUrl,
        status: 'PENDING_WEBHOOK'
      };
    }

    if (enumProvider === MobileMoneyProvider.MTN_MOMO) {
      const token = await getMtnToken('COLLECTION');

      const payload = {
        amount: cleanAmount.toString(),
        currency: 'XOF',
        externalId: rawTransactionId,
        payer: { partyIdType: 'MSISDN', partyId: cleanMsisdn },
        payerMessage: params.rideId ? 'Pagamento Corrida Nô Bai 245' : 'Recarga Carteira Nô Bai 245',
        payeeNote: params.rideId ? `Corrida Nô Bai: ${params.rideId}` : `Recarga Carteira (${resolvedUserType})`,
      };

      await apiClient.post(`${MTN_BASE_URL}/collection/v1_0/requesttopay`, payload, { 
        headers: { 
          Authorization: `Bearer ${token}`, 
          'X-Reference-Id': mtnReferenceId, 
          'X-Target-Environment': MTN_TARGET_ENV, 
          'Ocp-Apim-Subscription-Key': MTN_SUBSCRIPTION_KEY 
        } 
      });

      return { success: true, providerRef: mtnReferenceId, reference: rawTransactionId, status: 'PENDING_WEBHOOK' };
    }
  } catch (error: any) {
    const isAxios = axios.isAxiosError(error);
    const errObj = error as AxiosError;
    const errDetails = isAxios ? JSON.stringify(errObj.response?.data || errObj.message) : error.message;

    if (createdIntentId) {
      await prisma.paymentIntent.update({
        where: { id: createdIntentId },
        data: { 
          status: PaymentIntentStatus.FAILED, 
          failureReason: errDetails
        }
      }).catch(() => null);
    }

    if (createdTxId && isRecharge) {
      await prisma.transaction.update({
        where: { id: createdTxId },
        data: {
          status: TransactionStatus.FAILED,
          failureReason: errDetails
        }
      }).catch(() => null);
    }

    return { 
      success: false, 
      error: 'PROVIDER_REJECTED', 
      details: isAxios ? (errObj.response?.data as any)?.message || errObj.message : error.message
    };
  }

  return { success: false, error: 'UNKNOWN_PROVIDER', details: 'Provedor de pagamento desconhecido.' };
}

export const chargeMobileMoney = chargePassengerMobileMoney;

// -----------------------------------------------------------------------------
// 3. RECONCILIAÇÃO E VERIFICAÇÃO DE TRANSAÇÃO (REQUERIDA PELO PAYOUT QUEUE / RECONCILIATION)
// -----------------------------------------------------------------------------

export async function verifyTransactionStatus(transactionId: string): Promise<{ 
  status: 'SUCCESS' | 'FAILED' | 'PENDING'; 
  ref?: string; 
}> {
  if (IS_MOCK_MODE || transactionId.startsWith('MOCK-')) {
    return { status: 'SUCCESS', ref: `MOCK-CONFIRMED-${transactionId}` };
  }

  const transaction = await prisma.transaction.findFirst({
    where: {
      OR: [
        { id: isUuid(transactionId) ? transactionId : undefined },
        { reference: transactionId },
        { externalRef: transactionId }
      ]
    }
  });

  const intent = await prisma.paymentIntent.findFirst({
    where: {
      OR: [
        { id: isUuid(transactionId) ? transactionId : undefined },
        { reference: transactionId },
        { transactionId: isUuid(transactionId) ? transactionId : undefined },
        { rideId: isUuid(transactionId) ? transactionId : undefined },
        ...(transaction ? [{ reference: transaction.reference }, { transactionId: transaction.id }] : [])
      ]
    },
    orderBy: { createdAt: 'desc' }
  });

  if (!transaction && !intent) {
    throw new Error('NOT_FOUND: Transação ou intenção não localizada no banco de dados.');
  }

  if (intent?.status === PaymentIntentStatus.SUCCESS || transaction?.status === TransactionStatus.COMPLETED) {
    const rawOk = (intent?.rawResponse && typeof intent.rawResponse === 'object') ? (intent.rawResponse as any) : {};
    return { status: 'SUCCESS', ref: transaction?.externalRef || rawOk.txnid || intent?.reference || transactionId };
  }

  const provider = (transaction?.paymentMethod || intent?.provider || 'ORANGE_MONEY').toString().toUpperCase();
  const lookupOrderId = intent?.reference || transaction?.reference || transactionId;
  const lookupAmount = Math.round(Number(intent?.amount || transaction?.amount || 0));
  const rawMeta = (intent?.rawResponse && typeof intent.rawResponse === 'object') ? (intent.rawResponse as Record<string, any>) : {};
  const payToken = rawMeta.pay_token ? String(rawMeta.pay_token) : undefined;

  try {
    if (provider.includes('ORANGE')) {
      const accessToken = await getOrangeAccessToken();
      const statusBody: Record<string, any> = {
        order_id: lookupOrderId,
        amount: lookupAmount,
        merchant_key: ORANGE_MERCHANT_KEY,
      };
      if (payToken) {
        statusBody.pay_token = payToken;
      }

      const response = await apiClient.post(
        `${ORANGE_BASE_URL}/orange-money-webpay/gw/v1/transactionstatus`,
        statusBody,
        { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } }
      );
      
      const status = (response.data?.status || response.data?.txstat || '').toString().toUpperCase();
      if (['SUCCESS', 'COMPLETED', 'SUCCESSFUL'].includes(status)) {
        return { status: 'SUCCESS', ref: response.data?.txnid || transactionId };
      }
      if (['FAILED', 'CANCELLED', 'EXPIRED', 'REFUSED'].includes(status)) {
        return { status: 'FAILED' };
      }
      return { status: 'PENDING' };
    }

    if (provider.includes('MTN') || provider.includes('TELECEL') || provider.includes('MOMO')) {
      const token = await getMtnToken('COLLECTION');
      const mtnLookupId = toDeterministicUuid(transaction?.reference || transactionId);

      const response = await apiClient.get(`${MTN_BASE_URL}/collection/v1_0/requesttopay/${mtnLookupId}`, 
        { 
          headers: { 
            Authorization: `Bearer ${token}`, 
            'X-Target-Environment': MTN_TARGET_ENV, 
            'Ocp-Apim-Subscription-Key': MTN_SUBSCRIPTION_KEY 
          } 
        }
      );

      const status = (response.data?.status || '').toString().toUpperCase();
      if (status === 'SUCCESSFUL') return { status: 'SUCCESS', ref: response.data?.financialTransactionId };
      if (['FAILED', 'REJECTED', 'EXPIRED'].includes(status)) return { status: 'FAILED' };
      return { status: 'PENDING' };
    }

    throw new Error(`UNSUPPORTED_PROVIDER: Provedor ${provider} não reconhecido.`);
  } catch (error: any) {
    return { status: 'PENDING' };
  }
}

// -----------------------------------------------------------------------------
// 4. DESEMBOLSO / TRANSFERÊNCIA B2C
// -----------------------------------------------------------------------------

export interface DisbursementParams {
  rideId?: string;
  driverId?: string;
  passengerId?: string;
  payoutId?: string;
  refundId?: string;
  amount: number;
  phone: string;
  provider: PaymentMethod | MobileMoneyProvider | string;
  transactionId?: string;
}

export async function executeRideDisbursement(params: DisbursementParams): Promise<{
  success: boolean;
  providerRef?: string;
  error?: string;
  details?: string;
}> {
  const { amount, phone, provider, rideId } = params;
  const transactionId = params.transactionId || params.payoutId || params.refundId;
  const cleanPhone = formatPhoneNumber(phone).replace(/^\+/, '');
  const cleanAmount = Math.round(Number(amount));

  if (!isValidBissauPhone(phone)) {
    return { success: false, error: 'INVALID_PHONE', details: 'Número de telefone Bissau inválido (+245).' };
  }

  if (IS_MOCK_MODE) {
    return { success: true, providerRef: `MOCK-DISB-${Date.now()}`, details: 'Transferência Mock concluída.' };
  }

  const providerStr = (provider || '').toString().toUpperCase();
  const ref = transactionId || `DISB-${rideId ? rideId.slice(0, 8) : Date.now()}`;

  try {
    if (providerStr.includes('ORANGE')) {
      const token = await getOrangeAccessToken();
      const response = await apiClient.post(`${ORANGE_BASE_URL}/orange-money-webpay/gw/v1/transfer`, {
        recipient_msisdn: cleanPhone,
        amount: cleanAmount,
        reference: ref,
        merchant_key: ORANGE_MERCHANT_KEY,
      }, { 
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } 
      });

      const isSuccess = response.data?.status === 'SUCCESS' || !!response.data?.txnid;
      if (!isSuccess) {
        return { success: false, error: 'PROVIDER_REJECTED', details: response.data?.message || 'Transferência recusada pela Orange.' };
      }

      return { success: true, providerRef: response.data?.txnid || ref };
    }

    if (providerStr.includes('MTN') || providerStr.includes('TELECEL') || providerStr.includes('MOMO')) {
      const token = await getMtnToken('DISBURSEMENT');
      const mtnRefUuid = toDeterministicUuid(ref);

      await apiClient.post(`${MTN_BASE_URL}/disbursement/v1_0/deposit`, {
        amount: cleanAmount.toString(),
        currency: 'XOF',
        externalId: ref,
        payee: { partyIdType: 'MSISDN', partyId: cleanPhone },
        payerMessage: 'Pagamento Nô Bai 245',
        payeeNote: `Repasse Nô Bai 245 (${rideId || 'Geral'})`
      }, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Reference-Id': mtnRefUuid,
          'X-Target-Environment': MTN_TARGET_ENV,
          'Ocp-Apim-Subscription-Key': process.env.MTN_DISB_SUBSCRIPTION_KEY || MTN_SUBSCRIPTION_KEY
        }
      });

      return { success: true, providerRef: mtnRefUuid };
    }

    throw new Error(`UNSUPPORTED_PROVIDER: Provedor ${provider} não suportado para repasses.`);
  } catch (error: any) {
    const isAxios = axios.isAxiosError(error);
    const details = isAxios ? JSON.stringify(error.response?.data || error.message) : error.message;
    return { success: false, error: 'DISBURSEMENT_FAILED', details };
  }
}

export async function payoutToDriverMobileMoney(params: DisbursementParams) {
  return await executeRideDisbursement(params);
}

export async function refundPassengerMobileMoney(params: DisbursementParams) {
  return await executeRideDisbursement(params);
}
export async function refundPassengerOnCancellation(
  rideIdOrParams: string | DisbursementParams,
  reason?: string
): Promise<{ success: boolean; providerRef?: string; error?: string; details?: string }> {
  if (typeof rideIdOrParams === 'string') {
    const ride = await prisma.ride.findUnique({
      where: { id: rideIdOrParams },
      include: { passenger: true }
    });
    
    if (!ride || !ride.passenger) {
      return { success: false, error: 'RIDE_NOT_FOUND', details: 'Corrida ou passageiro não localizado.' };
    }

    return await executeRideDisbursement({
      rideId: ride.id,
      passengerId: ride.passengerId,
      amount: Number(ride.priceXof || 0),
      phone: ride.passenger.phone,
      provider: ride.paymentMethod || 'ORANGE_MONEY'
    });
  }
  return await executeRideDisbursement(rideIdOrParams);
}
// -----------------------------------------------------------------------------
// 5. PROCESSAMENTO DE WEBHOOK
// -----------------------------------------------------------------------------

export async function processWebhookConfirmation(
  transactionId: string, 
  status: 'SUCCESS' | 'FAILED', 
  providerRef: string, 
  rawPayload: any, 
  providerName: string = 'ORANGE_MONEY'
) {
  return await prisma.$transaction(async (tx) => {
    const existingWebhook = await tx.webhookEvent.findUnique({
      where: { eventId: providerRef }
    });

    if (existingWebhook) {
      return { alreadyProcessed: true, duplicated: true };
    }

    try {
      await tx.webhookEvent.create({
        data: {
          eventId: providerRef,
          provider: providerName,
          payload: rawPayload,
          isProcessed: true
        }
      });
    } catch (err: any) {
      if (err.code === 'P2002') return { alreadyProcessed: true, duplicated: true };
      throw err;
    }

    const intent = await tx.paymentIntent.findFirst({
      where: {
        OR: [
          { reference: transactionId },
          { id: isUuid(transactionId) ? transactionId : undefined }
        ]
      },
    });

    if (!intent) {
      throw new Error(`INTENT_NOT_FOUND: Intenção ${transactionId} não encontrada.`);
    }

    if (intent.status === PaymentIntentStatus.SUCCESS) {
      return {
        alreadyProcessed: true,
        rideId: intent.rideId,
        passengerId: intent.passengerId,
        driverId: intent.driverId,
        userType: intent.userType
      };
    }

    if (status === 'FAILED') {
      const failClaim = await tx.paymentIntent.updateMany({
        where: {
          id: intent.id,
          status: { notIn: [PaymentIntentStatus.SUCCESS, PaymentIntentStatus.FAILED] }
        },
        data: { status: PaymentIntentStatus.FAILED, failureReason: 'Recusado pelo cliente', rawResponse: rawPayload }
      });

      if (failClaim.count === 0) {
        return {
          alreadyProcessed: true,
          duplicated: true,
          rideId: intent.rideId,
          passengerId: intent.passengerId,
          driverId: intent.driverId,
          userType: intent.userType
        };
      }

      if (intent.transactionId) {
        await tx.transaction.updateMany({
          where: { id: intent.transactionId, status: { not: TransactionStatus.COMPLETED } },
          data: { status: TransactionStatus.FAILED, failureReason: 'Pagamento recusado ou expirado na operadora' }
        }).catch(() => null);
      }

      if (intent.rideId) {
        const failedStoreOrder = await tx.storeOrder.findUnique({
          where: { id: intent.rideId },
          include: { items: true },
        }).catch(() => null);

        if (failedStoreOrder && failedStoreOrder.status === 'PENDING_PAYMENT') {
          for (const it of failedStoreOrder.items) {
            if (it.productId) {
              await tx.storeProduct.updateMany({
                where: { id: it.productId, stockQuantity: { not: null } },
                data: { stockQuantity: { increment: it.quantity }, isAvailable: true },
              }).catch(() => null);
            }
          }
          await tx.storeOrder.update({
            where: { id: failedStoreOrder.id },
            data: {
              status: 'CANCELLED_BY_CUSTOMER',
              paymentStatus: 'FAILED',
              cancelledBy: 'CUSTOMER',
              cancelReason: 'Pagamento Orange Money cancelado ou expirado',
              cancelledAt: new Date(),
            },
          }).catch(() => null);
        }

        await tx.ride.updateMany({
          where: { id: intent.rideId, status: RideStatus.AWAITING_PAYMENT },
          data: { status: RideStatus.CANCELLED, cancellationReason: 'Pagamento recusado no Mobile Money', version: { increment: 1 } }
        }).catch(() => null);

        if (intent.passengerId) {
          await tx.passenger.updateMany({
            where: { id: intent.passengerId, currentRideId: intent.rideId },
            data: { currentRideId: null }
          }).catch(() => null);
        }
      }

      return {
        success: false,
        status: 'FAILED',
        rideId: intent.rideId,
        passengerId: intent.passengerId,
        driverId: intent.driverId,
        userType: intent.userType
      };
    }

    // 🛡️ COMPARE-AND-SWAP ATÔMICO: Garante execução única mesmo com retries concorrentes
    const successClaim = await tx.paymentIntent.updateMany({
      where: {
        id: intent.id,
        status: { notIn: [PaymentIntentStatus.SUCCESS, PaymentIntentStatus.FAILED] }
      },
      data: { status: PaymentIntentStatus.SUCCESS, rawResponse: rawPayload }
    });

    if (successClaim.count === 0) {
      return {
        alreadyProcessed: true,
        duplicated: true,
        rideId: intent.rideId,
        passengerId: intent.passengerId,
        driverId: intent.driverId,
        userType: intent.userType
      };
    }

    const amountNum = Number(intent.amount || 0);
    const paymentMethodEnum = intent.provider === MobileMoneyProvider.MTN_MOMO
      ? PaymentMethod.MTN_MOMO
      : PaymentMethod.ORANGE_MONEY;

    // -------------------------------------------------------------------------
    // CASO A: PAGAMENTO DE PEDIDO DE LOJA (MARKETPLACE) OU CORRIDA (ESCROW)
    // -------------------------------------------------------------------------
    if (intent.rideId) {
      const linkedStoreOrder = await tx.storeOrder.findUnique({
        where: { id: intent.rideId }
      });

      if (linkedStoreOrder) {
        if (linkedStoreOrder.paymentStatus !== 'PAID') {
          await tx.storeOrder.update({
            where: { id: linkedStoreOrder.id },
            data: {
              paymentStatus: 'PAID',
              status: linkedStoreOrder.status === 'PENDING_PAYMENT' ? 'AWAITING_STORE' : linkedStoreOrder.status,
              externalPaymentRef: providerRef,
              whatsappNotifiedAt: new Date(),
            }
          });

          await tx.companyWallet.upsert({
            where: { id: 'bai245-main-wallet' },
            update: {
              balance: { increment: amountNum },
              totalCollected: { increment: amountNum },
              version: { increment: 1 }
            },
            create: {
              id: 'bai245-main-wallet',
              balance: amountNum,
              totalCollected: amountNum,
              version: 1
            }
          });
        }

        return {
          success: true,
          status: 'STORE_ORDER_PAID',
          isStoreOrder: true,
          storeOrderId: linkedStoreOrder.id,
          storeId: linkedStoreOrder.storeId,
          orderCode: linkedStoreOrder.orderCode,
          passengerId: linkedStoreOrder.passengerId,
          amount: amountNum,
        };
      }

      const linkedRental = await tx.rentalRequest.findUnique({
        where: { id: intent.rideId }
      });

      if (linkedRental) {
        return confirmRentalAfterDigitalPayment(tx, {
          rentalId: linkedRental.id,
          paidAmountXof: amountNum,
          paymentMethod: paymentMethodEnum,
          paymentRef: intent.reference || transactionId,
          providerRef,
          uniqueKey: intent.id,
        });
      }

      const rideActivation = await tx.ride.updateMany({
        where: { id: intent.rideId, status: RideStatus.AWAITING_PAYMENT },
        data: { status: RideStatus.SEARCHING, version: { increment: 1 } }
      });

      const isLatePayment = rideActivation.count === 0;

      const transaction = await tx.transaction.create({
        data: {
          rideId: intent.rideId,
          passengerId: intent.passengerId,
          type: TransactionType.RIDE_PAYMENT,
          status: isLatePayment ? TransactionStatus.REVERSED : TransactionStatus.HELD_IN_ESCROW,
          amount: intent.amount,
          reference: transactionId,
          externalRef: providerRef,
          idempotencyKey: `ride-pay-${intent.id}`,
          paymentMethod: paymentMethodEnum,
          description: isLatePayment
            ? 'Pagamento confirmado após cancelamento da corrida (estorno automático)'
            : 'Pagamento de corrida retido em escrow'
        }
      });

      if (isLatePayment) {
        const refundTx = await tx.transaction.create({
          data: {
            rideId: intent.rideId,
            passengerId: intent.passengerId,
            type: TransactionType.REFUND,
            status: TransactionStatus.PENDING,
            amount: intent.amount,
            paymentMethod: paymentMethodEnum,
            reference: `REFUND-LATE-${intent.rideId.slice(0, 8)}-${Date.now()}`,
            idempotencyKey: `refund-late-${intent.id}`,
            description: 'Estorno automático: pagamento aprovado após expiração da corrida'
          }
        });

        await tx.outboxEvent.create({
          data: {
            eventType: 'PROCESS_REFUND',
            payload: {
              transactionId: refundTx.id,
              rideId: intent.rideId,
              passengerId: intent.passengerId,
              phone: intent.phone,
              amountXOF: amountNum,
              provider: paymentMethodEnum,
              originalRef: providerRef
            }
          }
        });

        return {
          success: true,
          status: 'REFUND_QUEUED_LATE_PAYMENT',
          passengerId: intent.passengerId,
          rideId: intent.rideId,
          transactionId: transaction.id,
          refundTransactionId: refundTx.id
        };
      }

      return { 
        success: true, 
        status: 'HELD', 
        passengerId: intent.passengerId, 
        rideId: intent.rideId,
        transactionId: transaction.id
      };
    }

    // -------------------------------------------------------------------------
    // CASO B: RECARGA DE CARTEIRA DIGITAL (PASSAGEIRO OU MOTORISTA -> CONTA ADMIN)
    // -------------------------------------------------------------------------
    const operatorLabel = paymentMethodEnum === PaymentMethod.ORANGE_MONEY ? 'Orange Money' : 'Telecel / MTN MoMo';
    let balanceBefore = 0;
    let newBalance = amountNum;

    if (intent.driverId) {
      const driver = await tx.driver.findUnique({
        where: { id: intent.driverId },
        select: { id: true, walletBalance: true }
      });
      if (!driver) throw new Error(`DRIVER_NOT_FOUND: Motorista ${intent.driverId} não encontrado.`);

      balanceBefore = Number(driver.walletBalance || 0);
      newBalance = balanceBefore + amountNum;

      await tx.driver.update({
        where: { id: driver.id },
        data: {
          walletBalance: newBalance,
          version: { increment: 1 }
        }
      });
    } else if (intent.passengerId) {
      const passenger = await tx.passenger.findUnique({
        where: { id: intent.passengerId },
        select: { id: true, walletBalance: true }
      });
      if (!passenger) throw new Error(`PASSENGER_NOT_FOUND: Passageiro ${intent.passengerId} não encontrado.`);

      balanceBefore = Number(passenger.walletBalance || 0);
      newBalance = balanceBefore + amountNum;

      await tx.passenger.update({
        where: { id: passenger.id },
        data: {
          walletBalance: newBalance,
          version: { increment: 1 }
        }
      });
    }

    // Credita a Conta Administrativa Central (CompanyWallet)
    await tx.companyWallet.upsert({
      where: { id: 'bai245-main-wallet' },
      update: {
        balance: { increment: amountNum },
        totalCollected: { increment: amountNum },
        version: { increment: 1 }
      },
      create: {
        id: 'bai245-main-wallet',
        balance: amountNum,
        totalCollected: amountNum,
        version: 1
      }
    });

    let finalTx;
    if (intent.transactionId) {
      finalTx = await tx.transaction.update({
        where: { id: intent.transactionId },
        data: {
          status: TransactionStatus.COMPLETED,
          balanceBefore,
          balanceAfter: newBalance,
          externalRef: providerRef,
          description: `Recarga automática via ${operatorLabel}`
        }
      });
    } else {
      finalTx = await tx.transaction.create({
        data: {
          passengerId: intent.passengerId,
          driverId: intent.driverId,
          type: TransactionType.DEPOSIT,
          status: TransactionStatus.COMPLETED,
          paymentMethod: paymentMethodEnum,
          amount: intent.amount,
          balanceBefore,
          balanceAfter: newBalance,
          reference: transactionId,
          externalRef: providerRef,
          description: `Recarga automática via ${operatorLabel}`
        }
      });
    }

    return {
      success: true,
      status: 'COMPLETED',
      isWalletRecharge: true,
      userType: intent.driverId ? 'DRIVER' : 'PASSENGER',
      passengerId: intent.passengerId,
      driverId: intent.driverId,
      amount: amountNum,
      newBalance,
      transactionId: finalTx.id
    };
  });
}


// -----------------------------------------------------------------------------
// 6. RECONCILIAÇÃO ATIVA (POLLING / ADMIN CHECK -> LIQUIDAÇÃO AUTOMÁTICA)
// -----------------------------------------------------------------------------
export async function verifyAndSettlePaymentIntent(referenceOrId: string) {
  const intent = await prisma.paymentIntent.findFirst({
    where: {
      OR: [
        { reference: referenceOrId },
        { id: isUuid(referenceOrId) ? referenceOrId : undefined },
        { transactionId: isUuid(referenceOrId) ? referenceOrId : undefined },
        { rideId: isUuid(referenceOrId) ? referenceOrId : undefined },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!intent) {
    const txOnly = await prisma.transaction.findFirst({
      where: {
        OR: [
          { id: isUuid(referenceOrId) ? referenceOrId : undefined },
          { reference: referenceOrId },
        ],
      },
    });
    if (!txOnly) {
      return { status: 'NOT_FOUND', settled: false };
    }
    const checkTx = await verifyTransactionStatus(txOnly.reference || txOnly.id);
    return { status: checkTx.status, settled: checkTx.status === 'SUCCESS', reference: txOnly.reference };
  }

  if (intent.status === PaymentIntentStatus.SUCCESS) {
    let settledRental: any = null;
    if (intent.rideId) {
      await prisma.storeOrder.updateMany({
        where: { id: intent.rideId, paymentStatus: { not: 'PAID' } },
        data: { paymentStatus: 'PAID', status: 'AWAITING_STORE', whatsappNotifiedAt: new Date() },
      }).catch(() => null);

      const maybeRental = await prisma.rentalRequest.findUnique({ where: { id: intent.rideId } });
      if (maybeRental && maybeRental.status === 'AWAITING_PAYMENT') {
        settledRental = await prisma.$transaction((tx) =>
          confirmRentalAfterDigitalPayment(tx, {
            rentalId: maybeRental.id,
            paidAmountXof: Number(intent.amount || 0),
            paymentMethod:
              intent.provider === MobileMoneyProvider.MTN_MOMO ? PaymentMethod.MTN_MOMO : PaymentMethod.ORANGE_MONEY,
            paymentRef: intent.reference,
            uniqueKey: intent.id,
          })
        ).catch(() => null);
      }
    }
    return {
      ...(settledRental ? { settlement: settledRental } : {}),
      status: 'SUCCESS',
      settled: true,
      reference: intent.reference,
      rideId: intent.rideId,
      passengerId: intent.passengerId,
      driverId: intent.driverId,
    };
  }

  const check = await verifyTransactionStatus(intent.reference);
  if (check.status === 'SUCCESS') {
    const settlement = await processWebhookConfirmation(
      intent.reference,
      'SUCCESS',
      check.ref || `POLL-${intent.reference}-${Date.now()}`,
      { source: 'ACTIVE_STATUS_POLL', reference: intent.reference, txnid: check.ref },
      intent.provider
    );
    return {
      status: 'SUCCESS',
      settled: true,
      reference: intent.reference,
      settlement,
    };
  }

  if (check.status === 'FAILED') {
    await processWebhookConfirmation(
      intent.reference,
      'FAILED',
      `POLL-FAIL-${intent.reference}-${Date.now()}`,
      { source: 'ACTIVE_STATUS_POLL', reference: intent.reference },
      intent.provider
    ).catch(() => null);
    return { status: 'FAILED', settled: false, reference: intent.reference };
  }

  return { status: 'PENDING', settled: false, reference: intent.reference };
}
