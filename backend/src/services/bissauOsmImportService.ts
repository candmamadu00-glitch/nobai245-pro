import https from 'https';
import { prisma } from '../config/prisma';
import { encodeShortPlusCode } from '../utils/plusCode';

export interface OsmImportSummary {
  success: boolean;
  importedNeighborhoods: number;
  importedStreets: number;
  importedPois: number;
  skippedExisting: number;
  totalProcessed: number;
}

const BISSAU_BBOX = '11.78,-15.68,11.95,-15.52';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

function normalizeKey(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function postOverpassQuery(endpointUrl: string, query: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const body = `data=${encodeURIComponent(query)}`;
    const parsedUrl = new URL(endpointUrl);

    const req = https.request(
      {
        hostname: parsedUrl.hostname,
        path: parsedUrl.pathname + parsedUrl.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
          'User-Agent': 'Nobai245-GeoImporter/1.0 (Bissau Mobility Platform)'
        },
        timeout: 55000
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`HTTP ${res.statusCode} em ${endpointUrl}`));
          }
          try {
            resolve(JSON.parse(data));
          } catch (err) {
            reject(err);
          }
        });
      }
    );

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error(`Timeout em ${endpointUrl}`));
    });
    req.write(body);
    req.end();
  });
}

function mapPoiCategoryPt(tags: Record<string, string>): string {
  const amenity = tags.amenity || '';
  const healthcare = tags.healthcare || '';
  const shop = tags.shop || '';
  const tourism = tags.tourism || '';
  const office = tags.office || '';
  const aeroway = tags.aeroway || '';
  const publicTransport = tags.public_transport || '';

  if (amenity === 'hospital' || amenity === 'clinic' || healthcare) return 'Hospital / Centro de Saúde';
  if (amenity === 'pharmacy') return 'Farmácia';
  if (amenity === 'school' || amenity === 'university' || amenity === 'college' || amenity === 'kindergarten') return 'Escola / Universidade';
  if (amenity === 'marketplace' || shop === 'supermarket' || shop === 'mall') return 'Mercado / Supermercado';
  if (amenity === 'place_of_worship') {
    if (tags.religion === 'muslim') return 'Mesquita';
    if (tags.religion === 'christian') return 'Igreja';
    return 'Local de Culto';
  }
  if (amenity === 'fuel') return 'Bomba de Combustível';
  if (amenity === 'bank' || amenity === 'atm') return 'Banco / Caixa';
  if (amenity === 'restaurant' || amenity === 'cafe' || amenity === 'fast_food' || amenity === 'bar') return 'Restaurante / Café';
  if (tourism === 'hotel' || tourism === 'guest_house' || tourism === 'hostel') return 'Hotel / Residencial';
  if (office === 'government' || office === 'diplomatic' || amenity === 'embassy' || amenity === 'townhall' || amenity === 'police') {
    return 'Instituição / Órgão Público';
  }
  if (aeroway) return 'Aeroporto / Terminal Aéreo';
  if (publicTransport || amenity === 'bus_station' || amenity === 'ferry_terminal') return 'Terminal / Paragem';
  if (shop) return 'Comércio / Loja';
  return 'Ponto de Referência • Bissau';
}

