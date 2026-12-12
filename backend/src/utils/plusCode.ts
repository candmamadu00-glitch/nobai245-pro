// Padrão Open Location Code (Google Plus Codes) — Zero dependências externas
// Referência padrão: Centro de Bissau (11.8636, -15.5977 -> 7C36VC72+CW / curto VC72+CW)

const OLC_ALPHABET = '23456789CFGHJMPQRVWX';
const ENCODING_BASE = 20;
const LAT_MAX = 90;
const LNG_MAX = 180;
const PAIR_CODE_LENGTH = 10;
const SEPARATOR = '+';
const SEPARATOR_POSITION = 8;
const PAIR_RESOLUTIONS = [20.0, 1.0, 0.05, 0.0025, 0.000125];

export const BISSAU_CENTER = { lat: 11.8636, lng: -15.5977 };

function clipLatitude(lat: number): number {
  return Math.min(LAT_MAX, Math.max(-LAT_MAX, lat));
}

function normalizeLongitude(lng: number): number {
  let res = lng;
  while (res < -LNG_MAX) res += 360;
  while (res >= LNG_MAX) res -= 360;
  return res;
}

export function encodePlusCode(latitude: number, longitude: number, codeLength = 10): string {
  const lat = clipLatitude(latitude);
  const lng = normalizeLongitude(longitude);

  let adjustedLat = lat === LAT_MAX ? lat - 0.00001 + LAT_MAX : lat + LAT_MAX;
  let adjustedLng = lng + LNG_MAX;

  let code = '';
  for (let i = 0; i < Math.min(codeLength, PAIR_CODE_LENGTH) / 2; i++) {
    const res = PAIR_RESOLUTIONS[i];
    const latDigit = Math.floor(adjustedLat / res);
    const lngDigit = Math.floor(adjustedLng / res);
    adjustedLat -= latDigit * res;
    adjustedLng -= lngDigit * res;
    code += OLC_ALPHABET[latDigit] + OLC_ALPHABET[lngDigit];
    if (i === 3) {
      code += SEPARATOR;
    }
  }
  return code;
}

export function encodeShortPlusCode(latitude: number, longitude: number): string {
  const full = encodePlusCode(latitude, longitude, 10);
  // Remove os 4 primeiros caracteres de área regional (ex: 7C36VC72+CW -> VC72+CW)
  return full.slice(4);
}

export interface DecodedPlusCode {
  fullCode: string;
  shortCode: string;
  latitude: number;
  longitude: number;
}

export function decodePlusCode(
  rawInput: string,
  refLat = BISSAU_CENTER.lat,
  refLng = BISSAU_CENTER.lng
): DecodedPlusCode | null {
  const cleaned = String(rawInput || '')
    .trim()
    .toUpperCase()
    .split(/[\s,]+/)[0];

  if (!cleaned || !cleaned.includes(SEPARATOR)) return null;

  const parts = cleaned.split(SEPARATOR);
  if (parts.length !== 2) return null;

  const prefix = parts[0];
  const suffix = parts[1];

  if (suffix.length < 2 || suffix.length > 3) return null;
  if (prefix.length !== 4 && prefix.length !== 6 && prefix.length !== 8) return null;

  const digitsOnly = prefix + suffix.slice(0, 2);
  for (const ch of digitsOnly) {
    if (!OLC_ALPHABET.includes(ch)) return null;
  }

  let fullPrefix = prefix;
  if (prefix.length < SEPARATOR_POSITION) {
    const refFull = encodePlusCode(refLat, refLng, 10).replace(SEPARATOR, '');
    const missingLen = SEPARATOR_POSITION - prefix.length;
    fullPrefix = refFull.slice(0, missingLen) + prefix;
  }

  const fullDigits = fullPrefix + suffix.slice(0, 2);
  let latLo = -LAT_MAX;
  let lngLo = -LNG_MAX;
  let latRes = 20.0;
  let lngRes = 20.0;

  for (let i = 0; i < 5; i++) {
    const res = PAIR_RESOLUTIONS[i];
    const latVal = OLC_ALPHABET.indexOf(fullDigits[i * 2]);
    const lngVal = OLC_ALPHABET.indexOf(fullDigits[i * 2 + 1]);
    latLo += latVal * res;
    lngLo += lngVal * res;
    latRes = res;
    lngRes = res;
  }

  let latCenter = latLo + latRes / 2;
  let lngCenter = lngLo + lngRes / 2;

  // Ajuste para o bloco mais próximo da referência (quando código curto foi usado)
  if (prefix.length < SEPARATOR_POSITION) {
    const blockSpan = PAIR_RESOLUTIONS[prefix.length / 2 - 1];
    const halfSpan = blockSpan / 2;
    if (latCenter - refLat > halfSpan) latCenter -= blockSpan;
    else if (refLat - latCenter > halfSpan) latCenter += blockSpan;

    if (lngCenter - refLng > halfSpan) lngCenter -= blockSpan;
    else if (refLng - lngCenter > halfSpan) lngCenter += blockSpan;
  }

  const fullCode = `${fullPrefix}+${suffix.slice(0, 2)}`;
  return {
    fullCode,
    shortCode: fullCode.slice(4),
    latitude: Number(latCenter.toFixed(6)),
    longitude: Number(lngCenter.toFixed(6))
  };
}
