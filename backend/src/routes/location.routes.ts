import { Router, Request, Response } from 'express';
import { authenticate, authorizeRole } from '../middlewares/authMiddleware';
import { prisma } from '../config/prisma';
import { decodePlusCode, encodeShortPlusCode } from '../utils/plusCode';
import { importBissauFromOsm } from '../services/bissauOsmImportService';

const router = Router();

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutos em RAM (invalidado na hora em qualquer edição)
let landmarksCache: { expiresAt: number; items: any[]; listFormatted: any[] } = {
  expiresAt: 0,
  items: [],
  listFormatted: []
};

const normalizeSearchText = (value: string): string =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

async function ensureLandmarksMemoryCache() {
  const now = Date.now();
  if (now < landmarksCache.expiresAt && landmarksCache.items.length > 0) {
    return landmarksCache;
  }

  const allPlaces = await prisma.customPlace.findMany({
    where: { isActive: true },
    include: { neighborhood: true },
    orderBy: { createdAt: 'desc' },
    take: 20000
  });

  const listFormatted: any[] = [];
  const searchItems: any[] = [];

  for (const p of allPlaces as any[]) {
    const neighborhoodName = p.neighborhood?.name || '';
    const cityName = p.neighborhood?.city || '';
    const plusCode = encodeShortPlusCode(Number(p.latitude), Number(p.longitude));
    const keywords = Array.isArray(p.searchKeywords) ? p.searchKeywords.join(' ') : '';

    const formattedItem = {
      id: p.id,
      name: p.name,
      popularName: p.popularName,
      neighborhood: neighborhoodName,
      city: cityName,
      referenceNotes: p.referenceNotes,
      plusCode,
      title: p.name,
      subtitle: `${neighborhoodName}${p.referenceNotes ? ` • ${p.referenceNotes}` : ''}`,
      displayText: p.popularName
        ? `${p.name} (${p.popularName})${neighborhoodName ? ` - ${neighborhoodName}` : ''}`
        : `${p.name}${neighborhoodName ? ` - ${neighborhoodName}` : ''}`,
      latitude: p.latitude,
      longitude: p.longitude,
      isActive: p.isActive,
      createdAt: p.createdAt,
      isManual: Boolean(p.createdById)
    };

    listFormatted.push(formattedItem);

    const normName = normalizeSearchText(p.name);
    const normPopular = normalizeSearchText(p.popularName || '');
    const normNeighborhood = normalizeSearchText(neighborhoodName);
    const isBissau =
      normalizeSearchText(cityName) === 'bissau' ||
      normNeighborhood.includes('bissau') ||
      (Number(p.latitude) >= 11.78 && Number(p.latitude) <= 11.96 && Number(p.longitude) >= -15.69 && Number(p.longitude) <= -15.51);

    searchItems.push({
      formatted: formattedItem,
      normName,
      normPopular,
      normNeighborhood,
      isBissau,
      normFull: normalizeSearchText(`${p.name} ${p.popularName || ''} ${neighborhoodName} ${cityName} ${p.referenceNotes || ''} ${plusCode} ${keywords}`)
    });
  }

  landmarksCache = {
    expiresAt: now + CACHE_TTL_MS,
    items: searchItems,
    listFormatted
  };

  return landmarksCache;
}

// 🟢 1. CADASTRAR PONTO DE REFERÊNCIA
router.post('/landmarks', authenticate, async (req: Request, res: Response) => {
  try {
    const { neighborhoodName, name, popularName, referenceNotes, latitude, longitude, createdById } = req.body;

    if (!neighborhoodName || !name || latitude === undefined || longitude === undefined) {
      return res.status(400).json({ error: 'Bairro, Nome do Local, Latitude e Longitude são obrigatórios.' });
    }

    const parsedLat = parseFloat(latitude);
    const parsedLng = parseFloat(longitude);
    const shortCode = encodeShortPlusCode(parsedLat, parsedLng);

    let neighborhood = await prisma.neighborhood.findUnique({
      where: { name: neighborhoodName.trim() }
    });

    if (!neighborhood) {
      neighborhood = await prisma.neighborhood.create({
        data: {
          name: neighborhoodName.trim(),
          centerLat: parsedLat,
          centerLng: parsedLng
        }
      });
    }

    const terms = [
      name.toLowerCase(),
      popularName ? popularName.toLowerCase() : '',
      neighborhoodName.toLowerCase(),
      shortCode.toLowerCase()
    ].filter(Boolean);

    const place = await prisma.customPlace.create({
      data: {
        neighborhoodId: neighborhood.id,
        name: name.trim(),
        popularName: popularName ? popularName.trim() : null,
        referenceNotes: referenceNotes ? referenceNotes.trim() : `Plus Code ${shortCode}`,
        latitude: parsedLat,
        longitude: parsedLng,
        searchKeywords: terms,
        createdById: createdById || null
      },
      include: { neighborhood: true }
    });

    landmarksCache.expiresAt = 0;
    return res.status(201).json({ success: true, place, plusCode: shortCode });
  } catch (error) {
    console.error('❌ Erro ao cadastrar ponto:', error);
    return res.status(500).json({ error: 'Erro interno ao salvar local.' });
  }
});

