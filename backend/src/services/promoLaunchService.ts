import { PrismaClient, TransactionStatus, TransactionType } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/prisma';

// Válido para todos os motoristas aprovados até 05/01/2027 às 23:59:59 UTC (horário de Bissau).
// A partir de 06/01/2027 00:00:00 UTC, a exigência de saldo mínimo de 1.000 XOF volta automaticamente.
export const PROMO_FREE_PERIOD_END_ISO = '2027-01-06T00:00:00.000Z';
export const PROMO_MIN_TARGET_XOF = 1000;

export function isLaunchPromoActive(now: Date = new Date()): boolean {
  return now.getTime() < Date.parse(PROMO_FREE_PERIOD_END_ISO);
}

export interface PromoTopUpResult {
  promoActive: boolean;
  toppedUp: boolean;
  amountAdded: number;
  walletBalance: number;
}

export async function ensureDriverLaunchPromoTopUp(
  driverId: string,
  minTargetXof: number = PROMO_MIN_TARGET_XOF,
  dbClient?: PrismaClient | any
): Promise<PromoTopUpResult> {
  const promoActive = isLaunchPromoActive();
  const client = dbClient || defaultPrisma;

  const driver = await client.driver.findUnique({
    where: { id: driverId },
    select: { id: true, status: true, walletBalance: true },
  });

  if (!driver) {
    return { promoActive, toppedUp: false, amountAdded: 0, walletBalance: 0 };
  }

  const currentBal = Number(driver.walletBalance || 0);

  if (!promoActive || driver.status !== 'APPROVED') {
    return { promoActive, toppedUp: false, amountAdded: 0, walletBalance: currentBal };
  }

  const target = Math.max(PROMO_MIN_TARGET_XOF, Number(minTargetXof || PROMO_MIN_TARGET_XOF));
  if (currentBal >= target) {
    return { promoActive: true, toppedUp: false, amountAdded: 0, walletBalance: currentBal };
  }

  const amountAdded = Math.ceil((target - currentBal) * 100) / 100;
  const newBalance = Number((currentBal + amountAdded).toFixed(2));

  const applyCredit = async (tx: any) => {
    const fresh = await tx.driver.findUnique({
      where: { id: driverId },
      select: { walletBalance: true, status: true },
    });
    if (!fresh || fresh.status !== 'APPROVED') {
      return Number(fresh?.walletBalance || currentBal);
    }
    const freshBal = Number(fresh.walletBalance || 0);
    if (freshBal >= target) {
      return freshBal;
    }
    const delta = Math.ceil((target - freshBal) * 100) / 100;
    const updatedBal = Number((freshBal + delta).toFixed(2));

    await tx.driver.update({
      where: { id: driverId },
      data: {
        walletBalance: updatedBal,
        version: { increment: 1 },
      },
    });

    await tx.transaction.create({
      data: {
        driverId,
        type: TransactionType.PROMO_CREDIT,
        status: TransactionStatus.COMPLETED,
        amount: delta,
        balanceBefore: freshBal,
        balanceAfter: updatedBal,
        reference: `PROMO-LAUNCH-${driverId.slice(0, 8)}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        description: 'Recarga automática promocional de lançamento (Válida até 05/01/2027)',
      },
    });

    return updatedBal;
  };

  const finalBalance = dbClient
    ? await applyCredit(dbClient)
    : await defaultPrisma.$transaction(async (tx) => applyCredit(tx));

  return {
    promoActive: true,
    toppedUp: finalBalance > currentBal,
    amountAdded: Math.max(0, Number((finalBalance - currentBal).toFixed(2))),
    walletBalance: finalBalance,
  };
}
