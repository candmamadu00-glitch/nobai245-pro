import { prisma } from '../config/prisma';
import { createNotificationHandlers } from '../controllers/NotificationInboxController';
import { getSafetySettings, blockUserPairing, unblockUserPairing, listMyBlockedUsers, reportRideCheckIncident } from '../services/safetyService';
import { Router } from 'express';
import { DriverAuthController } from '../controllers/DriverAuthController';
import { TicketController } from '../controllers/TicketController';
import { MobileSyncController } from '../controllers/MobileSyncController';
import { recordTesterActivity } from '../services/appTesterTracker';
import { upload } from '../config/multer';
import { authenticate, authorizeRole } from '../middlewares/authMiddleware';
import { validate } from '../middlewares/validateMiddleware';
import {
  loginDriverSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateDriverPaymentSchema,
  updateDeviceTokenSchema,
  requestProfileUpdateSchema,
} from '../schemas/authSchemas';
import { 
  getDriverActiveRide,
  acceptRide, 
  driverArrived, 
  startRide, 
  finishRide, 
  cancelRide, 
  getRideChatHistory, 
  uploadChatAudio, 
  rateRide 
} from '../controllers/rideController';
import { claimRechargeByTxId } from '../controllers/WalletController';

const driverRoutes = Router();
const authController = new DriverAuthController();
const ticketController = new TicketController();
const mobileSyncController = new MobileSyncController();

// 🛡️ Middleware flexível para uploads de foto de perfil
const handleProfilePictureUpload = upload.fields([
  { name: 'profilePicture', maxCount: 1 },
  { name: 'photo', maxCount: 1 },
  { name: 'file', maxCount: 1 },
  { name: 'image', maxCount: 1 },
]);

// -----------------------------------------------------------------------------
// 🟢 ROTAS PÚBLICAS (AUTENTICAÇÃO & RECUPERAÇÃO)
// -----------------------------------------------------------------------------

// 🚀 CADASTRO FLEXIBILIZADO: Aceita todas as variações de nomes de arquivo do App
driverRoutes.post(
  '/register',
  upload.fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'profilePicture', maxCount: 1 },
    { name: 'photo', maxCount: 1 },
    { name: 'licenseFront', maxCount: 1 },
    { name: 'documentFront', maxCount: 1 },
    { name: 'cnhPhoto', maxCount: 1 },
    { name: 'document', maxCount: 1 },
    { name: 'licenseBack', maxCount: 1 },
    { name: 'documentBack', maxCount: 1 },
    { name: 'vehiclePhoto', maxCount: 1 },
  ]),
  (req, res) => authController.register(req, res)
);

driverRoutes.post('/login', validate(loginDriverSchema), (req, res) => authController.login(req, res));
driverRoutes.post('/refresh-token', (req, res) => authController.refreshToken(req, res));
driverRoutes.post('/request-registration-otp', validate(forgotPasswordSchema), (req, res) => authController.requestRegistrationOtp(req, res));
driverRoutes.post('/forgot-password', validate(forgotPasswordSchema), (req, res) => authController.forgotPassword(req, res));

driverRoutes.post('/reset-password', validate(resetPasswordSchema), (req, res) => authController.resetPassword(req, res));

// -----------------------------------------------------------------------------
// 🔒 ROTAS PROTEGIDAS (EXCLUSIVAS PARA MOTORISTAS)
// -----------------------------------------------------------------------------
driverRoutes.use(authenticate, authorizeRole(['DRIVER']));

// 👤 Perfil e Conta
driverRoutes.get('/profile', (req, res) => authController.getProfile(req, res));
driverRoutes.patch('/profile/picture', handleProfilePictureUpload, (req, res) => authController.updateProfilePicture(req, res));
driverRoutes.patch('/profile-picture', handleProfilePictureUpload, (req, res) => authController.updateProfilePicture(req, res));
driverRoutes.post('/request-update', validate(requestProfileUpdateSchema), (req, res) => authController.requestProfileUpdate(req, res));
driverRoutes.get('/request-update/status', (req, res) => authController.checkPendingRequest(req, res));
driverRoutes.delete('/delete-account', (req, res) => authController.deleteAccount(req, res));

// 💰 Financeiro & Configurações
driverRoutes.get('/finance', (req, res) => authController.getFinance(req, res));
driverRoutes.get('/scale-status', (req, res) => mobileSyncController.getDriverScaleStatus(req, res));

// 📊 Telemetria de Testes Google Play (App Motorista)
driverRoutes.post('/test-ping', async (req, res) => {
  const userId = req.user?.id;
  if (userId) {
    await recordTesterActivity({
      appType: 'DRIVER',
      userId,
      platform: req.body?.platform,
      appVersion: req.body?.appVersion,
      locale: req.body?.locale,
    });
  }
  res.json({ ok: true, appType: 'DRIVER', recordedAt: new Date().toISOString() });
});

driverRoutes.put('/payment-info', validate(updateDriverPaymentSchema), (req, res) => authController.updatePaymentInfo(req, res));
driverRoutes.put('/device-token', validate(updateDeviceTokenSchema), (req, res) => authController.updateDeviceToken(req, res));

// Histórico de Comunicados Push
const driverInbox = createNotificationHandlers('DRIVER');
driverRoutes.get('/notifications', (req, res) => driverInbox.list(req, res));
driverRoutes.get('/notifications/unread-count', (req, res) => driverInbox.unreadCount(req, res));
driverRoutes.patch('/notifications/read-all', (req, res) => driverInbox.markAllRead(req, res));
driverRoutes.get('/notifications/:messageId', (req, res) => driverInbox.detail(req, res));
driverRoutes.patch('/notifications/:messageId/read', (req, res) => driverInbox.markRead(req, res));
driverRoutes.post('/wallet/recharge', (req, res) => authController.rechargeWallet(req, res));
driverRoutes.post('/wallet/claim', (req, res) => claimRechargeByTxId(req, res));

