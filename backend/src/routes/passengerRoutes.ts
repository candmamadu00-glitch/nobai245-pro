import { getSafetySettings, blockUserPairing, unblockUserPairing, listMyBlockedUsers, reportRideCheckIncident } from '../services/safetyService';
import { createNotificationHandlers } from '../controllers/NotificationInboxController';
import { buildAndBroadcastSos } from '../controllers/AdminSosController';
import { prisma } from '../config/prisma';
import { verifyAndSettlePaymentIntent } from '../services/mobileMoneyService';
import { Router } from 'express';
import { PassengerAuthController } from '../controllers/PassengerAuthController';
import { TicketController } from '../controllers/TicketController';
import { MobileSyncController } from '../controllers/MobileSyncController';
import { recordTesterActivity } from '../services/appTesterTracker';
import { upload } from '../config/multer';
import { authenticate, authorizeRole } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import {
  registerPassengerSchema,
  loginPassengerSchema,
  updatePassengerPaymentSchema,
  updateDeviceTokenSchema,
  estimateRideSchema,
  googleSignInSchema,
  completeGoogleRegistrationSchema
} from '../schemas/authSchemas';
import { estimateRidePrice, getRideChatHistory, rateRide, cancelRide, getPassengerActiveRide } from '../controllers/rideController';

const passengerRoutes = Router();
const authController = new PassengerAuthController();
const ticketController = new TicketController();
const mobileSyncController = new MobileSyncController();

// 🛡️ Middleware flexível para avatar do passageiro
const handlePassengerAvatarUpload = upload.fields([
  { name: 'profilePicture', maxCount: 1 },
  { name: 'avatar', maxCount: 1 },
  { name: 'photo', maxCount: 1 },
  { name: 'file', maxCount: 1 },
]);

// -----------------------------------------------------------------------------
// 🟢 ROTAS PÚBLICAS
// -----------------------------------------------------------------------------
passengerRoutes.post('/register', validate(registerPassengerSchema), (req, res) => authController.register(req, res));
passengerRoutes.post('/request-otp', (req, res) => authController.requestOTP(req, res));
passengerRoutes.post('/forgot-password', (req, res) => authController.requestOTP(req, res));
passengerRoutes.post('/verify-otp', (req, res) => authController.verifyOTP(req, res));
passengerRoutes.post('/reset-password', (req, res) => authController.resetPassword(req, res));

passengerRoutes.post('/login', validate(loginPassengerSchema), (req, res) => authController.login(req, res));
passengerRoutes.post('/refresh-token', (req, res) => authController.refreshToken(req, res));
passengerRoutes.post('/payments/initiate', authenticate, authorizeRole(['PASSENGER']), (req, res) => authController.initiatePayment(req, res));

// 🛡️ Autenticação Google
passengerRoutes.post('/auth/google', validate(googleSignInSchema), (req, res) => authController.googleSignIn(req, res));
passengerRoutes.post('/google-login', validate(googleSignInSchema), (req, res) => authController.googleSignIn(req, res));
passengerRoutes.post('/auth/google/complete', validate(completeGoogleRegistrationSchema), (req, res) => authController.completeGoogleRegistration(req, res));

// -----------------------------------------------------------------------------
// 🔒 ROTAS PROTEGIDAS (EXCLUSIVAS PARA PASSAGEIROS)
// -----------------------------------------------------------------------------
passengerRoutes.use(authenticate, authorizeRole(['PASSENGER']));

passengerRoutes.get('/profile', (req, res) => authController.getProfile(req, res));

// 📊 Telemetria de Testes Google Play (App Passageiro)
passengerRoutes.post('/test-ping', async (req, res) => {
  const userId = req.user?.id;
  if (userId) {
    await recordTesterActivity({
      appType: 'PASSENGER',
      userId,
      platform: req.body?.platform,
      appVersion: req.body?.appVersion,
      locale: req.body?.locale,
    });
  }
  res.json({ ok: true, appType: 'PASSENGER', recordedAt: new Date().toISOString() });
});

