import { Router } from 'express';
import { authenticate, authorizeRole } from '../middlewares/authMiddleware';
import { upload } from '../config/multer';
import { 
  requestRide,
  getRidePaymentStatus, 
  estimateRidePrice, 
  acceptRide,
  driverArrived,
  startRide,
  finishRide,
  cancelRide, 
  getRideChatHistory, 
  uploadChatAudio,
  rateRide,
  getPassengerActiveRide,
  getDriverActiveRide
} from '../controllers/rideController';
import {
  getSharedPolicy,
  getDriverSharedGroup,
  toggleDriverSharedGroup,
  getDriverSharedPreference,
  updateDriverSharedPreference,
} from '../controllers/sharedRideController';

const rideRoutes = Router();

// -----------------------------------------------------------------------------
// ROTAS DE PASSAGEIRO
// -----------------------------------------------------------------------------
// -----------------------------------------------------------------------------
// ROTAS DE CORRIDA PARTILHADA (SHARED RIDES)
// -----------------------------------------------------------------------------
rideRoutes.get('/shared/policy', authenticate, getSharedPolicy);
rideRoutes.get('/shared/group', authenticate, authorizeRole(['DRIVER']), getDriverSharedGroup);
rideRoutes.patch('/shared/group/toggle', authenticate, authorizeRole(['DRIVER']), toggleDriverSharedGroup);
rideRoutes.get('/shared/preference', authenticate, authorizeRole(['DRIVER']), getDriverSharedPreference);
rideRoutes.patch('/shared/preference', authenticate, authorizeRole(['DRIVER']), updateDriverSharedPreference);

rideRoutes.get('/active', authenticate, (req: any, res: any) => req.user?.role === 'DRIVER' ? getDriverActiveRide(req, res) : getPassengerActiveRide(req, res));
rideRoutes.post('/request', authenticate, authorizeRole(['PASSENGER']), requestRide);
rideRoutes.get('/:rideId/payment-status', authenticate, getRidePaymentStatus);
rideRoutes.post('/estimate', authenticate, estimateRidePrice);

// -----------------------------------------------------------------------------
// ROTAS DE MOTORISTA
// -----------------------------------------------------------------------------
rideRoutes.post('/accept', authenticate, authorizeRole(['DRIVER']), acceptRide);
rideRoutes.post('/:rideId/arrived', authenticate, authorizeRole(['DRIVER']), driverArrived);
rideRoutes.post('/:rideId/start', authenticate, authorizeRole(['DRIVER']), startRide);
rideRoutes.post('/:rideId/finish', authenticate, authorizeRole(['DRIVER']), finishRide);

// -----------------------------------------------------------------------------
// ROTAS COMPARTILHADAS (PASSAGEIRO & MOTORISTA)
// -----------------------------------------------------------------------------
rideRoutes.post('/cancel', authenticate, cancelRide);
rideRoutes.get('/:rideId/chat', authenticate, getRideChatHistory);
rideRoutes.post('/:rideId/chat/audio', authenticate, upload.single('audio'), uploadChatAudio);
rideRoutes.post('/rate', authenticate, rateRide);

export { rideRoutes };
export default rideRoutes;