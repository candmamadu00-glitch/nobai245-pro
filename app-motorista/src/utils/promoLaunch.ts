// Período promocional de lançamento: motoristas aprovados operam sem precisar recarregar até 05/01/2027.
// A partir de 06/01/2027 00:00 UTC, volta a valer automaticamente o saldo mínimo de 1.000 XOF.
export const PROMO_FREE_PERIOD_END_ISO = '2027-01-06T00:00:00.000Z';

export const isLaunchPromoActive = (): boolean => {
  return Date.now() < Date.parse(PROMO_FREE_PERIOD_END_ISO);
};
