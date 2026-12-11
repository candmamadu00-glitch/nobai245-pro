// Período promocional de lançamento até 05/01/2027.
// A partir de 06/01/2027 00:00 UTC, passageiros com dívida de cancelamento (saldo negativo) ficam bloqueados até quitar.
export const PROMO_FREE_PERIOD_END_ISO = '2027-01-06T00:00:00.000Z';

export const isLaunchPromoActive = (): boolean => {
  return Date.now() < Date.parse(PROMO_FREE_PERIOD_END_ISO);
};