export async function importBissauFromOsm(): Promise<OsmImportSummary> {
  const overpassQuery = `
[out:json][timeout:45];
(
  node["place"~"^(suburb|neighbourhood|quarter|village|town|hamlet)$"]["name"](${BISSAU_BBOX});
  way["place"~"^(suburb|neighbourhood|quarter|village|town|hamlet)$"]["name"](${BISSAU_BBOX});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)$"]["name"](${BISSAU_BBOX});
  node["name"]["amenity"](${BISSAU_BBOX});
  way["name"]["amenity"](${BISSAU_BBOX});
  node["name"]["shop"](${BISSAU_BBOX});
  way["name"]["shop"](${BISSAU_BBOX});
  node["name"]["tourism"](${BISSAU_BBOX});
  way["name"]["tourism"](${BISSAU_BBOX});
  node["name"]["healthcare"](${BISSAU_BBOX});
  way["name"]["healthcare"](${BISSAU_BBOX});
  node["name"]["office"](${BISSAU_BBOX});
  way["name"]["office"](${BISSAU_BBOX});
  node["name"]["aeroway"](${BISSAU_BBOX});
  way["name"]["aeroway"](${BISSAU_BBOX});
);
out center;
`;

  let osmData: any = null;
  let lastErr: any = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      osmData = await postOverpassQuery(endpoint, overpassQuery);
      if (osmData && Array.isArray(osmData.elements)) break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!osmData || !Array.isArray(osmData.elements)) {
    throw new Error(`Falha ao consultar OpenStreetMap: ${lastErr?.message || 'sem resposta'}`);
  }

  // 1. Carrega bairros e pontos já existentes para garantir 100% de idempotência
  const existingNeighborhoods = await prisma.neighborhood.findMany();
  const neighborhoodByNorm = new Map<string, { id: string; name: string; centerLat: number | null; centerLng: number | null }>();
  for (const nb of existingNeighborhoods) {
    neighborhoodByNorm.set(normalizeKey(nb.name), nb);
  }

  const existingPlaces = await prisma.customPlace.findMany({
    select: { id: true, name: true, neighborhoodId: true, latitude: true, longitude: true }
  });

  const existingPlaceIndex = existingPlaces.map((p) => ({
    normName: normalizeKey(p.name),
    neighborhoodId: p.neighborhoodId,
    lat: p.latitude,
    lng: p.longitude
  }));

  const isDuplicatePlace = (name: string, neighborhoodId: string, lat: number, lng: number): boolean => {
    const norm = normalizeKey(name);
    if (!norm) return true;
    for (const item of existingPlaceIndex) {
      if (item.normName === norm && item.neighborhoodId === neighborhoodId) return true;
      if (item.normName === norm && haversineMeters(item.lat, item.lng, lat, lng) < 120) return true;
    }
    return false;
  };

  let importedNeighborhoods = 0;
  let importedStreets = 0;
  let importedPois = 0;
  let skippedExisting = 0;

  const getCoords = (el: any): { lat: number; lng: number } | null => {
    const lat = Number(el?.lat ?? el?.center?.lat);
    const lng = Number(el?.lon ?? el?.center?.lon);
    if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return null;
    return { lat, lng };
  };

  // 2. Processa Bairros primeiro
  for (const el of osmData.elements) {
    const tags = el?.tags || {};
    if (!tags.place || !tags.name) continue;
    const coords = getCoords(el);
    if (!coords) continue;

    const rawName = String(tags.name).trim().slice(0, 95);
    const norm = normalizeKey(rawName);
    if (!norm) continue;

    let nb = neighborhoodByNorm.get(norm);
    if (!nb) {
      nb = await prisma.neighborhood.create({
        data: {
          name: rawName,
          city: 'Bissau',
          centerLat: coords.lat,
          centerLng: coords.lng
        }
      });
      neighborhoodByNorm.set(norm, nb);
      importedNeighborhoods++;
    } else if (!nb.centerLat || !nb.centerLng) {
      nb = await prisma.neighborhood.update({
        where: { id: nb.id },
        data: { centerLat: coords.lat, centerLng: coords.lng }
      });
      neighborhoodByNorm.set(norm, nb);
    }

    if (!isDuplicatePlace(rawName, nb.id, coords.lat, coords.lng)) {
      const shortCode = encodeShortPlusCode(coords.lat, coords.lng);
      await prisma.customPlace.create({
        data: {
          neighborhoodId: nb.id,
          name: rawName,
          popularName: `Bairro ${rawName}`,
          referenceNotes: `Centro do Bairro • Plus Code ${shortCode}`,
          latitude: coords.lat,
          longitude: coords.lng,
          searchKeywords: [rawName.toLowerCase(), 'bairro', 'bissau', shortCode.toLowerCase()]
        }
      });
      existingPlaceIndex.push({ normName: norm, neighborhoodId: nb.id, lat: coords.lat, lng: coords.lng });
    }
  }

  // Garante bairro padrão "Bissau Centro" caso algum ponto fique fora dos polígonos
  let defaultNeighborhood = neighborhoodByNorm.get('bissau centro') || neighborhoodByNorm.get('centro');
  if (!defaultNeighborhood) {
    defaultNeighborhood = await prisma.neighborhood.upsert({
      where: { name: 'Bissau Centro' },
      update: {},
      create: { name: 'Bissau Centro', city: 'Bissau', centerLat: 11.8636, centerLng: -15.5977 }
    });
    neighborhoodByNorm.set('bissau centro', defaultNeighborhood);
  }

  const findNearestNeighborhood = (lat: number, lng: number, tagSuburb?: string) => {
    if (tagSuburb) {
      const byTag = neighborhoodByNorm.get(normalizeKey(tagSuburb));
      if (byTag) return byTag;
    }
    let best = defaultNeighborhood!;
    let bestDist = Infinity;
    for (const nb of neighborhoodByNorm.values()) {
      if (nb.centerLat == null || nb.centerLng == null) continue;
      const d = haversineMeters(lat, lng, nb.centerLat, nb.centerLng);
      if (d < bestDist) {
        bestDist = d;
        best = nb;
      }
    }
    return bestDist <= 6500 ? best : defaultNeighborhood!;
  };

  // 3. Agrupa segmentos de ruas pelo nome para evitar dezenas de fragmentos da mesma avenida
  const streetsByNorm = new Map<string, { name: string; lats: number[]; lngs: number[]; suburb?: string }>();
  for (const el of osmData.elements) {
    const tags = el?.tags || {};
    if (!tags.highway || !tags.name) continue;
    const coords = getCoords(el);
    if (!coords) continue;

    const rawName = String(tags.name).trim().slice(0, 145);
    const norm = normalizeKey(rawName);
    if (!norm || norm.length < 3) continue;

    const entry = streetsByNorm.get(norm) || {
      name: rawName,
      lats: [] as number[],
      lngs: [] as number[],
      suburb: tags['addr:suburb'] || tags['addr:neighbourhood']
    };
    entry.lats.push(coords.lat);
    entry.lngs.push(coords.lng);
    streetsByNorm.set(norm, entry);
  }

  for (const [norm, st] of streetsByNorm.entries()) {
    const avgLat = st.lats.reduce((a, b) => a + b, 0) / st.lats.length;
    const avgLng = st.lngs.reduce((a, b) => a + b, 0) / st.lngs.length;
    const nb = findNearestNeighborhood(avgLat, avgLng, st.suburb);

    if (isDuplicatePlace(st.name, nb.id, avgLat, avgLng)) {
      skippedExisting++;
      continue;
    }

    const shortCode = encodeShortPlusCode(avgLat, avgLng);
    await prisma.customPlace.create({
      data: {
        neighborhoodId: nb.id,
        name: st.name,
        popularName: null,
        referenceNotes: `Via mapeada (${nb.name}) • Plus Code ${shortCode}`,
        latitude: Number(avgLat.toFixed(6)),
        longitude: Number(avgLng.toFixed(6)),
        searchKeywords: [
          st.name.toLowerCase(),
          nb.name.toLowerCase(),
          'rua',
          'avenida',
          shortCode.toLowerCase()
        ]
      }
    });
    existingPlaceIndex.push({ normName: norm, neighborhoodId: nb.id, lat: avgLat, lng: avgLng });
    importedStreets++;
  }

  // 4. Processa Pontos de Referência (Escolas, Hospitais, Mercados, Mesquitas, Igrejas, Bancos, etc.)
  for (const el of osmData.elements) {
    const tags = el?.tags || {};
    if (tags.highway || tags.place || !tags.name) continue;
    const coords = getCoords(el);
    if (!coords) continue;

    const rawName = String(tags.name).trim().slice(0, 145);
    const norm = normalizeKey(rawName);
    if (!norm || norm.length < 2) continue;

    const nb = findNearestNeighborhood(coords.lat, coords.lng, tags['addr:suburb'] || tags['addr:neighbourhood']);
    if (isDuplicatePlace(rawName, nb.id, coords.lat, coords.lng)) {
      skippedExisting++;
      continue;
    }

    const categoryLabel = mapPoiCategoryPt(tags);
    const shortCode = encodeShortPlusCode(coords.lat, coords.lng);
    const streetHint = tags['addr:street'] ? ` • ${tags['addr:street']}` : '';

    await prisma.customPlace.create({
      data: {
        neighborhoodId: nb.id,
        name: rawName,
        popularName: tags.alt_name ? String(tags.alt_name).trim().slice(0, 95) : null,
        referenceNotes: `${categoryLabel}${streetHint} • Plus Code ${shortCode}`,
        latitude: Number(coords.lat.toFixed(6)),
        longitude: Number(coords.lng.toFixed(6)),
        searchKeywords: [
          rawName.toLowerCase(),
          nb.name.toLowerCase(),
          categoryLabel.toLowerCase(),
          shortCode.toLowerCase()
        ]
      }
    });
    existingPlaceIndex.push({ normName: norm, neighborhoodId: nb.id, lat: coords.lat, lng: coords.lng });
    importedPois++;
  }

  return {
    success: true,
    importedNeighborhoods,
    importedStreets,
    importedPois,
    skippedExisting,
    totalProcessed: osmData.elements.length
  };
}