passengerRoutes.put('/me', handlePassengerAvatarUpload, (req, res) => authController.updateProfile(req, res));
passengerRoutes.get('/finance', (req, res) => authController.getFinance(req, res));
passengerRoutes.post('/wallet/recharge', (req, res) => authController.rechargeWallet(req, res));
passengerRoutes.get('/payments/status/:reference', async (req, res) => {
  try {
    const result = await verifyAndSettlePaymentIntent(String(req.params.reference));
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'Erro ao consultar pagamento.' });
  }
});
passengerRoutes.get('/active-ride', (req, res) => getPassengerActiveRide(req, res));
passengerRoutes.get('/rides', (req, res) => authController.getRideHistory(req, res));
passengerRoutes.get('/rides/:rideId/chat', (req, res) => getRideChatHistory(req, res));
passengerRoutes.get('/emergency-contacts', (req, res) => authController.getEmergencyContacts(req, res));
passengerRoutes.post('/emergency-contacts', (req, res) => authController.addEmergencyContact(req, res));
passengerRoutes.put('/payment-method', validate(updatePassengerPaymentSchema), (req, res) => authController.updatePaymentMethod(req, res));
passengerRoutes.put('/device-token', validate(updateDeviceTokenSchema), (req, res) => authController.updateDeviceToken(req, res));

// Histórico de Comunicados Push
const passengerInbox = createNotificationHandlers('PASSENGER');
passengerRoutes.get('/notifications', (req, res) => passengerInbox.list(req, res));
passengerRoutes.get('/notifications/unread-count', (req, res) => passengerInbox.unreadCount(req, res));
passengerRoutes.patch('/notifications/read-all', (req, res) => passengerInbox.markAllRead(req, res));
passengerRoutes.get('/notifications/:messageId', (req, res) => passengerInbox.detail(req, res));
passengerRoutes.patch('/notifications/:messageId/read', (req, res) => passengerInbox.markRead(req, res));
passengerRoutes.post('/estimate', validate(estimateRideSchema), (req, res) => estimateRidePrice(req, res));
passengerRoutes.post('/coupons/validate', (req, res) => mobileSyncController.validateCoupon(req, res));
passengerRoutes.get('/rewards', (req, res) => authController.getRewards(req, res));
passengerRoutes.get('/promotions', (req, res) => mobileSyncController.getActivePromotions(req, res));
passengerRoutes.get('/corporate-status', (req, res) => mobileSyncController.getCorporateStatus(req, res));
passengerRoutes.post('/rides/rate', (req, res) => rateRide(req, res));
passengerRoutes.post('/rides/cancel', (req, res) => cancelRide(req, res));