// 🟢 2. LISTAR PONTOS (COMPLETO PARA ADMIN / LEVE COM ?limit= PARA O APP)
router.get('/landmarks', async (req: Request, res: Response) => {
  try {
    const includeInactive = String(req.query.all || '') === 'true';
    const rawLimit = Number(req.query.limit || 0);

    if (includeInactive) {
      const places = await prisma.customPlace.findMany({
        include: { neighborhood: true },
        orderBy: { createdAt: 'desc' }
      });
      return res.json(
        places.map((p: any) => ({
          id: p.id,
          name: p.name,
          popularName: p.popularName,
          neighborhood: p.neighborhood?.name || '',
          referenceNotes: p.referenceNotes,
          plusCode: encodeShortPlusCode(Number(p.latitude), Number(p.longitude)),
          latitude: p.latitude,
          longitude: p.longitude,
          isActive: p.isActive,
          createdAt: p.createdAt
        }))
      );
    }

    const cache = await ensureLandmarksMemoryCache();

    // Quando o app mobile pede ?limit=350, devolve apenas os principais pontos de Bissau (resposta < 60KB)
    if (rawLimit > 0) {
      const prioritized = [...cache.items]
        .sort((a, b) => {
          if (a.formatted.isManual !== b.formatted.isManual) return a.formatted.isManual ? -1 : 1;
          if (a.isBissau !== b.isBissau) return a.isBissau ? -1 : 1;
          return 0;
        })
        .slice(0, Math.min(rawLimit, 1000))
        .map((x) => x.formatted);

      return res.json(prioritized);
    }

    return res.json(cache.listFormatted);
  } catch (error) {
    console.error('❌ Erro ao listar pontos:', error);
    return res.status(500).json({ error: 'Erro interno ao consultar pontos.' });
  }
});

// 🟢 3. BUSCA HÍBRIDA INSTANTÂNEA EM RAM (< 5ms PARA 7.600+ LOCAIS)
router.get('/landmarks/search', async (req: Request, res: Response) => {
  try {
    const rawQuery = String(req.query.q || '').trim();
    const normQuery = normalizeSearchText(rawQuery);

    if (!normQuery || normQuery.length < 2) {
      return res.json([]);
    }

    const decodedPlus = decodePlusCode(rawQuery);
    const plusResults: any[] = decodedPlus
      ? [
          {
            id: `pluscode_${decodedPlus.fullCode}`,
            name: `Plus Code ${decodedPlus.shortCode}`,
            popularName: decodedPlus.fullCode,
            neighborhood: 'Bissau',
            referenceNotes: 'Localização Exata (Casa / Portão)',
            plusCode: decodedPlus.shortCode,
            title: `Plus Code ${decodedPlus.shortCode} (Localização Exata)`,
            subtitle: `Código completo: ${decodedPlus.fullCode} • Precisão de 3m`,
            displayText: `Plus Code ${decodedPlus.shortCode} - Localização Exata (Bissau)`,
            latitude: decodedPlus.latitude,
            longitude: decodedPlus.longitude
          }
        ]
      : [];

    const cache = await ensureLandmarksMemoryCache();
    const tokens = normQuery.split(/\s+/).filter(Boolean);

    const scoredMatches: Array<{ score: number; item: any }> = [];
    for (const entry of cache.items) {
      let allMatch = true;
      for (let i = 0; i < tokens.length; i++) {
        if (!entry.normFull.includes(tokens[i])) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;

      let score = 10;
      if (entry.normName === normQuery || entry.normPopular === normQuery) score = 0;
      else if (entry.normName.startsWith(normQuery) || entry.normPopular.startsWith(normQuery)) score = 1;
      else if (entry.normNeighborhood.startsWith(normQuery)) score = 2;
      else if (entry.normName.includes(normQuery) || entry.normPopular.includes(normQuery)) score = 3;
      else if (entry.normNeighborhood.includes(normQuery)) score = 4;

      if (!entry.isBissau) score += 2;
      scoredMatches.push({ score, item: entry.formatted });
    }

    scoredMatches.sort((a, b) => a.score - b.score);
    const topMatches = scoredMatches.slice(0, 25).map((s) => s.item);

    return res.json([...plusResults, ...topMatches].slice(0, 25));
  } catch (error) {
    console.error('❌ Erro na busca de locais:', error);
    return res.status(500).json({ error: 'Erro na consulta de locais.' });
  }
});

// 🟢 4. IMPORTAÇÃO OFICIAL NACIONAL EM SEGUNDO PLANO (SEM TIMEOUT HTTP)
const geoSyncJob: {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  stage: string;
  summary: any | null;
  error: string | null;
} = {
  running: false,
  startedAt: null,
  finishedAt: null,
  stage: '',
  summary: null,
  error: null
};

router.get('/landmarks/import-osm/status', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'ADMIN']), (_req: Request, res: Response) => {
  return res.json(geoSyncJob);
});

