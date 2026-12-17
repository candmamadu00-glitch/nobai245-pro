import https from 'https';
import zlib from 'zlib';
import { prisma } from '../config/prisma';
import { encodeShortPlusCode } from '../utils/plusCode';

export interface OsmImportSummary {
  success: boolean;
  importedNeighborhoods: number;
  importedStreets: number;
  importedPois: number;
  importedGeoNames: number;
  importedWikidata: number;
  skippedExisting: number;
  totalProcessed: number;
  succeededBlocks?: string[];
  failedBlocks?: string[];
  warnings?: string[];
}

let activeGeoStageCallback: ((stage: string) => void) | null = null;
let lastGeoSyncMeta: { succeededBlocks: string[]; failedBlocks: string[]; warnings: string[] } = {
  succeededBlocks: [],
  failedBlocks: [],
  warnings: []
};

// 4 blocos regionais cobrindo 100% da Guiné-Bissau sem sobrecarregar o Overpass API
const REGIONAL_OSM_BLOCKS: Array<{ name: string; bbox: string }> = [
  { name: 'Oeste (Bissau, Biombo e Bijagós)', bbox: '10.85,-16.75,12.00,-15.45' },
  { name: 'Norte (Cacheu, Oio e Farim)', bbox: '12.00,-16.75,12.69,-15.05' },
  { name: 'Sul (Quinara e Tombali)', bbox: '10.85,-15.45,12.00,-14.70' },
  { name: 'Leste (Bafatá e Gabú)', bbox: '11.45,-15.05,12.69,-13.62' }
];

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
];

const GEONAMES_GW_ZIP_URL = 'https://download.geonames.org/export/dump/GW.zip';
const WIKIDATA_SPARQL_URL = 'https://query.wikidata.org/sparql';

const REGIONAL_CENTERS: Array<{ region: string; city: string; lat: number; lng: number }> = [
  { region: 'Bissau', city: 'Bissau', lat: 11.8636, lng: -15.5977 },
  { region: 'Biombo', city: 'Quinhamel', lat: 11.8869, lng: -15.8556 },
  { region: 'Cacheu', city: 'Canchungo', lat: 12.0672, lng: -16.0333 },
  { region: 'São Domingos', city: 'São Domingos', lat: 12.4019, lng: -16.2006 },
  { region: 'Oio', city: 'Mansôa', lat: 12.0733, lng: -15.3189 },
  { region: 'Farim', city: 'Farim', lat: 12.4839, lng: -15.2217 },
  { region: 'Bafatá', city: 'Bafatá', lat: 12.1658, lng: -14.6617 },
  { region: 'Gabú', city: 'Gabú', lat: 12.2800, lng: -14.2222 },
  { region: 'Quinara', city: 'Buba', lat: 11.5889, lng: -14.9958 },
  { region: 'Tombali', city: 'Catió', lat: 11.2850, lng: -15.2547 },
  { region: 'Bolama / Bijagós', city: 'Bubaque', lat: 11.2833, lng: -15.8333 }
];

