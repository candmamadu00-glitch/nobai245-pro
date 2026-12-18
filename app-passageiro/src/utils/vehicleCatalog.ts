export type BodyStyleKey =
  | 'SEDAN'
  | 'SUV_4X4'
  | 'VAN'
  | 'MINIBUS'
  | 'PICKUP'
  | 'TOCA_TOCA'
  | 'MOTO_CARRO'
  | 'MOTO';

export interface BodyStyleMeta {
  key: BodyStyleKey;
  label: string;
  shortLabel: string;
  defaultSeats: number;
  legacyVehicleType: 'PARTICULAR' | 'TAXI' | 'MOTO' | 'MOTO_CARRO' | 'TOCA_TOCA';
  description: string;
  supportsTaxiToggle: boolean;
}

export interface CatalogModelItem {
  id?: string;
  brand: string;
  model: string;
  bodyStyle: BodyStyleKey;
  legacyVehicleType?: string;
  defaultSeats: number;
  defaultAirConditioned: boolean;
}

export const BODY_STYLES: BodyStyleMeta[] = [
  {
    key: 'SEDAN',
    label: 'Sedan / Táxi',
    shortLabel: 'Sedan',
    defaultSeats: 4,
    legacyVehicleType: 'TAXI',
    description: 'Urbano e executivo',
    supportsTaxiToggle: true,
  },
  {
    key: 'SUV_4X4',
    label: 'SUV / 4x4',
    shortLabel: 'SUV 4x4',
    defaultSeats: 7,
    legacyVehicleType: 'PARTICULAR',
    description: 'Conforto e estradas',
    supportsTaxiToggle: true,
  },
  {
    key: 'VAN',
    label: 'Van / Carrinha',
    shortLabel: 'Van',
    defaultSeats: 14,
    legacyVehicleType: 'TOCA_TOCA',
    description: 'Grupos e excursões',
    supportsTaxiToggle: false,
  },
  {
    key: 'MINIBUS',
    label: 'Minibus',
    shortLabel: 'Minibus',
    defaultSeats: 25,
    legacyVehicleType: 'TOCA_TOCA',
    description: 'Eventos e delegações',
    supportsTaxiToggle: false,
  },
  {
    key: 'PICKUP',
    label: 'Pickup 4x4',
    shortLabel: 'Pickup',
    defaultSeats: 5,
    legacyVehicleType: 'PARTICULAR',
    description: 'Cabine dupla e carga',
    supportsTaxiToggle: true,
  },
  {
    key: 'TOCA_TOCA',
    label: 'Toca-Toca',
    shortLabel: 'Toca-Toca',
    defaultSeats: 14,
    legacyVehicleType: 'TOCA_TOCA',
    description: 'Coletivo urbano',
    supportsTaxiToggle: false,
  },
  {
    key: 'MOTO_CARRO',
    label: 'Moto-Carro',
    shortLabel: 'Moto-Carro',
    defaultSeats: 3,
    legacyVehicleType: 'MOTO_CARRO',
    description: 'Econômico e ágil',
    supportsTaxiToggle: false,
  },
  {
    key: 'MOTO',
    label: 'Moto',
    shortLabel: 'Moto',
    defaultSeats: 1,
    legacyVehicleType: 'MOTO',
    description: 'Individual rápida',
    supportsTaxiToggle: false,
  },
];