router.post('/landmarks/import-osm', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'ADMIN']), async (_req: Request, res: Response) => {
  if (geoSyncJob.running) {
    return res.status(202).json({ accepted: true, alreadyRunning: true, job: geoSyncJob });
  }

  geoSyncJob.running = true;
  geoSyncJob.startedAt = new Date().toISOString();
  geoSyncJob.finishedAt = null;
  geoSyncJob.stage = 'Iniciando sincronização...';
  geoSyncJob.summary = null;
  geoSyncJob.error = null;

  void (async () => {
    try {
      const summary = await importBissauFromOsm((stage) => {
        geoSyncJob.stage = stage;
      });
      landmarksCache.expiresAt = 0;
      geoSyncJob.summary = summary;
      geoSyncJob.stage = 'Concluído';
    } catch (error: any) {
      console.error('❌ Erro ao sincronizar base geográfica:', error);
      geoSyncJob.error = error?.message || 'Erro ao importar dados geográficos.';
      geoSyncJob.stage = 'Erro';
    } finally {
      geoSyncJob.running = false;
      geoSyncJob.finishedAt = new Date().toISOString();
    }
  })();

  return res.status(202).json({ accepted: true, started: true, job: geoSyncJob });
});

// 🟢 5. SUGESTÕES INTELIGENTES A PARTIR DE CORRIDAS REALIZADAS (CROWDSOURCING)
router.get('/landmarks/suggestions', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'ADMIN']), async (_req: Request, res: Response) => {
  try {
    const [existingPlaces, neighborhoods, recentRides] = await Promise.all([
      prisma.customPlace.findMany({
        where: { isActive: true },
        select: { latitude: true, longitude: true, name: true }
      }),
      prisma.neighborhood.findMany({
        select: { name: true, centerLat: true, centerLng: true }
      }),
      prisma.ride.findMany({
        where: {
          status: { in: ['COMPLETED', 'IN_PROGRESS', 'ACCEPTED'] }
        },
        select: {
          originAddress: true,
          originLat: true,
          originLng: true,
          destinationAddress: true,
          destinationLat: true,
          destinationLng: true,
          referencePoint: true
        },
        orderBy: { createdAt: 'desc' },
        take: 1500
      })
    ]);

    const isNearExisting = (lat: number, lng: number): boolean => {
      for (const p of existingPlaces) {
        const dLat = (p.latitude - lat) * 111320;
        const dLng = (p.longitude - lng) * 108900;
        if (Math.hypot(dLat, dLng) < 65) return true;
      }
      return false;
    };

    const guessNeighborhood = (lat: number, lng: number): string => {
      let best = 'Bissau Centro';
      let bestDist = Infinity;
      for (const nb of neighborhoods) {
        if (nb.centerLat == null || nb.centerLng == null) continue;
        const d = Math.hypot((nb.centerLat - lat) * 111320, (nb.centerLng - lng) * 108900);
        if (d < bestDist) {
          bestDist = d;
          best = nb.name;
        }
      }
      return best;
    };

    const clusters = new Map<string, {
      key: string;
      label: string;
      referenceNotes: string;
      latSum: number;
      lngSum: number;
      count: number;
    }>();

    const addCandidate = (lat: number, lng: number, rawLabel: string, refNote?: string | null) => {
      if (!lat || !lng || isNaN(lat) || isNaN(lng)) return;
      if (lat < 11.7 || lat > 12.1 || lng < -15.8 || lng > -15.4) return;
      if (isNearExisting(lat, lng)) return;

      const cleanLabel = String(rawLabel || '').trim();
      const cleanRef = String(refNote || '').trim();
      if (!cleanLabel && !cleanRef) return;

      const gridKey = `${Math.round(lat * 2000)}_${Math.round(lng * 2000)}`;
      const existing = clusters.get(gridKey);
      if (existing) {
        existing.latSum += lat;
        existing.lngSum += lng;
        existing.count += 1;
        if (cleanRef && existing.referenceNotes.length < 120 && !existing.referenceNotes.includes(cleanRef)) {
          existing.referenceNotes = existing.referenceNotes ? `${existing.referenceNotes} | ${cleanRef}` : cleanRef;
        }
      } else {
        clusters.set(gridKey, {
          key: gridKey,
          label: (cleanRef || cleanLabel).slice(0, 120),
          referenceNotes: cleanRef && cleanLabel && cleanRef !== cleanLabel ? cleanLabel.slice(0, 140) : '',
          latSum: lat,
          lngSum: lng,
          count: 1
        });
      }
    };

    for (const r of recentRides) {
      addCandidate(r.originLat, r.originLng, r.originAddress, r.referencePoint);
      addCandidate(r.destinationLat, r.destinationLng, r.destinationAddress, null);
    }

    const suggestions = Array.from(clusters.values())
      .filter((c) => c.count >= 2 || c.referenceNotes.length > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 40)
      .map((c) => {
        const latitude = Number((c.latSum / c.count).toFixed(6));
        const longitude = Number((c.lngSum / c.count).toFixed(6));
        return {
          id: c.key,
          suggestedName: c.label,
          neighborhoodName: guessNeighborhood(latitude, longitude),
          referenceNotes: c.referenceNotes,
          latitude,
          longitude,
          plusCode: encodeShortPlusCode(latitude, longitude),
          usageCount: c.count
        };
      });

    return res.json(suggestions);
  } catch (error) {
    console.error('❌ Erro ao gerar sugestões de locais:', error);
    return res.status(500).json({ error: 'Erro ao analisar sugestões das corridas.' });
  }
});

