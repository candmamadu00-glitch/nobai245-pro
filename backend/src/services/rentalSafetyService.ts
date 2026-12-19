import crypto from 'crypto';

export type RentalPaymentMode = 'FULL_ESCROW' | 'DEPOSIT_ESCROW' | 'CASH_HOLD';

export interface RentalPaymentPlan {
  mode: RentalPaymentMode;
  finalPriceXof: number;
  commissionPercent: number;
  commissionAmountXof: number;
  driverNetAmountXof: number;
  effectiveDepositPercent: number;
  amountDueNowXof: number;
  remainingOnPickupXof: number;
  commissionHoldRequiredXof: number;
  payoutOnCompletionXof: number;
}

export interface ContactSanitizeResult {
  sanitized: string;
  wasSanitized: boolean;
  flaggedBypass: boolean;
  bypassReason: string | null;
}

const CURRENCY_SUFFIX_RE = /^\s*(xof|fcfa|cfa|fr\b|francos?|dias?|horas?|km\b|pessoas?|lugares?)/i;

const DIGIT_WORD_RE = /\b(zero|um|uma|dois|duas|tres|três|quatro|cinco|seis|sete|oito|nove|meia|novi|dosi|tresi|kuatro|sinku|sese|seti|oitu)\b/gi;

const URL_OR_WHATSAPP_RE =
  /(https?:\/\/\S+|www\.\S+|\b(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|instagram\.com|facebook\.com|fb\.com)\S*|\b[a-z0-9-]+\.(?:com|net|org|gw|pt|br|io|me|info)\/\S*)/gi;

const EMAIL_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;

const PHONE_CANDIDATE_RE = /(?:\+|00)?(?:\d[\s.\-_/()]*){7,15}\d/g;

const HANDLE_RE = /(^|\s)@[a-z0-9._]{3,30}\b/gi;

function roundUp500(value: number): number {
  return Math.max(0, Math.ceil(value / 500) * 500);
}

export function isRentalUnlocked(row: {
  status?: string | null;
  confirmedAt?: Date | string | null;
  paymentMode?: string | null;
}): boolean {
  if (!row) return false;
  if (row.confirmedAt) return true;
  const status = String(row.status || '').toUpperCase();
  if (status === 'CONFIRMED' || status === 'IN_PROGRESS' || status === 'COMPLETED') {
    return true;
  }
  // Retrocompatibilidade apenas para pedidos antigos criados antes do fluxo de pagamento.
  if (status === 'ACCEPTED' && !row.paymentMode) {
    return true;
  }
  return false;
}

export function computeRentalPaymentPlan(params: {
  finalPriceXof: number;
  commissionPercent: number;
  depositPercent: number;
  mode: RentalPaymentMode;
}): RentalPaymentPlan {
  const finalPriceXof = Math.max(0, Math.round(Number(params.finalPriceXof || 0)));
  const commissionPercent = Math.min(40, Math.max(0, Number(params.commissionPercent ?? 10)));
  const requestedDepositPct = Math.min(100, Math.max(10, Number(params.depositPercent ?? 30)));
  const commissionAmountXof = Math.round((finalPriceXof * commissionPercent) / 100);
  const driverNetAmountXof = Math.max(0, finalPriceXof - commissionAmountXof);

  if (params.mode === 'FULL_ESCROW') {
    return {
      mode: 'FULL_ESCROW',
      finalPriceXof,
      commissionPercent,
      commissionAmountXof,
      driverNetAmountXof,
      effectiveDepositPercent: 100,
      amountDueNowXof: finalPriceXof,
      remainingOnPickupXof: 0,
      commissionHoldRequiredXof: 0,
      payoutOnCompletionXof: driverNetAmountXof,
    };
  }

  if (params.mode === 'DEPOSIT_ESCROW') {
    const rawDeposit = roundUp500((finalPriceXof * requestedDepositPct) / 100);
    // Garante que o sinal digital sempre cubra 100% da comissao da plataforma.
    const amountDueNowXof = Math.min(finalPriceXof, Math.max(rawDeposit, commissionAmountXof));
    const remainingOnPickupXof = Math.max(0, finalPriceXof - amountDueNowXof);
    const effectiveDepositPercent =
      finalPriceXof > 0 ? Math.round((amountDueNowXof / finalPriceXof) * 100) : requestedDepositPct;

    return {
      mode: 'DEPOSIT_ESCROW',
      finalPriceXof,
      commissionPercent,
      commissionAmountXof,
      driverNetAmountXof,
      effectiveDepositPercent,
      amountDueNowXof,
      remainingOnPickupXof,
      commissionHoldRequiredXof: 0,
      payoutOnCompletionXof: Math.max(0, amountDueNowXof - commissionAmountXof),
    };
  }

  // CASH_HOLD: passageiro paga em dinheiro na retirada; comissao e debitada/reservada da carteira do motorista.
  return {
    mode: 'CASH_HOLD',
    finalPriceXof,
    commissionPercent,
    commissionAmountXof,
    driverNetAmountXof,
    effectiveDepositPercent: 0,
    amountDueNowXof: 0,
    remainingOnPickupXof: finalPriceXof,
    commissionHoldRequiredXof: commissionAmountXof,
    payoutOnCompletionXof: 0,
  };
}

