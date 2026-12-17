import { Request, Response } from 'express';
import { prisma } from '../config/prisma';

export type InboxUserType = 'DRIVER' | 'PASSENGER';

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const ALLOWED_CATEGORIES = new Set([
  'AVISO',
  'OPERACAO',
  'INCENTIVO',
  'FINANCEIRO',
  'PROMOCAO',
  'ATUALIZACAO',
]);

export function resolveBroadcastCategory(rawCategory?: unknown, title = '', body = ''): string {
  const normalized = String(rawCategory || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

  if (ALLOWED_CATEGORIES.has(normalized)) {
    return normalized;
  }

  const haystack = `${title} ${body}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/(bonus|incentivo|ganhe|meta|missao|recompensa)/.test(haystack)) return 'INCENTIVO';
  if (/(saldo|recarreg|carteira|pagamento|repasse|comissao|orange|telecel|mtn)/.test(haystack)) return 'FINANCEIRO';
  if (/(alta procura|demanda|aeroporto|praca|bandim|online|corrida)/.test(haystack)) return 'OPERACAO';
  if (/(promo|desconto|cupom|oferta|viaje)/.test(haystack)) return 'PROMOCAO';
  if (/(atualiz|versao|novidade|recurso|melhoria)/.test(haystack)) return 'ATUALIZACAO';

  return 'AVISO';
}

export async function saveBroadcastRecord(params: {
  title: string;
  body: string;
  category?: unknown;
  targetGroup: string;
  driverIds?: string[];
  passengerIds?: string[];
  pushDevices: number;
  adminId?: string | null;
  adminName?: string | null;
}) {
  const uniqueDrivers = Array.from(new Set((params.driverIds || []).filter((id) => UUID_REGEX.test(id))));
  const uniquePassengers = Array.from(new Set((params.passengerIds || []).filter((id) => UUID_REGEX.test(id))));
  const safeAdminId = params.adminId && UUID_REGEX.test(params.adminId) ? params.adminId : null;
  const category = resolveBroadcastCategory(params.category, params.title, params.body);

  const message = await prisma.broadcastMessage.create({
    data: {
      title: params.title.slice(0, 120),
      body: params.body,
      category,
      targetGroup: params.targetGroup.slice(0, 40),
      audienceCount: uniqueDrivers.length + uniquePassengers.length,
      pushDevices: params.pushDevices,
      sentByAdminId: safeAdminId,
      sentByName: params.adminName ? String(params.adminName).slice(0, 120) : null,
    },
  });

  const rows: Array<{ messageId: string; userType: InboxUserType; userId: string }> = [];
  for (const id of uniqueDrivers) {
    rows.push({ messageId: message.id, userType: 'DRIVER', userId: id });
  }
  for (const id of uniquePassengers) {
    rows.push({ messageId: message.id, userType: 'PASSENGER', userId: id });
  }

  const chunkSize = 500;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    await prisma.broadcastRecipient.createMany({
      data: chunk,
      skipDuplicates: true,
    });
  }

  return message;
}

export async function listBroadcastHistory(_req: Request, res: Response): Promise<Response> {
  try {
    const messages = await prisma.broadcastMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    if (messages.length === 0) {
      return res.json({ success: true, items: [] });
    }

    const ids = messages.map((m) => m.id);
    const readGroups = await prisma.broadcastRecipient.groupBy({
      by: ['messageId'],
      where: {
        messageId: { in: ids },
        readAt: { not: null },
      },
      _count: { _all: true },
    });

    const readMap = new Map<string, number>();
    for (const row of readGroups) {
      readMap.set(row.messageId, row._count._all);
    }

    const items = messages.map((m) => ({
      id: m.id,
      title: m.title,
      body: m.body,
      category: m.category,
      targetGroup: m.targetGroup,
      audienceCount: m.audienceCount,
      pushDevices: m.pushDevices,
      readCount: readMap.get(m.id) || 0,
      sentByName: m.sentByName,
      createdAt: m.createdAt,
    }));

    return res.json({ success: true, items });
  } catch (error) {
    console.error('[BROADCAST_HISTORY_ERROR]', error);
    return res.status(500).json({ success: false, error: 'Erro ao carregar histórico de comunicados.' });
  }
}

function serializeRecipient(rec: {
  id: string;
  readAt: Date | null;
  createdAt: Date;
  message: {
    id: string;
    title: string;
    body: string;
    category: string;
    targetGroup: string;
    createdAt: Date;
  };
}) {
  return {
    id: rec.message.id,
    recipientId: rec.id,
    title: rec.message.title,
    body: rec.message.body,
    category: rec.message.category,
    targetGroup: rec.message.targetGroup,
    sentAt: rec.message.createdAt,
    readAt: rec.readAt,
    isRead: Boolean(rec.readAt),
  };
}

export function createNotificationHandlers(userType: InboxUserType) {
  return {
    async list(req: any, res: Response): Promise<Response> {
      try {
        const userId = String(req.user?.id || '');
        if (!UUID_REGEX.test(userId)) {
          return res.status(401).json({ success: false, error: 'Sessão inválida.' });
        }

        const filter = String(req.query?.filter || 'all').toLowerCase();
        const rawLimit = Number(req.query?.limit || 50);
        const take = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 50;

        const [rows, unreadCount] = await Promise.all([
          prisma.broadcastRecipient.findMany({
            where: {
              userType,
              userId,
              ...(filter === 'unread' ? { readAt: null } : {}),
            },
            include: { message: true },
            orderBy: { createdAt: 'desc' },
            take,
          }),
          prisma.broadcastRecipient.count({
            where: { userType, userId, readAt: null },
          }),
        ]);

        return res.json({
          success: true,
          unreadCount,
          items: rows.map(serializeRecipient),
        });
      } catch (error) {
        console.error(`[INBOX_LIST_${userType}_ERROR]`, error);
        return res.status(500).json({ success: false, error: 'Erro ao carregar comunicados.' });
      }
    },

    async unreadCount(req: any, res: Response): Promise<Response> {
      try {
        const userId = String(req.user?.id || '');
        if (!UUID_REGEX.test(userId)) {
          return res.status(401).json({ success: false, error: 'Sessão inválida.' });
        }

        const unreadCount = await prisma.broadcastRecipient.count({
          where: { userType, userId, readAt: null },
        });

        return res.json({ success: true, unreadCount });
      } catch (error) {
        console.error(`[INBOX_COUNT_${userType}_ERROR]`, error);
        return res.status(500).json({ success: false, error: 'Erro ao consultar contagem.' });
      }
    },

    async detail(req: any, res: Response): Promise<Response> {
      try {
        const userId = String(req.user?.id || '');
        const messageId = String(req.params?.messageId || '');
        if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(messageId)) {
          return res.status(400).json({ success: false, error: 'Identificador inválido.' });
        }

        const rec = await prisma.broadcastRecipient.findFirst({
          where: { userType, userId, messageId },
          include: { message: true },
        });

        if (!rec) {
          return res.status(404).json({ success: false, error: 'Comunicado não encontrado.' });
        }

        return res.json({ success: true, item: serializeRecipient(rec) });
      } catch (error) {
        console.error(`[INBOX_DETAIL_${userType}_ERROR]`, error);
        return res.status(500).json({ success: false, error: 'Erro ao abrir comunicado.' });
      }
    },

    async markRead(req: any, res: Response): Promise<Response> {
      try {
        const userId = String(req.user?.id || '');
        const messageId = String(req.params?.messageId || '');
        if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(messageId)) {
          return res.status(400).json({ success: false, error: 'Identificador inválido.' });
        }

        await prisma.broadcastRecipient.updateMany({
          where: { userType, userId, messageId, readAt: null },
          data: { readAt: new Date() },
        });

        const unreadCount = await prisma.broadcastRecipient.count({
          where: { userType, userId, readAt: null },
        });

        return res.json({ success: true, unreadCount });
      } catch (error) {
        console.error(`[INBOX_READ_${userType}_ERROR]`, error);
        return res.status(500).json({ success: false, error: 'Erro ao marcar como lida.' });
      }
    },

    async markAllRead(req: any, res: Response): Promise<Response> {
      try {
        const userId = String(req.user?.id || '');
        if (!UUID_REGEX.test(userId)) {
          return res.status(401).json({ success: false, error: 'Sessão inválida.' });
        }

        const result = await prisma.broadcastRecipient.updateMany({
          where: { userType, userId, readAt: null },
          data: { readAt: new Date() },
        });

        return res.json({ success: true, unreadCount: 0, updatedCount: result.count });
      } catch (error) {
        console.error(`[INBOX_READ_ALL_${userType}_ERROR]`, error);
        return res.status(500).json({ success: false, error: 'Erro ao marcar todas como lidas.' });
      }
    },
  };
}