const GEONAMES_ADMIN1_MAP: Record<string, string> = {
  '01': 'Bafatá',
  '02': 'Buba',
  '04': 'Mansôa',
  '05': 'Bubaque',
  '06': 'Canchungo',
  '07': 'Catió',
  '10': 'Gabú',
  '11': 'Bissau',
  '12': 'Quinhamel'
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function inferCityByCoords(lat: number, lng: number): string {
  let best = REGIONAL_CENTERS[0];
  let bestDist = Infinity;
  for (const rc of REGIONAL_CENTERS) {
    const d = haversineMeters(lat, lng, rc.lat, rc.lng);
    if (d < bestDist) {
      bestDist = d;
      best = rc;
    }
  }
  return best.city;
}

function httpRequestBuffer(
  urlStr: string,
  options: { method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string>; timeoutMs?: number } = {},
  redirectsLeft = 4
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const bodyBuf = options.body ? Buffer.from(options.body, 'utf8') : null;

    const req = https.request(
      {
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        method: options.method || 'GET',
        headers: {
          'User-Agent': 'Nobai245-GeoImporter/2.1 (https://nobai245.com; Bissau Mobility)',
          'Accept': 'application/json, text/plain, */*',
          'Accept-Language': 'pt,en;q=0.8',
          ...(bodyBuf ? { 'Content-Length': bodyBuf.length } : {}),
          ...(options.headers || {})
        },
        timeout: options.timeoutMs || 55000
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          res.resume();
          return resolve(httpRequestBuffer(nextUrl, options, redirectsLeft - 1));
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const full = Buffer.concat(chunks);
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`HTTP ${res.statusCode} em ${urlStr}`));
          }
          resolve(full);
        });
      }
    );

    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error(`Timeout em ${urlStr}`)));
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function extractFirstTxtFromZip(zipBuf: Buffer): string {
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Arquivo ZIP inválido (EOCD não encontrado).');
  }

  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  let cursor = cdOffset;

  while (cursor + 46 <= zipBuf.length && zipBuf.readUInt32LE(cursor) === 0x02014b50) {
    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const fileNameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);
    const fileName = zipBuf.slice(cursor + 46, cursor + 46 + fileNameLen).toString('utf8');

    if (fileName.endsWith('.txt') && !fileName.toLowerCase().includes('readme')) {
      const localFileNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localFileNameLen + localExtraLen;
      const compressedData = zipBuf.slice(dataStart, dataStart + compressedSize);

      if (compressionMethod === 8) {
        return zlib.inflateRawSync(compressedData).toString('utf8');
      }
      if (compressionMethod === 0) {
        return compressedData.toString('utf8');
      }
    }

    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  throw new Error('Nenhum arquivo .txt encontrado dentro de GW.zip.');
}

function mapPoiCategoryPt(tags: Record<string, string>): string {
  const amenity = tags.amenity || '';
  const healthcare = tags.healthcare || '';
  const shop = tags.shop || '';
  const tourism = tags.tourism || '';
  const office = tags.office || '';
  const aeroway = tags.aeroway || '';
  const leisure = tags.leisure || '';
  const historic = tags.historic || '';
  const manMade = tags.man_made || '';
  const craft = tags.craft || '';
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
  if (tourism === 'hotel' || tourism === 'guest_house' || tourism === 'hostel' || tourism === 'resort') return 'Hotel / Residencial';
  if (office === 'government' || office === 'diplomatic' || amenity === 'embassy' || amenity === 'townhall' || amenity === 'police') {
    return 'Instituição / Órgão Público';
  }
  if (aeroway) return 'Aeroporto / Aeródromo';
  if (publicTransport || amenity === 'bus_station' || amenity === 'ferry_terminal' || tags.highway === 'bus_stop' || manMade === 'pier') {
    return 'Terminal / Porto / Paragem';
  }
  if (leisure) return 'Estádio / Lazer / Praça';
  if (historic) return 'Monumento / Património Histórico';
  if (craft) return 'Oficina / Padaria / Serviço';
  if (shop) return 'Comércio / Loja';
  return 'Ponto de Referência • Guiné-Bissau';
}

function buildRegionalOverpassQuery(bbox: string): string {
  return `
[out:json][timeout:30];
(
  node["place"~"^(city|town|village|hamlet|suburb|neighbourhood|quarter|locality|isolated_dwelling)$"]["name"](${bbox});
  way["place"~"^(city|town|village|hamlet|suburb|neighbourhood|quarter|locality)$"]["name"](${bbox});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)$"]["name"](${bbox});
  node["highway"="bus_stop"]["name"](${bbox});
  nwr["name"]["amenity"](${bbox});
  nwr["name"]["shop"](${bbox});
  nwr["name"]["tourism"](${bbox});
  nwr["name"]["healthcare"](${bbox});
  nwr["name"]["office"](${bbox});
  nwr["name"]["aeroway"](${bbox});
  nwr["name"]["leisure"](${bbox});
  nwr["name"]["historic"](${bbox});
  nwr["name"]["man_made"](${bbox});
  node["name"]["craft"](${bbox});
  node["name"]["public_transport"](${bbox});
);
out center;
`;
}