// 🚗 Fluxo de Corridas
driverRoutes.get('/active-ride', (req, res) => getDriverActiveRide(req, res));
driverRoutes.post('/rides/accept', (req, res) => acceptRide(req, res));
driverRoutes.post('/rides/:rideId/arrived', (req, res) => driverArrived(req, res));
driverRoutes.post('/rides/:rideId/start', (req, res) => startRide(req, res));
driverRoutes.post('/rides/:rideId/finish', (req, res) => finishRide(req, res));
driverRoutes.post('/rides/cancel', (req, res) => cancelRide(req, res));

// 💬 Chat da Corrida
driverRoutes.get('/rides/:rideId/chat', (req, res) => getRideChatHistory(req, res));
driverRoutes.post('/rides/:rideId/chat/audio', upload.single('audio'), (req, res) => uploadChatAudio(req, res));

// ⭐ Avaliação & Emergência (SOS)
driverRoutes.post('/rides/rate', (req, res) => rateRide(req, res));
driverRoutes.post('/sos', (req, res) => authController.triggerSos(req, res));

// 🎫 Suporte & Tickets
driverRoutes.post('/tickets', (req, res) => ticketController.create(req, res));
driverRoutes.get('/tickets/my-tickets', (req, res) => ticketController.getMyTickets(req, res));
driverRoutes.post('/tickets/:ticketId/reply', (req, res) => ticketController.reply(req, res));

// 🛡️ Segurança Proativa (RideCheck), Contatos de Emergência & Bloqueio Pessoal
driverRoutes.get('/safety-config', async (_req, res) => {
  const cfg = await getSafetySettings();
  return res.json({ success: true, config: cfg });
});

driverRoutes.post('/ridecheck', async (_req: any, res) => { return res.status(200).json({ success: true, disabled: true }); });
driverRoutes.post('/ridecheck-disabled', async (req: any, res) => {
  try {
    const userId = req.user?.id;
    const { rideId, alertType, latitude, longitude, details } = req.body || {};
    const alert = await reportRideCheckIncident({
      io: req.app.get('io'),
      rideId,
      userId,
      userType: 'DRIVER',
      alertType: alertType || 'RIDECHECK_STOP',
      lat: Number(latitude || 0),
      lng: Number(longitude || 0),
      details,
    });
    return res.status(201).json({ success: true, alertId: alert.id });
  } catch (err) {
    console.error('❌ [DRIVER_RIDECHECK_ERROR]', err);
    return res.status(500).json({ error: 'Falha ao registrar verificação de segurança.' });
  }
});

driverRoutes.get('/emergency-contacts', async (req: any, res) => {
  try {
    const contacts = await prisma.emergencyContact.findMany({
      where: { driverId: req.user?.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, contacts });
  } catch {
    return res.status(500).json({ error: 'Erro ao carregar contatos de emergência.' });
  }
});

driverRoutes.post('/emergency-contacts', async (req: any, res) => {
  try {
    const { name, phone, relationship } = req.body || {};
    if (!name || !phone) return res.status(400).json({ error: 'Nome e telefone são obrigatórios.' });
    const cleanDigits = String(phone).replace(/\D/g, '');
    const formattedPhone = cleanDigits.startsWith('245') ? `+${cleanDigits}` : `+245${cleanDigits}`;
    const contact = await prisma.emergencyContact.create({
      data: {
        driverId: req.user?.id,
        name: String(name).trim().slice(0, 100),
        phone: formattedPhone.slice(0, 20),
        relationship: relationship ? String(relationship).trim().slice(0, 50) : null,
      },
    });
    return res.status(201).json({ success: true, contact });
  } catch {
    return res.status(500).json({ error: 'Erro ao salvar contato de emergência.' });
  }
});

driverRoutes.delete('/emergency-contacts/:contactId', async (req: any, res) => {
  try {
    await prisma.emergencyContact.deleteMany({
      where: { id: String(req.params.contactId), driverId: req.user?.id },
    });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Erro ao remover contato de emergência.' });
  }
});

driverRoutes.get('/blocked-passengers', async (_req: any, res) => { return res.json({ success: true, blocks: [] }); });
driverRoutes.get('/blocked-passengers-disabled', async (req: any, res) => {
  try {
    const list = await listMyBlockedUsers(req.user?.id, 'DRIVER');
    return res.json({ success: true, blocks: list });
  } catch {
    return res.status(500).json({ error: 'Erro ao listar passageiros bloqueados.' });
  }
});

driverRoutes.post('/blocked-passengers', async (_req: any, res) => { return res.status(200).json({ success: true, disabled: true }); });
driverRoutes.post('/blocked-passengers-disabled', async (req: any, res) => {
  try {
    const { passengerId, rideId, reason } = req.body || {};
    if (!passengerId) return res.status(400).json({ error: 'ID do passageiro obrigatório.' });
    const block = await blockUserPairing({
      blockerId: req.user?.id,
      blockerType: 'DRIVER',
      blockedId: String(passengerId),
      blockedType: 'PASSENGER',
      rideId: rideId ? String(rideId) : null,
      reason: reason ? String(reason) : 'Preferência pessoal do motorista',
    });
    return res.status(201).json({ success: true, block });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Erro ao bloquear pareamento.' });
  }
});

driverRoutes.delete('/blocked-passengers/:passengerId', async (req: any, res) => {
  try {
    await unblockUserPairing(req.user?.id, String(req.params.passengerId));
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Erro ao desbloquear passageiro.' });
  }
});

export { driverRoutes };
export default driverRoutes;