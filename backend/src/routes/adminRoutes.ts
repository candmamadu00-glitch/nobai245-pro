import { getSecurityStatusReport, setEmergencyLockdown, unbanEntity } from '../services/securityShieldService';
import { listBroadcastHistory } from '../controllers/NotificationInboxController';
import { verifyAndSettlePaymentIntent } from '../services/mobileMoneyService';
import { getAdminVapidPublicKey, saveAdminPushSubscription, removeAdminPushSubscription, sendAdminWebPush } from '../services/adminWebPushService';
import { AdminAssistantController } from '../controllers/AdminAssistantController';
import { Router } from 'express';
import { AdminAuthController } from '../controllers/AdminAuthController';
import { AdminTicketController } from '../controllers/AdminTicketController';
import { AdminRatingController } from '../controllers/AdminRatingController';
import { AdminSosController } from '../controllers/AdminSosController';
import { AdminDashboardController } from '../controllers/AdminDashboardController';
import { AdminSettingsController } from '../controllers/AdminSettingsController';
import {
  getSharedPolicy,
  updateSharedPolicyAdmin,
  listActiveSharedGroupsAdmin,
} from '../controllers/sharedRideController';
import { AdminFinanceController } from '../controllers/AdminFinanceController';
import { AdminEnterpriseController } from '../controllers/AdminEnterpriseController';
import { AdminScaleController } from '../controllers/AdminScaleController';
import { prisma } from '../lib/prisma';
import { getGooglePlayTestingReport } from '../services/appTesterTracker';

import { authenticate, authorizeRole } from '../middlewares/authMiddleware';

const adminRoutes = Router();

const adminController = new AdminAuthController();
const ticketController = new AdminTicketController();
const adminFinanceController = new AdminFinanceController();

// ==========================================
// 🟢 ROTAS PÚBLICAS (AUTENTICAÇÃO ADMIN)
// ==========================================
adminRoutes.post('/register', (req, res) => adminController.register(req, res));
adminRoutes.post('/login', (req, res) => adminController.login(req, res));

// ==========================================
// 🔒 ROTAS PROTEGIDAS (EXIGE TOKEN VÁLIDO)
// ==========================================
adminRoutes.use(authenticate);

// ENDPOINTS DE WEB PUSH EM SEGUNDO PLANO (ALARMES MESMO COM PAINEL FECHADO)
adminRoutes.get('/push/vapid-public-key', (_req, res) => {
  res.json({ publicKey: getAdminVapidPublicKey() });
});

adminRoutes.post('/push/subscribe', (req, res) => {
  try {
    const adminId = (req as any).user?.id;
    const total = saveAdminPushSubscription(req.body?.subscription, adminId, req.headers['user-agent']);
    res.json({ success: true, totalDevices: total });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Falha ao registrar dispositivo.' });
  }
});

adminRoutes.post('/push/unsubscribe', (req, res) => {
  removeAdminPushSubscription(req.body?.endpoint);
  res.json({ success: true });
});

adminRoutes.post('/push/test', async (_req, res) => {
  const result = await sendAdminWebPush({
    title: 'Teste de Alarme Nô Bai 245',
    body: 'Seu dispositivo está configurado para receber alertas SOS, cadastros e tickets mesmo com o sistema fechado!',
    route: '/sos',
    tag: 'nobai-test-alarm',
    urgent: true,
  });
  res.json({ success: true, ...result });
});

// 🛡️ TRILHA DE AUDITORIA AUTOMÁTICA PARA AÇÕES DOS COLABORADORES
adminRoutes.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const adminId = (req as any).user?.id;
    if (adminId) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          const cleanBody: Record<string, any> = {};
          if (req.body && typeof req.body === 'object') {
            for (const [k, v] of Object.entries(req.body)) {
              if (!k.toLowerCase().includes('password') && !k.toLowerCase().includes('token')) {
                cleanBody[k] = v;
              }
            }
          }
          const parts = req.path.split('/').filter(Boolean);
          const targetType = (parts[0] || 'SYSTEM').toUpperCase().slice(0, 45);
          const targetId = parts[1] ? String(parts[1]).slice(0, 95) : null;
          const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 44);

          prisma.adminAuditLog.create({
            data: {
              adminId: String(adminId),
              action: `${req.method} ${req.path}`.slice(0, 95),
              targetType,
              targetId,
              ipAddress: ip || null,
              payload: Object.keys(cleanBody).length > 0 ? cleanBody : undefined
            }
          }).catch(() => {});
        }
      });
    }
  }
  next();
});