async function fetchAllOsmRegionalElements(): Promise<any[]> {
  const uniqueElements = new Map<string, any>();

  for (let i = 0; i < REGIONAL_OSM_BLOCKS.length; i++) {
    const block = REGIONAL_OSM_BLOCKS[i];
    const query = buildRegionalOverpassQuery(block.bbox);
    let blockElements: any[] | null = null;

    activeGeoStageCallback?.(`OSM ${i + 1}/${REGIONAL_OSM_BLOCKS.length}: ${block.name}...`);

    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const buf = await httpRequestBuffer(endpoint, {
          method: 'POST',
          body: `data=${encodeURIComponent(query)}`,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeoutMs: 38000
        });
        const text = buf.toString('utf8').trim();
        if (!text.startsWith('{')) {
          const snippet = text.replace(/\s+/g, ' ').slice(0, 120);
          throw new Error(`Resposta não-JSON do servidor Overpass: ${snippet}`);
        }
        const parsed = JSON.parse(text);
        if (parsed && Array.isArray(parsed.elements)) {
          blockElements = parsed.elements;
          console.log(`✅ [OSM_${i + 1}/4] ${block.name}: ${parsed.elements.length} elementos obtidos.`);
          break;
        }
      } catch (err: any) {
        console.warn(`⚠️ [OSM_${i + 1}/4] ${block.name} em ${endpoint}: ${err?.message || err}`);
      }
    }

    if (blockElements) {
      lastGeoSyncMeta.succeededBlocks.push(block.name);
      for (const el of blockElements) {
        const uid = `${el.type || 'el'}_${el.id || Math.random()}`;
        if (!uniqueElements.has(uid)) {
          uniqueElements.set(uid, el);
        }
      }
    } else {
      lastGeoSyncMeta.failedBlocks.push(block.name);
      lastGeoSyncMeta.warnings.push(`Sem resposta Overpass para ${block.name}`);
    }

    if (i < REGIONAL_OSM_BLOCKS.length - 1) {
      await sleep(1200);
    }
  }

  return Array.from(uniqueElements.values());
}

