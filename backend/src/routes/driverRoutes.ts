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

export { driverRoutes };
export default driverRoutes;