// ------------------------------------------
// 👑 ROTAS EXCLUSIVAS DO SUPER_ADMIN
// ------------------------------------------
adminRoutes.put(
  '/settings/system', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => AdminSettingsController.updateSystemConfig(req, res)
);

adminRoutes.put(
  '/settings/tariffs/:id', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => AdminSettingsController.updateTariff(req, res)
);

adminRoutes.put(
  '/settings/shared-rides',
  authorizeRole(['SUPER_ADMIN']),
  (req, res) => updateSharedPolicyAdmin(req, res)
);

adminRoutes.post(
  '/finance/recharge', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => adminFinanceController.manualRecharge(req, res)
);

adminRoutes.post(
  '/finance/verify-orange/:id',
  authorizeRole(['SUPER_ADMIN', 'FINANCE']),
  async (req, res) => {
    try {
      const result = await verifyAndSettlePaymentIntent(String(req.params.id));
      return res.json({
        success: true,
        ...result,
        message:
          result.status === 'SUCCESS'
            ? 'Pagamento confirmado pela Orange Money e liquidado com sucesso!'
            : result.status === 'FAILED'
            ? 'A Orange Money informou que esta transação falhou ou expirou.'
            : 'Pagamento ainda aguardando aprovação do cliente na Orange Money.',
      });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Erro ao consultar Orange Money.' });
    }
  }
);

adminRoutes.post(
  '/finance/retry-transaction/:id', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => adminFinanceController.retryTransaction(req, res)
);

adminRoutes.get(
  '/users', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => adminController.listAdmins(req, res)
);

adminRoutes.post(
  '/users', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => adminController.createAdmin(req, res)
);

adminRoutes.patch(
  '/users/:adminId/status', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => adminController.toggleAdminStatus(req, res)
);

// ------------------------------------------
// 💰 ROTAS FINANCEIRAS (SUPER_ADMIN + FINANCE)
// ------------------------------------------
adminRoutes.get(
  '/finance/dashboard', 
  authorizeRole(['SUPER_ADMIN', 'FINANCE']), 
  (req, res) => adminFinanceController.getDashboard(req, res)
);

adminRoutes.get(
  '/finance/export', 
  authorizeRole(['SUPER_ADMIN', 'FINANCE']), 
  (req, res) => adminFinanceController.exportTransactions(req, res)
);

// ------------------------------------------
// 🚨 OPERAÇÕES & ATENDIMENTO (SUPER_ADMIN + OPERATOR)
// ------------------------------------------
adminRoutes.patch(
  '/approve-driver/:driverId', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => adminController.approveDriver(req, res)
);

adminRoutes.get(
  '/driver-requests', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => adminController.listDriverChangeRequests(req, res)
);

adminRoutes.put(
  '/driver-requests/:requestId/review', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => adminController.reviewDriverChangeRequest(req, res)
);

adminRoutes.get(
  '/sos', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminSosController.listSosAlerts(req, res)
);

adminRoutes.post(
  '/emergency-access/generate',
  authorizeRole(['SUPER_ADMIN', 'ADMIN']),
  (req, res) => AdminSosController.generateAgencyAccess(req, res)
);

adminRoutes.get(
  '/safety/blocks',
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR']),
  (req, res) => AdminSosController.listUserBlocks(req, res)
);

adminRoutes.delete(
  '/safety/blocks/:blockId',
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR']),
  (req, res) => AdminSosController.removeUserBlock(req, res)
);

adminRoutes.patch(
  '/sos/:sosId/status', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminSosController.updateSosStatus(req, res)
);

adminRoutes.get(
  '/tickets', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => ticketController.listTickets(req, res)
);

adminRoutes.post(
  '/tickets/:ticketId/reply', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => ticketController.replyTicket(req, res)
);

adminRoutes.patch(
  '/tickets/:ticketId/assign', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => ticketController.assignTicket(req, res)
);

// ------------------------------------------
// 📊 CONSULTAS GERAIS & MONITORAMENTO
// ------------------------------------------
adminRoutes.get(
  '/dashboard/metrics', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminDashboardController.getMetrics(req, res)
);