// 🟢 6. ATUALIZAR PONTO DE REFERÊNCIA
router.put('/landmarks/:id', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'ADMIN']), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const { neighborhoodName, name, popularName, referenceNotes, latitude, longitude } = req.body;
    const parsedLat = parseFloat(latitude);
    const parsedLng = parseFloat(longitude);
    const shortCode = encodeShortPlusCode(parsedLat, parsedLng);

    let neighborhood = await prisma.neighborhood.findUnique({
      where: { name: neighborhoodName.trim() }
    });

    if (!neighborhood) {
      neighborhood = await prisma.neighborhood.create({
        data: {
          name: neighborhoodName.trim(),
          centerLat: parsedLat,
          centerLng: parsedLng
        }
      });
    }

    const updatedPlace = await prisma.customPlace.update({
      where: { id },
      data: {
        neighborhoodId: neighborhood.id,
        name: name.trim(),
        popularName: popularName ? popularName.trim() : null,
        referenceNotes: referenceNotes ? referenceNotes.trim() : null,
        latitude: parsedLat,
        longitude: parsedLng,
        searchKeywords: [
          name.toLowerCase(),
          popularName ? popularName.toLowerCase() : '',
          neighborhoodName.toLowerCase(),
          shortCode.toLowerCase()
        ].filter(Boolean)
      }
    });

    landmarksCache.expiresAt = 0;
    return res.json({ success: true, place: updatedPlace, plusCode: shortCode });
  } catch (error) {
    console.error('❌ Erro ao atualizar ponto:', error);
    return res.status(500).json({ error: 'Erro ao atualizar ponto.' });
  }
});

// 🟢 7. REMOVER PONTO DE REFERÊNCIA
router.delete('/landmarks/:id', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'ADMIN']), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    await prisma.customPlace.delete({ where: { id } });
    landmarksCache.expiresAt = 0;
    return res.json({ success: true, message: 'Ponto removido com sucesso.' });
  } catch (error) {
    console.error('❌ Erro ao apagar ponto:', error);
    return res.status(500).json({ error: 'Erro ao apagar ponto de referência.' });
  }
});

export default router;
