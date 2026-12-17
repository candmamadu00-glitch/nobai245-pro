import { Request, Response } from 'express';
import { saveBroadcastRecord } from './NotificationInboxController';
import axios from 'axios';
import { prisma } from '../lib/prisma';
import { getGooglePlayTestingReport } from '../services/appTesterTracker';
import { sendPushNotification } from '../services/pushNotifications';

export interface ProposedAssistantAction {
  id: string;
  type: 'APPROVE_DRIVER' | 'CREATE_PROMO' | 'SEND_BROADCAST' | 'REPLY_TICKET';
  title: string;
  description: string;
  riskLevel: 'LOW' | 'MEDIUM';
  payload: Record<string, any>;
}

export class AdminAssistantController {
  private static async writeAudit(
    req: Request,
    action: string,
    targetType: string,
    targetId: string | null,
    payload: Record<string, any>
  ) {
    try {
      const adminId = req.admin?.id || req.user?.id;
      if (!adminId) return;
      await prisma.adminAuditLog.create({
        data: {
          adminId,
          action,
          targetType,
          targetId,
          ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || null,
          payload,
        },
      });
    } catch (err) {
      console.error('[AdminAssistant] Falha ao gravar AdminAuditLog:', err);
    }
  }

  private static async gatherOperationalSnapshot() {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      ridesToday,
      activeRides,
      onlineDrivers,
      pendingDrivers,
      approvedDriversNoMobileMoney,
      negativePassengers,
      negativeDrivers,
      activeSosAlerts,
      openTickets,
      playReport,
    ] = await Promise.all([
      prisma.ride.count({ where: { createdAt: { gte: startOfToday } } }),
      prisma.ride.count({ where: { status: { notIn: ['COMPLETED', 'CANCELLED'] } } }),
      prisma.driver.count({ where: { isOnline: true, status: 'APPROVED', deletedAt: null } }),
      prisma.driver.findMany({
        where: { status: 'PENDING_APPROVAL', deletedAt: null },
        select: {
          id: true,
          fullName: true,
          phone: true,
          vehicleType: true,
          vehicleBrand: true,
          vehiclePlate: true,
          profilePicture: true,
          licenseFrontPicture: true,
          licenseBackPicture: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
        take: 15,
      }),
      prisma.driver.findMany({
        where: {
          status: 'APPROVED',
          deletedAt: null,
          AND: [
            { OR: [{ orangeNumber: null }, { orangeNumber: '' }] },
            { OR: [{ mtnNumber: null }, { mtnNumber: '' }] },
            { OR: [{ paymentAccountNumber: null }, { paymentAccountNumber: '' }] },
          ],
        },
        select: {
          id: true,
          fullName: true,
          phone: true,
          vehiclePlate: true,
          walletBalance: true,
        },
        take: 20,
      }),
      prisma.passenger.findMany({
        where: { deletedAt: null, walletBalance: { lt: 0 } },
        select: { id: true, fullName: true, phone: true, walletBalance: true, status: true },
        orderBy: { walletBalance: 'asc' },
        take: 20,
      }),
      prisma.driver.findMany({
        where: { deletedAt: null, walletBalance: { lt: 0 } },
        select: { id: true, fullName: true, phone: true, walletBalance: true, status: true },
        orderBy: { walletBalance: 'asc' },
        take: 20,
      }),
      prisma.sosAlert.findMany({
        where: { status: 'ACTIVE' },
        include: {
          driver: { select: { fullName: true, phone: true, vehiclePlate: true } },
          passenger: { select: { fullName: true, phone: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.ticket.findMany({
        where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
        include: {
          driver: { select: { fullName: true, phone: true } },
          passenger: { select: { fullName: true, phone: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 15,
      }),
      getGooglePlayTestingReport(12).catch(() => null),
    ]);

    return {
      ridesToday,
      activeRides,
      onlineDrivers,
      pendingDrivers,
      approvedDriversNoMobileMoney,
      negativePassengers: negativePassengers.map((p) => ({
        ...p,
        walletBalance: Number(p.walletBalance),
      })),
      negativeDrivers: negativeDrivers.map((d) => ({
        ...d,
        walletBalance: Number(d.walletBalance),
      })),
      activeSosAlerts,
      openTickets,
      playReport: playReport
        ? {
            todayDate: playReport.todayDate,
            driver: {
              uniqueTestersLast14Days: playReport.driver.uniqueTestersLast14Days,
              todayActiveTesters: playReport.driver.todayActiveTesters,
              testersCompleted14Days: playReport.driver.testersCompleted14Days,
              daysMeetingDailyTarget: playReport.driver.daysMeetingDailyTarget,
              inactiveTodayNames: playReport.driver.testers
                .filter((t) => !t.activeToday)
                .map((t) => `${t.fullName} (${t.phone})`),
            },
            passenger: {
              uniqueTestersLast14Days: playReport.passenger.uniqueTestersLast14Days,
              todayActiveTesters: playReport.passenger.todayActiveTesters,
              testersCompleted14Days: playReport.passenger.testersCompleted14Days,
              daysMeetingDailyTarget: playReport.passenger.daysMeetingDailyTarget,
              inactiveTodayNames: playReport.passenger.testers
                .filter((t) => !t.activeToday)
                .map((t) => `${t.fullName} (${t.phone})`),
            },
          }
        : null,
    };
  }

  private static isRestrictedFinancialOrSystemRequest(text: string): string | null {
    const lower = text.toLowerCase();

    if (
      /(transferir|pagar repasse|liquidar repasse|sacar|saque|ajustar saldo|adicionar saldo|creditar carteira|debitar carteira|reembolsar)/.test(
        lower
      )
    ) {
      return (
        '🔒 **Ação Bloqueada na Fase 1 (Segurança Financeira)**\n\n' +
        'Por política de governança, o Copiloto não executa movimentações financeiras, liquidações Mobile Money (Orange/MTN) nem ajustes manuais de carteira.\n\n' +
        'Para realizar essa operação com segurança, acesse diretamente Financeiro e Repasses ou o botão Carteira na lista de Motoristas ou Passageiros.'
      );
    }

    if (
      /(excluir motorista|deletar motorista|excluir passageiro|deletar passageiro|apagar conta|criar admin|remover admin|alterar tarifa|mudar comissao|mudar comissão)/.test(
        lower
      )
    ) {
      return (
        '🔒 **Ação Bloqueada na Fase 1 (Segurança Crítica)**\n\n' +
        'Exclusão definitiva de contas, gestão de administradores e alteração de tarifas globais exigem execução manual direta no painel.\n\n' +
        'Utilize os módulos Gestão da Equipe ou Configurações Globais no menu lateral.'
      );
    }

    return null;
  }

  private static async buildDeterministicResponse(
    message: string,
    role: string,
    snapshot: Awaited<ReturnType<typeof AdminAssistantController.gatherOperationalSnapshot>>
  ): Promise<{ reply: string; proposedAction?: ProposedAssistantAction }> {
    const lower = message.toLowerCase().trim();

    // 0. Conhecimento institucional sobre No Bai 245 e Sistema de Pagamentos
    if (/(sobre\s+(?:a\s+)?n[oô]\s*bai|o\s+que\s+[eé]\s+(?:a\s+)?n[oô]\s*bai|sistema\s+de\s+pagamento|como\s+funciona\s+(?:o\s+)?pagamento|orange\s+money|mtn|carteira|meios\s+de\s+pagamento)/.test(lower)) {
      return {
        reply:
          `**Nô Bai 245 — Ecossistema de Mobilidade da Guiné-Bissau**\n\n` +
          `A **Nô Bai 245** é a plataforma nacional de mobilidade urbana, entregas e transporte corporativo da Guiné-Bissau, operando em **Franco CFA (XOF / FCFA)**.\n\n` +
          `**1. Serviços Disponíveis:**\n` +
          `• **Corridas Urbanas e Moto-Táxi:** transporte rápido com rastreamento GPS em tempo real, código PIN de embarque e botão SOS ligado à central.\n` +
          `• **Entregas e Encomendas:** envio seguro com foto de coleta e entrega.\n` +
          `• **Aluguel por Hora ou Dia & Corporativo B2B:** faturamento empresarial para companhias e gestão de frotas parceiras.\n\n` +
          `**2. Sistema de Pagamentos e Governança Financeira:**\n` +
          `• **Mobile Money Integrado:** suporte nativo a **Orange Money** e **MTN MoMo** com webhooks validados e proteção contra duplicidade.\n` +
          `• **Carteira Digital Nô Bai (XOF):** recargas e pagamentos instantâneos entre passageiro, motorista e plataforma.\n` +
          `• **Dinheiro (Cash) com Taxa da Plataforma:** controle automático da comissão e bloqueio preventivo em caso de inadimplência.\n` +
          `• **Retenção Segura (Escrow) e Fechamento Diário:** liquidação transparente dos ganhos aos motoristas com trilha completa de auditoria no painel administrativo.`,
      };
    }

    // 1. Comando para preparar aprovacao de motorista
    const approveMatch = message.match(/aprovar\s+(?:o\s+)?motorista\s+(.+)/i);
    if (approveMatch) {
      if (!['SUPER_ADMIN', 'OPERATOR'].includes(role)) {
        return {
          reply: `Seu perfil (${role}) não possui permissão para aprovar motoristas. Apenas SUPER_ADMIN ou OPERATOR podem confirmar essa ação.`,
        };
      }
      const query = approveMatch[1].trim().replace(/[.!?]+$/, '').toLowerCase();
      const found = snapshot.pendingDrivers.find(
        (d) =>
          d.fullName.toLowerCase().includes(query) ||
          d.phone.toLowerCase().includes(query) ||
          d.vehiclePlate.toLowerCase().includes(query)
      );

      if (!found) {
        const list =
          snapshot.pendingDrivers.length > 0
            ? snapshot.pendingDrivers.map((d) => `• **${d.fullName}** (${d.phone} — Placa ${d.vehiclePlate})`).join('\n')
            : 'Nenhum motorista pendente no momento.';
        return {
          reply: `Não encontrei nenhum motorista pendente correspondente a "${approveMatch[1].trim()}".\n\n**Fila pendente atual:**\n${list}`,
        };
      }

      const docsOk = Boolean(found.profilePicture && found.licenseFrontPicture && found.licenseBackPicture);
      return {
        reply:
          `Localizei o cadastro pendente de **${found.fullName}**:\n` +
          `• **Telefone:** ${found.phone}\n` +
          `• **Veículo:** ${found.vehicleBrand} (${found.vehicleType}) — Placa **${found.vehiclePlate}**\n` +
          `• **Documentos:** ${docsOk ? 'Selfie e documento frente e verso anexados' : 'Atenção: falta selfie ou frente e verso do documento'}\n\n` +
          `Diga **Confirmar** ou clique no botão abaixo para ativar este motorista agora.`,
        proposedAction: {
          id: `approve_${found.id}`,
          type: 'APPROVE_DRIVER',
          title: `Aprovar Motorista: ${found.fullName}`,
          description: `Ativa o motorista ${found.fullName} (${found.vehiclePlate}) para receber corridas imediatamente.`,
          riskLevel: docsOk ? 'LOW' : 'MEDIUM',
          payload: { driverId: found.id, fullName: found.fullName, phone: found.phone },
        },
      };
    }

    // 2. Comando para criar cupom promocional
    const promoMatch = message.match(/criar\s+(?:um\s+)?cupom\s+([a-zA-Z0-9_-]+)\s+(?:de\s+)?(\d+)(%)?/i);
    if (promoMatch) {
      if (!['SUPER_ADMIN', 'FINANCE'].includes(role)) {
        return {
          reply: `Seu perfil (${role}) não possui permissão para criar cupons. Apenas SUPER_ADMIN ou FINANCE podem confirmar essa ação.`,
        };
      }
      const code = promoMatch[1].toUpperCase();
      const amount = Number(promoMatch[2]);
      const isPercent = Boolean(promoMatch[3]) || amount <= 100;

      return {
        reply:
          `Preparei o cupom promocional **${code}** (${isPercent ? `${amount}% de desconto` : `${amount} FCFA de desconto`}, limite de 100 usos).\n\n` +
          `Diga **Confirmar** ou clique no botão abaixo para ativar no sistema.`,
        proposedAction: {
          id: `promo_${code}_${Date.now()}`,
          type: 'CREATE_PROMO',
          title: `Criar Cupom: ${code}`,
          description: isPercent
            ? `Desconto de ${amount}% por corrida (até 100 usos totais).`
            : `Desconto fixo de ${amount} FCFA por corrida (até 100 usos totais).`,
          riskLevel: 'LOW',
          payload: {
            code,
            discountPercentage: isPercent ? amount : null,
            discountFixed: isPercent ? null : amount,
            maxUsageTotal: 100,
          },
        },
      };
    }

    // 3. Comando para preparar comunicado push
    const broadcastMatch = message.match(/(?:enviar\s+comunicado|disparar\s+push)\s+(?:para\s+)?(motoristas|passageiros|todos)\s*[:,-]\s*(.+)/i);
    if (broadcastMatch) {
      if (!['SUPER_ADMIN', 'OPERATOR'].includes(role)) {
        return {
          reply: `Seu perfil (${role}) não possui permissão para enviar comunicados em massa.`,
        };
      }
      const targetRaw = broadcastMatch[1].toLowerCase();
      const targetAudience =
        targetRaw === 'motoristas' ? 'DRIVERS' : targetRaw === 'passageiros' ? 'PASSENGERS' : 'ALL';
      const bodyText = broadcastMatch[2].trim();

      return {
        reply:
          `Preparei o envio de notificação push para **${targetRaw.toUpperCase()}**:\n` +
          `"${bodyText}"\n\n` +
          `Diga **Confirmar** ou clique no botão abaixo para disparar agora.`,
        proposedAction: {
          id: `broadcast_${Date.now()}`,
          type: 'SEND_BROADCAST',
          title: `Enviar Comunicado (${targetRaw.toUpperCase()})`,
          description: bodyText,
          riskLevel: 'MEDIUM',
          payload: {
            targetAudience,
            title: 'Nô Bai 245',
            message: bodyText,
          },
        },
      };
    }

    // 4. Motoristas pendentes
    if (/(pendente|aprova|cadastro|fila)/.test(lower)) {
      if (snapshot.pendingDrivers.length === 0) {
        return {
          reply: 'Fila limpa: não há nenhum motorista aguardando aprovação no momento.',
        };
      }
      const lines = snapshot.pendingDrivers.map((d) => {
        const docs =
          d.profilePicture && d.licenseFrontPicture && d.licenseBackPicture
            ? 'Documentos completos'
            : 'Documentos incompletos';
        return `• **${d.fullName}** — ${d.phone} | ${d.vehicleBrand} (${d.vehiclePlate}) | ${docs}`;
      });
      return {
        reply:
          `**Motoristas Aguardando Aprovação (${snapshot.pendingDrivers.length}):**\n\n` +
          lines.join('\n') +
          `\n\nPara aprovar algum deles agora, diga ou escreva: aprovar motorista Nome.`,
      };
    }

    // 5. Auditoria Mobile Money
    if (/(mobile money|orange|mtn|repasse|conta)/.test(lower)) {
      if (snapshot.approvedDriversNoMobileMoney.length === 0) {
        return {
          reply: 'Todos os motoristas aprovados possuem número Orange Money ou MTN MoMo cadastrado.',
        };
      }
      const lines = snapshot.approvedDriversNoMobileMoney.map(
        (d) => `• **${d.fullName}** (${d.phone}) — Placa ${d.vehiclePlate} | Saldo: **${Number(d.walletBalance)} FCFA**`
      );
      return {
        reply:
          `**Motoristas Aprovados sem Mobile Money (${snapshot.approvedDriversNoMobileMoney.length}):**\n\n` +
          lines.join('\n') +
          `\n\nSolicite a esses motoristas que atualizem o número Orange Money ou MTN no aplicativo antes do próximo fechamento.`,
      };
    }

    // 6. Saldos negativos
    if (/(negativo|saldo|carteira|devedor|inadimpl)/.test(lower)) {
      const pLines =
        snapshot.negativePassengers.length > 0
          ? snapshot.negativePassengers.map((p) => `• **${p.fullName}** (${p.phone}): **${p.walletBalance} FCFA**`)
          : ['• Nenhum passageiro com saldo negativo.'];

      const dLines =
        snapshot.negativeDrivers.length > 0
          ? snapshot.negativeDrivers.map((d) => `• **${d.fullName}** (${d.phone}): **${d.walletBalance} FCFA**`)
          : ['• Nenhum motorista com saldo negativo.'];

      return {
        reply:
          `**Auditoria de Saldos Negativos (XOF)**\n\n` +
          `**Passageiros (${snapshot.negativePassengers.length}):**\n${pLines.join('\n')}\n\n` +
          `**Motoristas (${snapshot.negativeDrivers.length}):**\n${dLines.join('\n')}`,
      };
    }

    // 7. Testes Google Play 14 dias
    if (/(google play|teste|14 dias|testador|play)/.test(lower)) {
      if (!snapshot.playReport) {
        return { reply: 'Não foi possível carregar a telemetria da Google Play neste instante.' };
      }
      const { driver, passenger, todayDate } = snapshot.playReport;
      return {
        reply:
          `**Status dos Testes Fechados Google Play (${todayDate})**\n\n` +
          `**App Motorista:**\n` +
          `• Ativos hoje: **${driver.todayActiveTesters}** | Únicos (14 dias): **${driver.uniqueTestersLast14Days}** | Concluíram 14 dias: **${driver.testersCompleted14Days}**\n` +
          `• Faltam abrir hoje: ${driver.inactiveTodayNames.length > 0 ? driver.inactiveTodayNames.slice(0, 6).join(', ') : 'Todos ativos'}\n\n` +
          `**App Passageiro:**\n` +
          `• Ativos hoje: **${passenger.todayActiveTesters}** | Únicos (14 dias): **${passenger.uniqueTestersLast14Days}** | Concluíram 14 dias: **${passenger.testersCompleted14Days}**\n` +
          `• Faltam abrir hoje: ${passenger.inactiveTodayNames.length > 0 ? passenger.inactiveTodayNames.slice(0, 6).join(', ') : 'Todos ativos'}`,
      };
    }

    // 8. Tickets e SOS
    if (/(sos|emergencia|emergência|ticket|chamado|suporte)/.test(lower)) {
      const sosText =
        snapshot.activeSosAlerts.length > 0
          ? snapshot.activeSosAlerts
              .map(
                (s) =>
                  `• **${s.userType}**: ${s.driver?.fullName || s.passenger?.fullName || 'Usuário'} (${s.driver?.phone || s.passenger?.phone || 'Sem fone'})`
              )
              .join('\n')
          : '• Nenhum alerta SOS ativo no momento.';

      const ticketText =
        snapshot.openTickets.length > 0
          ? snapshot.openTickets
              .slice(0, 8)
              .map(
                (t) =>
                  `• **[${t.priority}] ${t.category}** — ${t.driver?.fullName || t.passenger?.fullName || 'Usuário'}: "${t.description.slice(0, 75)}"`
              )
              .join('\n')
          : '• Nenhum chamado pendente na fila.';

      return {
        reply:
          `**Central de Segurança e Suporte**\n\n` +
          `**Alertas SOS Ativos (${snapshot.activeSosAlerts.length}):**\n${sosText}\n\n` +
          `**Tickets Abertos ou Em Andamento (${snapshot.openTickets.length}):**\n${ticketText}`,
      };
    }

    // 9. Resumo Operacional Geral (Default)
    return {
      reply:
        `**Resumo Operacional Nô Bai 245 (Hoje)**\n\n` +
        `• **Corridas hoje:** ${snapshot.ridesToday} (${snapshot.activeRides} em andamento agora)\n` +
        `• **Motoristas online:** ${snapshot.onlineDrivers}\n` +
        `• **Aprovações pendentes:** ${snapshot.pendingDrivers.length}\n` +
        `• **Aprovados sem Mobile Money:** ${snapshot.approvedDriversNoMobileMoney.length}\n` +
        `• **Carteiras negativas:** ${snapshot.negativePassengers.length} passageiros e ${snapshot.negativeDrivers.length} motoristas\n` +
        `• **Alertas SOS ativos:** ${snapshot.activeSosAlerts.length} | **Tickets abertos:** ${snapshot.openTickets.length}\n\n` +
        `Pode me pedir por voz ou texto: motoristas pendentes, auditoria Mobile Money, saldos negativos, status testes Google Play, ou aprovar motorista Nome.`,
    };
  }

  static async chat(req: Request, res: Response): Promise<Response> {
    try {
      const message = String(req.body?.message || '').trim();
      if (!message) {
        return res.status(400).json({ error: 'Mensagem vazia.' });
      }

      const role = String(req.admin?.role || req.user?.role || 'OPERATOR');

      // 1. Trava imediata para acoes bloqueadas na Fase 1
      const blockedNotice = AdminAssistantController.isRestrictedFinancialOrSystemRequest(message);
      if (blockedNotice) {
        return res.json({
          reply: blockedNotice,
          mode: 'GOVERNANCE_GUARD',
        });
      }

      // 2. Coleta dados reais em tempo real do banco
      const snapshot = await AdminAssistantController.gatherOperationalSnapshot();

      // 3. Sempre avalia se ha comando estruturado/deterministico ou consulta direta
      const deterministic = await AdminAssistantController.buildDeterministicResponse(message, role, snapshot);
      if (deterministic.proposedAction) {
        return res.json({
          reply: deterministic.reply,
          proposedAction: deterministic.proposedAction,
          mode: 'ASSISTED_ACTION',
        });
      }

      // 4. Se GEMINI_API_KEY estiver configurada, enriquece com resposta analitica do Gemini
      const geminiKey = process.env.GEMINI_API_KEY?.trim();
      if (geminiKey) {
        try {
          const systemPrompt =
            `Você é o Copiloto Administrativo Oficial da Nô Bai 245 (plataforma de mobilidade urbana na Guiné-Bissau, moeda FCFA / XOF).\n` +
            `Perfil do administrador logado: ${role}.\n` +
            `Regras da Fase 1:\n` +
            `- Responda em português claro, executivo, direto e agradável de ouvir por voz.\n` +
            `- Nunca invente números; use exclusivamente o JSON de telemetria real abaixo.\n` +
            `- Você NÃO executa transferências financeiras, ajustes de carteira, exclusão de usuários nem alteração de tarifas.\n` +
            `- Para aprovar motorista, criar cupom ou disparar push, oriente o admin a dizer ou escrever o comando direto (ex: "aprovar motorista Nome", "criar cupom CODIGO 15%", "enviar comunicado motoristas: texto") para gerar a confirmação segura.\n\n` +
            `DADOS REAIS DO SISTEMA AGORA:\n${JSON.stringify(snapshot)}`;

          const aiResp = await axios.post(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
            {
              contents: [
                {
                  role: 'user',
                  parts: [{ text: `${systemPrompt}\n\nPergunta do Administrador: ${message}` }],
                },
              ],
              generationConfig: {
                temperature: 0.25,
                maxOutputTokens: 700,
              },
            },
            { timeout: 15000 }
          );

          const aiText = aiResp.data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (aiText && typeof aiText === 'string') {
            return res.json({
              reply: aiText.trim(),
              mode: 'GEMINI_LIVE',
            });
          }
        } catch (aiErr: any) {
          console.warn('[AdminAssistant] Fallback para modo local:', aiErr?.message || aiErr);
        }
      }

      return res.json({
        reply: deterministic.reply,
        mode: 'LOCAL_ENGINE',
      });
    } catch (error) {
      console.error('[AdminAssistant] Erro no chat:', error);
      return res.status(500).json({ error: 'Falha ao processar solicitação do Copiloto.' });
    }
  }

  static async executeAction(req: Request, res: Response): Promise<Response> {
    try {
      const role = String(req.admin?.role || req.user?.role || 'OPERATOR');
      const actionType = String(req.body?.type || '');
      const payload = (req.body?.payload || {}) as Record<string, any>;

      if (actionType === 'APPROVE_DRIVER') {
        if (!['SUPER_ADMIN', 'OPERATOR'].includes(role)) {
          return res.status(403).json({ error: 'Sem permissão para aprovar motoristas.' });
        }
        const driverId = String(payload.driverId || '');
        const driver = await prisma.driver.findUnique({ where: { id: driverId } });
        if (!driver) {
          return res.status(404).json({ error: 'Motorista não encontrado.' });
        }
        await prisma.driver.update({
          where: { id: driverId },
          data: { status: 'APPROVED' },
        });
        await AdminAssistantController.writeAudit(req, 'COPILOT_APPROVE_DRIVER', 'Driver', driverId, {
          fullName: driver.fullName,
          phone: driver.phone,
        });
        return res.json({
          success: true,
          message: `Motorista **${driver.fullName}** (${driver.vehiclePlate}) aprovado com sucesso e registrado na auditoria.`,
        });
      }

      if (actionType === 'CREATE_PROMO') {
        if (!['SUPER_ADMIN', 'FINANCE'].includes(role)) {
          return res.status(403).json({ error: 'Sem permissão para criar cupons promocionais.' });
        }
        const code = String(payload.code || '').trim().toUpperCase();
        if (!code) {
          return res.status(400).json({ error: 'Código do cupom inválido.' });
        }
        const existing = await prisma.promoCode.findUnique({ where: { code } });
        if (existing) {
          return res.status(400).json({ error: `O cupom ${code} já existe no sistema.` });
        }
        const created = await prisma.promoCode.create({
          data: {
            code,
            description: 'Criado via Copiloto Administrativo Nô Bai 245',
            discountPercentage: payload.discountPercentage ?? null,
            discountFixed: payload.discountFixed ?? null,
            maxUsageTotal: Number(payload.maxUsageTotal) || 100,
            maxUsagePerUser: 1,
            isActive: true,
          },
        });
        await AdminAssistantController.writeAudit(req, 'COPILOT_CREATE_PROMO', 'PromoCode', created.id, {
          code: created.code,
          discountPercentage: payload.discountPercentage,
          discountFixed: payload.discountFixed,
        });
        return res.json({
          success: true,
          message: `Cupom **${created.code}** criado e ativado com sucesso!`,
        });
      }

      if (actionType === 'SEND_BROADCAST') {
        if (!['SUPER_ADMIN', 'OPERATOR'].includes(role)) {
          return res.status(403).json({ error: 'Sem permissão para enviar comunicados.' });
        }
        const targetAudience = String(payload.targetAudience || 'ALL');
        const title = String(payload.title || 'Nô Bai 245');
        const msgBody = String(payload.message || '').trim();
        if (!msgBody) {
          return res.status(400).json({ error: 'Texto do comunicado vazio.' });
        }

        const tokens: string[] = [];
        const driverIds: string[] = [];
        const passengerIds: string[] = [];
        if (targetAudience === 'DRIVERS' || targetAudience === 'ALL') {
          const drivers = await prisma.driver.findMany({
            where: { deletedAt: null, status: 'APPROVED' },
            select: { id: true, deviceToken: true },
          });
          drivers.forEach((d) => {
            driverIds.push(d.id);
            if (d.deviceToken) tokens.push(d.deviceToken);
          });
        }
        if (targetAudience === 'PASSENGERS' || targetAudience === 'ALL') {
          const passengers = await prisma.passenger.findMany({
            where: { deletedAt: null, status: 'ACTIVE' },
            select: { id: true, deviceToken: true },
          });
          passengers.forEach((p) => {
            passengerIds.push(p.id);
            if (p.deviceToken) tokens.push(p.deviceToken);
          });
        }

        const uniqueTokens = Array.from(new Set(tokens));
        const actor = (req as any).admin || (req as any).user || {};
        const groupMap: Record<string, string> = {
          DRIVERS: 'ALL_DRIVERS',
          PASSENGERS: 'ALL_PASSENGERS',
          ALL: 'ALL_USERS',
        };
        const saved = await saveBroadcastRecord({
          title,
          body: msgBody,
          targetGroup: groupMap[targetAudience] || 'ALL_USERS',
          driverIds,
          passengerIds,
          pushDevices: uniqueTokens.length,
          adminId: actor.id || null,
          adminName: actor.name || actor.fullName || actor.email || 'Copiloto Admin',
        });

        for (const to of uniqueTokens) {
          await sendPushNotification(to, title, msgBody, {
            type: 'ADMIN_BROADCAST',
            notificationId: saved.id,
            category: saved.category,
          });
        }

        await AdminAssistantController.writeAudit(req, 'COPILOT_SEND_BROADCAST', 'Broadcast', null, {
          targetAudience,
          recipients: uniqueTokens.length,
          message: msgBody,
        });

        return res.json({
          success: true,
          message: `Comunicado enviado para **${uniqueTokens.length}** dispositivos (${targetAudience}) e registrado na auditoria.`,
        });
      }

      return res.status(400).json({ error: 'Ação não permitida ou não reconhecida na Fase 1.' });
    } catch (error) {
      console.error('[AdminAssistant] Erro ao executar ação:', error);
      return res.status(500).json({ error: 'Falha ao executar ação confirmada.' });
    }
  }
}