adminRoutes.get(
  '/rides', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminDashboardController.getRides(req, res)
);

adminRoutes.get(
  '/rides/:rideId/chat', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminDashboardController.getRideChat(req, res)
);

adminRoutes.get(
  '/rides/:rideId/telemetry', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminDashboardController.getRideTelemetry(req, res)
);


adminRoutes.get(
  '/drivers/:driverId/wallet',
  authorizeRole(['SUPER_ADMIN', 'FINANCE', 'OPERATOR']),
  (req, res) => adminFinanceController.getDriverWallet(req, res)
);

adminRoutes.patch(
  '/drivers/:driverId/wallet',
  authorizeRole(['SUPER_ADMIN', 'FINANCE']),
  (req, res) => adminFinanceController.adjustDriverWallet(req, res)
);

adminRoutes.get(
  '/drivers', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => adminController.listDrivers(req, res)
);

adminRoutes.get(
  '/drivers/online', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => adminController.getOnlineDrivers(req, res)
);

adminRoutes.patch(
  '/drivers/:driverId/status', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => adminController.toggleDriverStatus(req, res)
);

adminRoutes.get(
  '/passengers', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => adminController.listPassengers(req, res)
);

adminRoutes.patch(
  '/passengers/:passengerId/status', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => adminController.togglePassengerStatus(req, res)
);

adminRoutes.get(
  '/settings/system', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminSettingsController.getSystemConfig(req, res)
);

adminRoutes.get(
  '/settings/tariffs', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminSettingsController.getTariffs(req, res)
);

adminRoutes.get(
  '/settings/shared-rides',
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']),
  (req, res) => getSharedPolicy(req, res)
);

adminRoutes.get(
  '/shared-groups/active',
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']),
  (req, res) => listActiveSharedGroupsAdmin(req, res)
);

adminRoutes.get(
  '/ratings', 
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), 
  (req, res) => AdminRatingController.listRatings(req, res)
);

adminRoutes.patch(
  '/ratings/:ratingId/moderation', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => (AdminRatingController as any).toggleApproval(req, res)
);

// ------------------------------------------
// 🗑️ GESTÃO DE EXCLUSÃO DE CONTAS
// ------------------------------------------
adminRoutes.delete(
  '/drivers/:driverId', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => adminController.deleteDriver(req, res)
);

adminRoutes.delete(
  '/passengers/:passengerId', 
  authorizeRole(['SUPER_ADMIN']), 
  (req, res) => adminController.deletePassenger(req, res)
);

adminRoutes.get(
  '/account-deletion-requests', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => adminController.listAccountDeletionRequests(req, res)
);

adminRoutes.patch(
  '/account-deletion-requests/:requestId/review', 
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']), 
  (req, res) => adminController.reviewAccountDeletionRequest(req, res)
);


adminRoutes.patch(
  '/rides/:rideId/force-cancel',
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']),
  (req, res) => AdminDashboardController.forceCancelRide(req, res)
);

adminRoutes.post(
  '/finance/approve-transaction/:id',
  authorizeRole(['SUPER_ADMIN', 'FINANCE']),
  (req, res) => adminFinanceController.approveAndCreditTransaction(req, res)
);

adminRoutes.get(
  '/passengers/:passengerId/wallet',
  authorizeRole(['SUPER_ADMIN', 'FINANCE', 'OPERATOR']),
  (req, res) => adminFinanceController.getPassengerWallet(req, res)
);

adminRoutes.patch(
  '/passengers/:passengerId/wallet',
  authorizeRole(['SUPER_ADMIN', 'FINANCE']),
  (req, res) => adminFinanceController.adjustPassengerWallet(req, res)
);


adminRoutes.get(
  '/finance/driver-closing',
  authorizeRole(['SUPER_ADMIN', 'FINANCE', 'OPERATOR']),
  (req, res) => adminFinanceController.getDriverDailyClosing(req, res)
);

adminRoutes.post(
  '/finance/driver-closing/payout',
  authorizeRole(['SUPER_ADMIN', 'FINANCE']),
  (req, res) => adminFinanceController.settleDriverPayout(req, res)
);


adminRoutes.patch(
  '/rides/:rideId/force-finish',
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']),
  (req, res) => AdminDashboardController.forceFinishRide(req, res)
);

