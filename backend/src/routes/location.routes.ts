import { Router, Request, Response } from 'express';
import { authenticate, authorizeRole } from '../middlewares/authMiddleware';
import { prisma } from '../config/prisma';
import { decodePlusCode, encodeShortPlusCode } from '../utils/plusCode';
import { importBissauFromOsm } from '../services/bissauOsmImportService';

const router = Router();

let landmarksCache: { expiresAt: number; items: any[] } = { expiresAt: 0, items: [] };

const normalizeSearchText = (value: string): string =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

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

// 🟢 2. LISTAR TODOS OS PONTOS (PAINEL DE ADMINISTRAÇÃO & CACHE DO APP)
router.get('/landmarks', async (req: Request, res: Response) => {
  try {
    const includeInactive = String(req.query.all || '') === 'true';
    const places = await prisma.customPlace.findMany({
      where: includeInactive ? undefined : { isActive: true },
      include: { neighborhood: true },
      orderBy: { createdAt: 'desc' }
    });

    const formattedResults = places.map((p: any) => {
      const neighborhoodName = p.neighborhood?.name || '';
      const plusCode = encodeShortPlusCode(Number(p.latitude), Number(p.longitude));
      return {
        id: p.id,
        name: p.name,
        popularName: p.popularName,
        neighborhood: neighborhoodName,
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
        createdAt: p.createdAt
      };
    });

    return res.json(formattedResults);
  } catch (error) {
    console.error('❌ Erro ao listar pontos:', error);
    return res.status(500).json({ error: 'Erro interno ao consultar pontos.' });
  }
});

// 🟢 3. BUSCA HÍBRIDA INTELIGENTE (RUAS, BAIRROS, POIS, PLUS CODES E TOLERÂNCIA A ACENTOS)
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

    const now = Date.now();
    if (now > landmarksCache.expiresAt || landmarksCache.items.length === 0) {
      const allPlaces = await prisma.customPlace.findMany({
        where: { isActive: true },
        include: { neighborhood: true },
        take: 15000
      });
      landmarksCache = {
        expiresAt: now + 60_000,
        items: allPlaces.map((p: any) => {
          const neighborhoodName = p.neighborhood?.name || '';
          const plusCode = encodeShortPlusCode(Number(p.latitude), Number(p.longitude));
          const keywords = Array.isArray(p.searchKeywords) ? p.searchKeywords.join(' ') : '';
          return {
            formatted: {
              id: p.id,
              name: p.name,
              popularName: p.popularName,
              neighborhood: neighborhoodName,
              referenceNotes: p.referenceNotes,
              plusCode,
              title: p.name,
              subtitle: `${neighborhoodName}${p.referenceNotes ? ` • ${p.referenceNotes}` : ''}`,
              displayText: p.popularName
                ? `${p.name} (${p.popularName}) - ${neighborhoodName}`
                : `${p.name}${neighborhoodName ? ` - ${neighborhoodName}` : ''}`,
              latitude: p.latitude,
              longitude: p.longitude
            },
            normName: normalizeSearchText(p.name),
            normPopular: normalizeSearchText(p.popularName || ''),
            normNeighborhood: normalizeSearchText(neighborhoodName),
            normFull: normalizeSearchText(`${p.name} ${p.popularName || ''} ${neighborhoodName} ${p.referenceNotes || ''} ${plusCode} ${keywords}`)
          };
        })
      };
    }

    const tokens = normQuery.split(/\s+/).filter(Boolean);
    const matched = landmarksCache.items
      .filter((item) => tokens.every((tk) => item.normFull.includes(tk)))
      .sort((a, b) => {
        const aStarts = a.normName.startsWith(normQuery) || a.normPopular.startsWith(normQuery) ? 0 : 1;
        const bStarts = b.normName.startsWith(normQuery) || b.normPopular.startsWith(normQuery) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        const aExact = a.normName.includes(normQuery) || a.normNeighborhood.includes(normQuery) ? 0 : 1;
        const bExact = b.normName.includes(normQuery) || b.normNeighborhood.includes(normQuery) ? 0 : 1;
        return aExact - bExact;
      })
      .slice(0, 40)
      .map((item) => item.formatted);

    return res.json([...plusResults, ...matched].slice(0, 40));
  } catch (error) {
    console.error('❌ Erro na busca de locais:', error);
    return res.status(500).json({ error: 'Erro na consulta de locais.' });
  }
});

// 🟢 4. IMPORTAÇÃO OFICIAL OPENSTREETMAP (RUAS, BAIRROS E POIS DE BISSAU)
router.post('/landmarks/import-osm', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'ADMIN']), async (_req: Request, res: Response) => {
  try {
    const summary = await importBissauFromOsm();
    landmarksCache.expiresAt = 0;
    return res.json(summary);
  } catch (error: any) {
    console.error('❌ Erro ao sincronizar OpenStreetMap de Bissau:', error);
    return res.status(500).json({ error: error?.message || 'Erro ao importar dados do OpenStreetMap.' });
  }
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

      // Agrupa pontos num raio aproximado de 55 metros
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