export function generatePickupPin(requestId: string): { pin: string; hash: string } {
  const pin = String(crypto.randomInt(100000, 1000000));
  const hash = hashPickupPin(requestId, pin);
  return { pin, hash };
}

export function hashPickupPin(requestId: string, pin: string): string {
  const cleanPin = String(pin || '').replace(/\D/g, '');
  return crypto.createHash('sha256').update(`nobai-rental-pin:${requestId}:${cleanPin}`).digest('hex');
}

export function verifyPickupPin(requestId: string, inputPin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const cleanPin = String(inputPin || '').replace(/\D/g, '');
  if (cleanPin.length !== 6) return false;
  const candidateHex = hashPickupPin(requestId, cleanPin);
  const a = Buffer.from(candidateHex, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function maskContactAttempts(rawText: string): ContactSanitizeResult {
  const original = String(rawText || '').trim().slice(0, 600);
  if (!original) {
    return { sanitized: '', wasSanitized: false, flaggedBypass: false, bypassReason: null };
  }

  let text = original;
  let wasSanitized = false;
  let bypassReason: string | null = null;

  if (URL_OR_WHATSAPP_RE.test(text)) {
    text = text.replace(URL_OR_WHATSAPP_RE, '[link oculto]');
    wasSanitized = true;
    bypassReason = 'WHATSAPP_OR_LINK';
  }
  URL_OR_WHATSAPP_RE.lastIndex = 0;

  if (EMAIL_RE.test(text)) {
    text = text.replace(EMAIL_RE, '[e-mail oculto]');
    wasSanitized = true;
    bypassReason = bypassReason || 'EMAIL_DETECTED';
  }
  EMAIL_RE.lastIndex = 0;

  text = text.replace(PHONE_CANDIDATE_RE, (match, offset, fullStr) => {
    const digitsOnly = match.replace(/\D/g, '');
    if (digitsOnly.length < 7) return match;
    const after = String(fullStr || '').slice(offset + match.length, offset + match.length + 14);
    if (CURRENCY_SUFFIX_RE.test(after)) return match;
    wasSanitized = true;
    bypassReason = bypassReason || 'PHONE_DETECTED';
    return '[contato oculto]';
  });

  if (HANDLE_RE.test(text)) {
    text = text.replace(HANDLE_RE, '$1[perfil oculto]');
    wasSanitized = true;
    bypassReason = bypassReason || 'SOCIAL_HANDLE';
  }
  HANDLE_RE.lastIndex = 0;

  // Bloqueia sequencias de 6+ numeros escritos por extenso (ex: "nove cinco cinco um dois tres").
  const wordMatches = text.match(DIGIT_WORD_RE) || [];
  if (wordMatches.length >= 6) {
    text = text.replace(DIGIT_WORD_RE, '[#]');
    wasSanitized = true;
    bypassReason = bypassReason || 'SPELLED_PHONE';
  }

  return {
    sanitized: text.slice(0, 600),
    wasSanitized,
    flaggedBypass: wasSanitized,
    bypassReason,
  };
}