adminRoutes.patch(
  '/rides/:rideId/assign-driver',
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']),
  (req, res) => AdminDashboardController.assignDriverToRide(req, res)
);

adminRoutes.post(
  '/rides/manual-dispatch',
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']),
  (req, res) => AdminDashboardController.manualDispatchRide(req, res)
);

adminRoutes.patch(
  '/users-unlock/:userType/:userId',
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']),
  (req, res) => AdminDashboardController.unlockUserApp(req, res)
);


// ------------------------------------------
// 🏢 GOVERNANÇA, CUPONS, COMUNICADOS & BI EMPRESARIAL
// ------------------------------------------
adminRoutes.patch(
  '/users/:adminId/role',
  authorizeRole(['SUPER_ADMIN']),
  (req, res) => adminController.updateAdminRole(req, res)
);

adminRoutes.patch(
  '/users/:adminId/reset-password',
  authorizeRole(['SUPER_ADMIN']),
  (req, res) => adminController.resetAdminPassword(req, res)
);

adminRoutes.get(
  '/audit-logs',
  authorizeRole(['SUPER_ADMIN']),
  (req, res) => AdminEnterpriseController.listAuditLogs(req, res)
);

adminRoutes.get(
  '/promos',
  authorizeRole(['SUPER_ADMIN', 'FINANCE', 'OPERATOR']),
  (req, res) => AdminEnterpriseController.listPromoCodes(req, res)
);

adminRoutes.post(
  '/promos',
  authorizeRole(['SUPER_ADMIN', 'FINANCE']),
  (req, res) => AdminEnterpriseController.createPromoCode(req, res)
);

adminRoutes.patch(
  '/promos/:id/toggle',
  authorizeRole(['SUPER_ADMIN', 'FINANCE']),
  (req, res) => AdminEnterpriseController.togglePromoCode(req, res)
);

adminRoutes.delete(
  '/promos/:id',
  authorizeRole(['SUPER_ADMIN']),
  (req, res) => AdminEnterpriseController.deletePromoCode(req, res)
);

adminRoutes.post(
  '/broadcast/push',
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']),
  (req, res) => AdminEnterpriseController.sendBroadcastPush(req, res)
);

adminRoutes.get(
  '/broadcast/history',
  authorizeRole(['SUPER_ADMIN', 'OPERATOR']),
  (req, res) => listBroadcastHistory(req, res)
);

adminRoutes.get(
  '/analytics/overview',
  authorizeRole(['SUPER_ADMIN', 'FINANCE', 'OPERATOR']),
  (req, res) => AdminEnterpriseController.getOperationalAnalytics(req, res)
);


// ------------------------------------------
// 🚀 ESCALA EMPRESARIAL (B2B, FROTISTAS, ANTIFRAUDE, ZONAS, MISSÕES, DRE)
// ------------------------------------------
adminRoutes.get('/enterprise/corporates', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.listCorporates(req, res));
adminRoutes.post('/enterprise/corporates', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.createCorporate(req, res));
adminRoutes.patch('/enterprise/corporates/:id/balance', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.adjustCorporateBalance(req, res));
adminRoutes.patch('/enterprise/corporates/:id/access', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.updateCorporateAccess(req, res));
adminRoutes.get('/enterprise/corporate-rides', authorizeRole(['SUPER_ADMIN', 'FINANCE', 'OPERATOR']), (req, res) => AdminScaleController.listCorporateRides(req, res));
adminRoutes.post('/enterprise/corporates/:id/employees', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.addCorporateEmployee(req, res));
adminRoutes.delete('/enterprise/corporates/employees/:empId', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.removeCorporateEmployee(req, res));

adminRoutes.get('/enterprise/fleet-partners', authorizeRole(['SUPER_ADMIN', 'FINANCE', 'OPERATOR']), (req, res) => AdminScaleController.listFleetPartners(req, res));
adminRoutes.post('/enterprise/fleet-partners', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.createFleetPartner(req, res));
adminRoutes.post('/enterprise/fleet-partners/:id/assign-driver', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.assignDriverToPartner(req, res));
adminRoutes.delete('/enterprise/fleet-partners/drivers/:linkId', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.unlinkDriverFromPartner(req, res));