export async function importBissauFromOsm(onStage?: (stage: string) => void): Promise<OsmImportSummary> {
  activeGeoStageCallback = onStage || null;
  lastGeoSyncMeta = { succeededBlocks: [], failedBlocks: [], warnings: [] };
  onStage?.('Carregando base local...');
  // 1. Carrega bairros/localidades e pontos já existentes (100% idempotente)
  const existingNeighborhoods = await prisma.neighborhood.findMany();
  const neighborhoodByNorm = new Map<string, { id: string; name: string; city: string; centerLat: number | null; centerLng: number | null }>();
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
      if (item.normName === norm && haversineMeters(item.lat, item.lng, lat, lng) < 160) return true;
    }
    return false;
  };

  let importedNeighborhoods = 0;
  let importedStreets = 0;
  let importedPois = 0;
  let importedGeoNames = 0;
  let importedWikidata = 0;
  let skippedExisting = 0;
  let totalProcessed = 0;

  const ensureNeighborhood = async (rawName: string, lat: number, lng: number, explicitCity?: string) => {
    const cleanName = String(rawName || '').trim().slice(0, 95);
    const norm = normalizeKey(cleanName);
    const resolvedCity = (explicitCity || inferCityByCoords(lat, lng)).slice(0, 48);

    let nb = neighborhoodByNorm.get(norm);
    if (!nb) {
      nb = await prisma.neighborhood.create({
        data: {
          name: cleanName,
          city: resolvedCity,
          centerLat: lat,
          centerLng: lng
        }
      });
      neighborhoodByNorm.set(norm, nb);
      importedNeighborhoods++;
    } else if (!nb.centerLat || !nb.centerLng) {
      nb = await prisma.neighborhood.update({
        where: { id: nb.id },
        data: { centerLat: lat, centerLng: lng }
      });
      neighborhoodByNorm.set(norm, nb);
    }
    return nb;
  };

  let defaultNeighborhood = await ensureNeighborhood('Bissau Centro', 11.8636, -15.5977, 'Bissau');

  const findNearestNeighborhood = async (lat: number, lng: number, tagSuburb?: string) => {
    if (tagSuburb) {
      const byTag = neighborhoodByNorm.get(normalizeKey(tagSuburb));
      if (byTag) return byTag;
    }
    let best = defaultNeighborhood;
    let bestDist = Infinity;
    for (const nb of neighborhoodByNorm.values()) {
      if (nb.centerLat == null || nb.centerLng == null) continue;
      const d = haversineMeters(lat, lng, nb.centerLat, nb.centerLng);
      if (d < bestDist) {
        bestDist = d;
        best = nb;
      }
    }
    if (bestDist <= 12000) return best;

    const regionalCity = inferCityByCoords(lat, lng);
    return ensureNeighborhood(regionalCity, lat, lng, regionalCity);
  };

  // ============================================================================
  // FONTE 1: OPENSTREETMAP NACIONAL EM 4 BLOCOS REGIONAIS
  // ============================================================================
  const osmElements = await fetchAllOsmRegionalElements();

  if (osmElements.length > 0) {
    totalProcessed += osmElements.length;

    const getCoords = (el: any): { lat: number; lng: number } | null => {
      const lat = Number(el?.lat ?? el?.center?.lat);
      const lng = Number(el?.lon ?? el?.center?.lon);
      if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return null;
      return { lat, lng };
    };

    // 1A. Bairros, Cidades, Vilas e Tabancas
    for (const el of osmElements) {
      const tags = el?.tags || {};
      if (!tags.place || !tags.name) continue;
      const coords = getCoords(el);
      if (!coords) continue;

      const rawName = String(tags.name).trim().slice(0, 95);
      const norm = normalizeKey(rawName);
      if (!norm) continue;

      const nb = await ensureNeighborhood(rawName, coords.lat, coords.lng);
      if (!isDuplicatePlace(rawName, nb.id, coords.lat, coords.lng)) {
        const shortCode = encodeShortPlusCode(coords.lat, coords.lng);
        const placeLabel =
          tags.place === 'city' || tags.place === 'town' ? 'Cidade / Setor' :
          tags.place === 'village' || tags.place === 'hamlet' ? 'Tabanca / Povoação' : 'Bairro';

        await prisma.customPlace.create({
          data: {
            neighborhoodId: nb.id,
            name: rawName,
            popularName: `${placeLabel} ${rawName}`,
            referenceNotes: `${placeLabel} (${nb.city}) • Plus Code ${shortCode}`,
            latitude: Number(coords.lat.toFixed(6)),
            longitude: Number(coords.lng.toFixed(6)),
            searchKeywords: [rawName.toLowerCase(), nb.city.toLowerCase(), placeLabel.toLowerCase(), 'guine-bissau', shortCode.toLowerCase()]
          }
        });
        existingPlaceIndex.push({ normName: norm, neighborhoodId: nb.id, lat: coords.lat, lng: coords.lng });
      }
    }

    // 1B. Ruas e Avenidas agrupadas por nome + região
    const streetsByKey = new Map<string, { name: string; lats: number[]; lngs: number[]; suburb?: string }>();
    for (const el of osmElements) {
      const tags = el?.tags || {};
      if (!tags.highway || tags.highway === 'bus_stop' || !tags.name) continue;
      const coords = getCoords(el);
      if (!coords) continue;

      const rawName = String(tags.name).trim().slice(0, 145);
      const norm = normalizeKey(rawName);
      if (!norm || norm.length < 3) continue;

      const cityBucket = inferCityByCoords(coords.lat, coords.lng);
      const bucketKey = `${norm}__${normalizeKey(cityBucket)}`;

      const entry = streetsByKey.get(bucketKey) || {
        name: rawName,
        lats: [] as number[],
        lngs: [] as number[],
        suburb: tags['addr:suburb'] || tags['addr:neighbourhood']
      };
      entry.lats.push(coords.lat);
      entry.lngs.push(coords.lng);
      streetsByKey.set(bucketKey, entry);
    }

    for (const [, st] of streetsByKey.entries()) {
      const avgLat = st.lats.reduce((a, b) => a + b, 0) / st.lats.length;
      const avgLng = st.lngs.reduce((a, b) => a + b, 0) / st.lngs.length;
      const nb = await findNearestNeighborhood(avgLat, avgLng, st.suburb);
      const norm = normalizeKey(st.name);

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
          referenceNotes: `Via mapeada (${nb.name}, ${nb.city}) • Plus Code ${shortCode}`,
          latitude: Number(avgLat.toFixed(6)),
          longitude: Number(avgLng.toFixed(6)),
          searchKeywords: [st.name.toLowerCase(), nb.name.toLowerCase(), nb.city.toLowerCase(), 'rua', 'avenida', shortCode.toLowerCase()]
        }
      });
      existingPlaceIndex.push({ normName: norm, neighborhoodId: nb.id, lat: avgLat, lng: avgLng });
      importedStreets++;
    }

    // 1C. Pontos de Referência (Escolas, Hospitais, Mercados, Paragens, Portos, etc.)
    for (const el of osmElements) {
      const tags = el?.tags || {};
      if ((tags.highway && tags.highway !== 'bus_stop') || tags.place || !tags.name) continue;
      const coords = getCoords(el);
      if (!coords) continue;

      const rawName = String(tags.name).trim().slice(0, 145);
      const norm = normalizeKey(rawName);
      if (!norm || norm.length < 2) continue;

      const nb = await findNearestNeighborhood(coords.lat, coords.lng, tags['addr:suburb'] || tags['addr:neighbourhood']);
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
          referenceNotes: `${categoryLabel}${streetHint} (${nb.city}) • Plus Code ${shortCode}`,
          latitude: Number(coords.lat.toFixed(6)),
          longitude: Number(coords.lng.toFixed(6)),
          searchKeywords: [rawName.toLowerCase(), nb.name.toLowerCase(), nb.city.toLowerCase(), categoryLabel.toLowerCase(), shortCode.toLowerCase()]
        }
      });
      existingPlaceIndex.push({ normName: norm, neighborhoodId: nb.id, lat: coords.lat, lng: coords.lng });
      importedPois++;
    }
  }

  // ============================================================================
  // FONTE 2: GEONAMES OFFICIAL GAZETTEER (GUINÉ-BISSAU - GW.ZIP)
  // ============================================================================
  try {
    const zipBuf = await httpRequestBuffer(GEONAMES_GW_ZIP_URL, { timeoutMs: 45000 });
    const tsvText = extractFirstTxtFromZip(zipBuf);
    const lines = tsvText.split(/\r?\n/);

    for (const line of lines) {
      if (!line.trim()) continue;
      const cols = line.split('\t');
      if (cols.length < 11) continue;

      totalProcessed++;
      const rawName = String(cols[1] || '').trim().slice(0, 145);
      const altNames = String(cols[3] || '').trim();
      const lat = parseFloat(cols[4]);
      const lng = parseFloat(cols[5]);
      const featureClass = String(cols[6] || '').trim();
      const featureCode = String(cols[7] || '').trim();
      const admin1 = String(cols[10] || '').trim();

      if (!['P', 'S', 'L', 'T'].includes(featureClass)) continue;
      if (!rawName || rawName.length < 2 || isNaN(lat) || isNaN(lng)) continue;

      const regionCity = GEONAMES_ADMIN1_MAP[admin1] || inferCityByCoords(lat, lng);
      const nb = featureClass === 'P'
        ? await ensureNeighborhood(rawName, lat, lng, regionCity)
        : await findNearestNeighborhood(lat, lng, regionCity);

      const norm = normalizeKey(rawName);
      if (isDuplicatePlace(rawName, nb.id, lat, lng)) {
        skippedExisting++;
        continue;
      }

      const firstAlt = altNames
        .split(',')
        .map((s) => s.trim())
        .find((s) => s && normalizeKey(s) !== norm && s.length <= 90) || null;

      const typeDesc =
        featureClass === 'P' ? `Localidade / Tabanca (${regionCity})` :
        featureCode.includes('AIR') ? `Aeroporto / Pista (${regionCity})` :
        featureCode.includes('PRT') ? `Porto / Cais (${regionCity})` :
        featureCode.includes('ISL') ? `Ilha (${regionCity})` :
        featureCode.includes('BCH') ? `Praia (${regionCity})` :
        `Ponto Geográfico (${regionCity})`;

      const shortCode = encodeShortPlusCode(lat, lng);
      await prisma.customPlace.create({
        data: {
          neighborhoodId: nb.id,
          name: rawName,
          popularName: firstAlt,
          referenceNotes: `${typeDesc} • Plus Code ${shortCode}`,
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lng.toFixed(6)),
          searchKeywords: [
            rawName.toLowerCase(),
            ...(firstAlt ? [firstAlt.toLowerCase()] : []),
            nb.name.toLowerCase(),
            regionCity.toLowerCase(),
            shortCode.toLowerCase()
          ]
        }
      });
      existingPlaceIndex.push({ normName: norm, neighborhoodId: nb.id, lat, lng });
      importedGeoNames++;
    }
  } catch (geoErr: any) {
    console.warn(`⚠️ [GEONAMES_WARN] Não foi possível sincronizar GW.zip: ${geoErr?.message || geoErr}`);
  }

  // ============================================================================
  // FONTE 3: WIKIDATA OPEN KNOWLEDGE GRAPH (ENTIDADES DA GUINÉ-BISSAU)
  // ============================================================================
  try {
    const sparql = `
SELECT DISTINCT ?item ?itemLabel ?itemDescription ?coord WHERE {
  ?item wdt:P17 wd:Q1007;
        wdt:P625 ?coord.
  SERVICE wikibase:label { bd:serviceParam wikibase:language "pt,en,fr". }
} LIMIT 1500
`;
    const wdUrl = `${WIKIDATA_SPARQL_URL}?format=json&query=${encodeURIComponent(sparql)}`;
    const wdBuf = await httpRequestBuffer(wdUrl, {
      headers: { Accept: 'application/sparql-results+json' },
      timeoutMs: 45000
    });
    const wdJson = JSON.parse(wdBuf.toString('utf8'));
    const bindings = wdJson?.results?.bindings || [];

    for (const row of bindings) {
      totalProcessed++;
      const label = String(row?.itemLabel?.value || '').trim().slice(0, 145);
      const desc = String(row?.itemDescription?.value || '').trim().slice(0, 120);
      const coordStr = String(row?.coord?.value || '');

      if (!label || /^Q\d+$/.test(label)) continue;
      const match = coordStr.match(/Point\(([-\d.]+)\s+([-\d.]+)\)/i);
      if (!match) continue;

      const lng = parseFloat(match[1]);
      const lat = parseFloat(match[2]);
      if (isNaN(lat) || isNaN(lng)) continue;

      const nb = await findNearestNeighborhood(lat, lng);
      const norm = normalizeKey(label);
      if (isDuplicatePlace(label, nb.id, lat, lng)) {
        skippedExisting++;
        continue;
      }

      const shortCode = encodeShortPlusCode(lat, lng);
      const notePrefix = desc ? `${desc} (${nb.city})` : `Referência Oficial (${nb.city})`;

      await prisma.customPlace.create({
        data: {
          neighborhoodId: nb.id,
          name: label,
          popularName: null,
          referenceNotes: `${notePrefix} • Plus Code ${shortCode}`,
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lng.toFixed(6)),
          searchKeywords: [label.toLowerCase(), nb.name.toLowerCase(), nb.city.toLowerCase(), shortCode.toLowerCase()]
        }
      });
      existingPlaceIndex.push({ normName: norm, neighborhoodId: nb.id, lat, lng });
      importedWikidata++;
    }
  } catch (wdErr: any) {
    lastGeoSyncMeta.warnings.push(`Wikidata: ${wdErr?.message || wdErr}`);
    console.warn(`⚠️ [WIKIDATA_WARN] Não foi possível sincronizar Wikidata: ${wdErr?.message || wdErr}`);
  }

  activeGeoStageCallback = null;
  return {
    success: true,
    importedNeighborhoods,
    importedStreets,
    importedPois,
    importedGeoNames,
    importedWikidata,
    skippedExisting,
    totalProcessed,
    succeededBlocks: [...lastGeoSyncMeta.succeededBlocks],
    failedBlocks: [...lastGeoSyncMeta.failedBlocks],
    warnings: [...lastGeoSyncMeta.warnings]
  };
}