// 🚨 Alerta de Emergência SOS (Fallback HTTP + Painel Admin em Tempo Real)
passengerRoutes.post('/sos', async (req: any, res) => {
  try {
    const userId = req.user?.id;
    const { rideId, latitude, longitude } = req.body || {};
    const lat = Number(latitude);
    const lng = Number(longitude);

    if (!userId || isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Coordenadas de emergência inválidas.' });
    }

    let validRideId = typeof rideId === 'string' && /^[0-9a-fA-F-]{36}$/.test(rideId) ? rideId : null;
    let linkedDriverId: string | null = null;

    if (validRideId) {
      const rideRow = await prisma.ride.findUnique({ where: { id: validRideId }, select: { driverId: true } });
      linkedDriverId = rideRow?.driverId || null;
    } else {
      const activeRide = await prisma.ride.findFirst({
        where: { passengerId: userId, status: { in: ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'] } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, driverId: true },
      });
      if (activeRide) {
        validRideId = activeRide.id;
        linkedDriverId = activeRide.driverId || null;
      }
    }

    const alert = await prisma.sosAlert.create({
      data: {
        rideId: validRideId,
        userType: 'PASSENGER' as any,
        passengerId: userId,
        driverId: linkedDriverId,
        lat,
        lng,
        status: 'ACTIVE',
      },
    });

    const io = req.app.get('io');
    await buildAndBroadcastSos(io, alert.id);

    return res.status(201).json({ success: true, alertId: alert.id });
  } catch (err) {
    console.error('❌ [HTTP_SOS_ERROR]', err);
    return res.status(500).json({ error: 'Erro ao registrar alerta de emergência.' });
  }
});



passengerRoutes.delete('/me', (req, res) => authController.deleteAccount(req, res));

// Chamados de Suporte
passengerRoutes.get('/tickets/me', (req, res) => ticketController.getMyTickets(req, res));
passengerRoutes.post('/tickets', (req, res) => ticketController.create(req, res));
passengerRoutes.post('/tickets/:ticketId/reply', (req, res) => ticketController.reply(req, res));

// 🛡️ Segurança Proativa (RideCheck), Bloqueio Pessoal de Motoristas & Contatos
passengerRoutes.get('/safety-config', async (_req, res) => {
  const cfg = await getSafetySettings();
  return res.json({ success: true, config: cfg });
});

passengerRoutes.post('/ridecheck', async (_req: any, res) => { return res.status(200).json({ success: true, disabled: true }); });
passengerRoutes.post('/ridecheck-disabled', async (req: any, res) => {
  try {
    const userId = req.user?.id;
    const { rideId, alertType, latitude, longitude, details } = req.body || {};
    const alert = await reportRideCheckIncident({
      io: req.app.get('io'),
      rideId,
      userId,
      userType: 'PASSENGER',
      alertType: alertType || 'RIDECHECK_DEVIATION',
      lat: Number(latitude || 0),
      lng: Number(longitude || 0),
      details,
    });
    return res.status(201).json({ success: true, alertId: alert.id });
  } catch (err) {
    console.error('❌ [PASSENGER_RIDECHECK_ERROR]', err);
    return res.status(500).json({ error: 'Falha ao registrar verificação de segurança.' });
  }
});

passengerRoutes.get('/blocked-drivers', async (_req: any, res) => { return res.json({ success: true, blocks: [] }); });
passengerRoutes.get('/blocked-drivers-disabled', async (req: any, res) => {
  try {
    const list = await listMyBlockedUsers(req.user?.id, 'PASSENGER');
    return res.json({ success: true, blocks: list });
  } catch {
    return res.status(500).json({ error: 'Erro ao listar motoristas bloqueados.' });
  }
});

passengerRoutes.post('/blocked-drivers', async (_req: any, res) => { return res.status(200).json({ success: true, disabled: true }); });
passengerRoutes.post('/blocked-drivers-disabled', async (req: any, res) => {
  try {
    const { driverId, rideId, reason } = req.body || {};
    if (!driverId) return res.status(400).json({ error: 'ID do motorista obrigatório.' });
    const block = await blockUserPairing({
      blockerId: req.user?.id,
      blockerType: 'PASSENGER',
      blockedId: String(driverId),
      blockedType: 'DRIVER',
      rideId: rideId ? String(rideId) : null,
      reason: reason ? String(reason) : 'Preferência pessoal do passageiro',
    });
    return res.status(201).json({ success: true, block });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Erro ao bloquear pareamento.' });
  }
});

passengerRoutes.delete('/blocked-drivers/:driverId', async (req: any, res) => {
  try {
    await unblockUserPairing(req.user?.id, String(req.params.driverId));
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Erro ao desbloquear motorista.' });
  }
});

passengerRoutes.delete('/emergency-contacts/:contactId', async (req: any, res) => {
  try {
    await prisma.emergencyContact.deleteMany({
      where: { id: String(req.params.contactId), passengerId: req.user?.id },
    });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Erro ao remover contato de emergência.' });
  }
});

export { passengerRoutes };
export default passengerRoutes;