adminRoutes.get('/enterprise/antifraud/scan', authorizeRole(['SUPER_ADMIN', 'OPERATOR']), (req, res) => AdminScaleController.scanAntiFraud(req, res));
adminRoutes.post('/enterprise/blacklist', authorizeRole(['SUPER_ADMIN', 'OPERATOR']), (req, res) => AdminScaleController.addBlacklistEntry(req, res));
adminRoutes.delete('/enterprise/blacklist/:id', authorizeRole(['SUPER_ADMIN']), (req, res) => AdminScaleController.removeBlacklistEntry(req, res));

adminRoutes.get('/enterprise/zones', authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), (req, res) => AdminScaleController.listZones(req, res));
adminRoutes.post('/enterprise/zones', authorizeRole(['SUPER_ADMIN']), (req, res) => AdminScaleController.createZone(req, res));
adminRoutes.patch('/enterprise/zones/:id/toggle', authorizeRole(['SUPER_ADMIN']), (req, res) => AdminScaleController.toggleZone(req, res));
adminRoutes.delete('/enterprise/zones/:id', authorizeRole(['SUPER_ADMIN']), (req, res) => AdminScaleController.deleteZone(req, res));

adminRoutes.get('/enterprise/missions', authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']), (req, res) => AdminScaleController.listMissions(req, res));
adminRoutes.post('/enterprise/missions', authorizeRole(['SUPER_ADMIN']), (req, res) => AdminScaleController.createMission(req, res));
adminRoutes.post('/enterprise/missions/:id/payout', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.payoutQualifiedMission(req, res));

adminRoutes.get('/enterprise/dre', authorizeRole(['SUPER_ADMIN', 'FINANCE']), (req, res) => AdminScaleController.getMonthlyDRE(req, res));
adminRoutes.post('/enterprise/system/backup-now', authorizeRole(['SUPER_ADMIN']), (req, res) => AdminScaleController.triggerSystemSnapshot(req, res));


// ------------------------------------------
// 🧪 TELEMETRIA DE TESTES FECHADOS GOOGLE PLAY (MOTORISTAS VS PASSAGEIROS)
// ------------------------------------------
adminRoutes.get(
  '/testing/google-play',
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE', 'EMERGENCY_AGENCY']),
  async (req, res) => {
    try {
      const target = Number(req.query.target) === 20 ? 20 : 12;
      const report = await getGooglePlayTestingReport(target);
      res.json(report);
    } catch (error) {
      console.error('Erro ao gerar relatório de testes Google Play:', error);
      res.status(500).json({ error: 'Falha ao carregar métricas de testes dos aplicativos.' });
    }
  }
);

// ------------------------------------------
// 🤖 COPILOTO ADMINISTRATIVO NÔ BAI 245 (FASE 1)
// ------------------------------------------
adminRoutes.post(
  '/assistant/chat',
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE']),
  (req, res) => AdminAssistantController.chat(req, res)
);

adminRoutes.post(
  '/assistant/execute',
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'FINANCE']),
  (req, res) => AdminAssistantController.executeAction(req, res)
);


// ------------------------------------------
// 🛡️ ESCUDO DE SEGURANÇA & MODO PÂNICO (KILL SWITCH INTELIGENTE)
// ------------------------------------------
adminRoutes.get(
  '/security/status',
  authorizeRole(['SUPER_ADMIN', 'ADMIN', 'OPERATOR']),
  async (_req, res) => {
    try {
      const report = await getSecurityStatusReport();
      res.json({ success: true, ...report });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao carregar status de segurança.' });
    }
  }
);

adminRoutes.post(
  '/security/panic-mode',
  authorizeRole(['SUPER_ADMIN']),
  async (req, res) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      const message = typeof req.body?.message === 'string' ? req.body.message : undefined;
      const adminId = (req as any).user?.id;
      const config = await setEmergencyLockdown({ enabled, message, adminId });
      res.json({ success: true, config });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao acionar Modo Pânico.' });
    }
  }
);

adminRoutes.post(
  '/security/unban',
  authorizeRole(['SUPER_ADMIN']),
  (req, res) => {
    const target = String(req.body?.target || '').trim();
    if (!target) {
      return res.status(400).json({ error: 'Informe o IP, dispositivo ou chave para desbloquear.' });
    }
    const removed = unbanEntity(target);
    return res.json({ success: true, removed });
  }
);

export { adminRoutes };
export default adminRoutes;