export const FALLBACK_CATALOG_MODELS: CatalogModelItem[] = [
  { brand: 'Toyota', model: 'Corolla', bodyStyle: 'SEDAN', defaultSeats: 4, defaultAirConditioned: true },
  { brand: 'Toyota', model: 'Camry', bodyStyle: 'SEDAN', defaultSeats: 4, defaultAirConditioned: true },
  { brand: 'Mercedes-Benz', model: 'Classe C / 190', bodyStyle: 'SEDAN', defaultSeats: 4, defaultAirConditioned: true },
  { brand: 'Hyundai', model: 'Elantra', bodyStyle: 'SEDAN', defaultSeats: 4, defaultAirConditioned: true },
  { brand: 'Peugeot', model: '406', bodyStyle: 'SEDAN', defaultSeats: 4, defaultAirConditioned: false },
  { brand: 'Honda', model: 'Civic', bodyStyle: 'SEDAN', defaultSeats: 4, defaultAirConditioned: true },
  { brand: 'Volkswagen', model: 'Jetta', bodyStyle: 'SEDAN', defaultSeats: 4, defaultAirConditioned: true },
  { brand: 'Toyota', model: 'Land Cruiser Prado', bodyStyle: 'SUV_4X4', defaultSeats: 7, defaultAirConditioned: true },
  { brand: 'Toyota', model: 'RAV4', bodyStyle: 'SUV_4X4', defaultSeats: 5, defaultAirConditioned: true },
  { brand: 'Toyota', model: 'Fortuner', bodyStyle: 'SUV_4X4', defaultSeats: 7, defaultAirConditioned: true },
  { brand: 'Mitsubishi', model: 'Pajero', bodyStyle: 'SUV_4X4', defaultSeats: 7, defaultAirConditioned: true },
  { brand: 'Nissan', model: 'Patrol', bodyStyle: 'SUV_4X4', defaultSeats: 7, defaultAirConditioned: true },
  { brand: 'Hyundai', model: 'Tucson', bodyStyle: 'SUV_4X4', defaultSeats: 5, defaultAirConditioned: true },
  { brand: 'Toyota', model: 'Hiace', bodyStyle: 'VAN', defaultSeats: 15, defaultAirConditioned: true },
  { brand: 'Mitsubishi', model: 'L300', bodyStyle: 'VAN', defaultSeats: 12, defaultAirConditioned: false },
  { brand: 'Hyundai', model: 'H-1 Starex', bodyStyle: 'VAN', defaultSeats: 11, defaultAirConditioned: true },
  { brand: 'Mercedes-Benz', model: 'Vito', bodyStyle: 'VAN', defaultSeats: 9, defaultAirConditioned: true },
  { brand: 'Toyota', model: 'Coaster', bodyStyle: 'MINIBUS', defaultSeats: 25, defaultAirConditioned: true },
  { brand: 'Mercedes-Benz', model: 'Sprinter', bodyStyle: 'MINIBUS', defaultSeats: 20, defaultAirConditioned: true },
  { brand: 'Hyundai', model: 'County', bodyStyle: 'MINIBUS', defaultSeats: 25, defaultAirConditioned: false },
  { brand: 'Nissan', model: 'Civilian', bodyStyle: 'MINIBUS', defaultSeats: 26, defaultAirConditioned: false },
  { brand: 'Toyota', model: 'Hilux Cabine Dupla', bodyStyle: 'PICKUP', defaultSeats: 5, defaultAirConditioned: true },
  { brand: 'Nissan', model: 'Navara', bodyStyle: 'PICKUP', defaultSeats: 5, defaultAirConditioned: true },
  { brand: 'Mitsubishi', model: 'L200', bodyStyle: 'PICKUP', defaultSeats: 5, defaultAirConditioned: true },
  { brand: 'Toyota', model: 'Hiace Toca-Toca', bodyStyle: 'TOCA_TOCA', defaultSeats: 14, defaultAirConditioned: false },
  { brand: 'Mercedes-Benz', model: '207D / 308D', bodyStyle: 'TOCA_TOCA', defaultSeats: 16, defaultAirConditioned: false },
  { brand: 'Bajaj', model: 'RE Moto-Carro', bodyStyle: 'MOTO_CARRO', defaultSeats: 3, defaultAirConditioned: false },
  { brand: 'Haojue', model: '125 / 150', bodyStyle: 'MOTO', defaultSeats: 1, defaultAirConditioned: false },
];

export const RENTAL_SCOPE_OPTIONS: Array<{ key: 'BISSAU' | 'REGIONS' | 'BOTH'; label: string }> = [
  { key: 'BISSAU', label: 'Bissau' },
  { key: 'REGIONS', label: 'Regiões' },
  { key: 'BOTH', label: 'Ambos' },
];

export const FUEL_POLICY_OPTIONS: Array<{ key: 'CLIENT' | 'INCLUDED'; label: string; hint: string }> = [
  { key: 'CLIENT', label: 'Por conta do cliente', hint: 'Padrão' },
  { key: 'INCLUDED', label: 'Incluso no valor', hint: 'Pacote cheio' },
];

export function getBodyStyleMeta(key?: string): BodyStyleMeta {
  const up = String(key || 'SEDAN').toUpperCase();
  return BODY_STYLES.find((b) => b.key === up) || BODY_STYLES[0];
}

export function getDefaultSeatsForBodyStyle(key?: string): number {
  return getBodyStyleMeta(key).defaultSeats;
}

export function getLegacyTypeForBodyStyle(
  key: BodyStyleKey,
  preferred?: string
): 'PARTICULAR' | 'TAXI' | 'MOTO' | 'MOTO_CARRO' | 'TOCA_TOCA' {
  const meta = getBodyStyleMeta(key);
  if (meta.supportsTaxiToggle && (preferred === 'TAXI' || preferred === 'PARTICULAR')) {
    return preferred;
  }
  return meta.legacyVehicleType;
}

export function formatXof(value?: number | string | null): string {
  const num = Math.round(Number(value || 0));
  if (!Number.isFinite(num)) return '0 XOF';
  return `${num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} XOF`;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '--/--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--/--';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${mon}`;
}

export function minutesUntil(iso?: string | null): number {
  if (!iso) return 0;
  const diff = new Date(iso).getTime() - Date.now();
  return Math.max(0, Math.floor(diff / 60000));
}