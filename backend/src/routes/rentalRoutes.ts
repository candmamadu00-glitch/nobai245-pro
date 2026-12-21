import {
  passengerGetMessages,
  passengerSendMessage,
  driverGetMessages,
  driverSendMessage,
  passengerGetPaymentOptions,
  passengerInitPayment,
  passengerSelectCashMode,
  passengerVerifyPayment,
  driverConfirmCashHold,
  driverVerifyPickupPin,
  passengerCompleteRental,
  openRentalDispute,
  reportBypassAttempt,
  adminListMessages,
  adminResolveDispute,
} from '../controllers/RentalEscrowController';
import { Router } from 'express';
import { authenticate, authorizeRole } from '../middlewares/authMiddleware';
import {
  getRentalConfig,
  getPublicCatalog,
  listPublicVehicles,
  listDriverVehicles,
  createDriverVehicle,
  updateDriverVehicle,
  deleteDriverVehicle,
  listDriverRentalRequests,
  driverSendOffer,
  driverAcceptRequest,
  driverDeclineRequest,
  driverCompleteRequest,
  listPassengerRentalRequests,
  createPassengerRentalRequest,
  passengerCounterOffer,
  passengerAcceptOffer,
  passengerCancelRequest,
  adminOverview,
  adminUpdateConfig,
  adminListCatalog,
  adminCreateCatalogModel,
  adminUpdateCatalogModel,
  adminDeleteCatalogModel,
  adminListVehicles,
  adminUpdateVehicleStatus,
  adminUpdateVehicle,
  adminDeleteVehicle,
  adminListRequests,
  adminExtendRequest,
  adminResetPickupPin,
  adminCancelRequest,
  adminListRentalAuditLogs,
} from '../controllers/RentalController';

export const rentalRoutes = Router();

// Rotas públicas (preços de referência, catálogo 3D e vitrine aprovada sem contatos)
rentalRoutes.get('/config', getRentalConfig);
rentalRoutes.get('/catalog', getPublicCatalog);
rentalRoutes.get('/vehicles', listPublicVehicles);

// Rotas do Motorista / Proprietário
rentalRoutes.get('/driver/vehicles', authenticate, listDriverVehicles);
rentalRoutes.post('/driver/vehicles', authenticate, createDriverVehicle);
rentalRoutes.patch('/driver/vehicles/:id', authenticate, updateDriverVehicle);
rentalRoutes.delete('/driver/vehicles/:id', authenticate, deleteDriverVehicle);
rentalRoutes.get('/driver/requests', authenticate, listDriverRentalRequests);
rentalRoutes.post('/driver/requests/:id/offer', authenticate, driverSendOffer);
rentalRoutes.post('/driver/requests/:id/accept', authenticate, driverAcceptRequest);
rentalRoutes.post('/driver/requests/:id/decline', authenticate, driverDeclineRequest);
rentalRoutes.post('/driver/requests/:id/complete', authenticate, driverCompleteRequest);

// Rotas do Passageiro
rentalRoutes.get('/passenger/requests', authenticate, listPassengerRentalRequests);
rentalRoutes.post('/passenger/requests', authenticate, createPassengerRentalRequest);
rentalRoutes.post('/passenger/requests/:id/counter', authenticate, passengerCounterOffer);
rentalRoutes.post('/passenger/requests/:id/accept', authenticate, passengerAcceptOffer);
rentalRoutes.post('/passenger/requests/:id/cancel', authenticate, passengerCancelRequest);

// Rotas do Painel Admin
rentalRoutes.get('/admin/overview', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'FINANCE']), adminOverview);
rentalRoutes.put('/admin/config', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminUpdateConfig);
rentalRoutes.get('/admin/catalog', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminListCatalog);
rentalRoutes.post('/admin/catalog', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminCreateCatalogModel);
rentalRoutes.patch('/admin/catalog/:id', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminUpdateCatalogModel);
rentalRoutes.delete('/admin/catalog/:id', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminDeleteCatalogModel);
rentalRoutes.get('/admin/vehicles', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminListVehicles);
rentalRoutes.patch('/admin/vehicles/:id/status', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminUpdateVehicleStatus);
rentalRoutes.patch('/admin/vehicles/:id', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminUpdateVehicle);
rentalRoutes.delete('/admin/vehicles/:id', authenticate, authorizeRole(['SUPER_ADMIN']), adminDeleteVehicle);
rentalRoutes.get('/admin/requests', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'FINANCE']), adminListRequests);
rentalRoutes.post('/admin/requests/:id/extend', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminExtendRequest);
rentalRoutes.post('/admin/requests/:id/reset-pin', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminResetPickupPin);
rentalRoutes.post('/admin/requests/:id/cancel', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR']), adminCancelRequest);
rentalRoutes.get('/admin/audit-logs', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'FINANCE']), adminListRentalAuditLogs);

// Chat interno mascarado + Pagamento / Custódia / Trava em Dinheiro / PIN / Disputas
rentalRoutes.get('/driver/requests/:id/messages', authenticate, driverGetMessages);
rentalRoutes.post('/driver/requests/:id/messages', authenticate, driverSendMessage);
rentalRoutes.post('/driver/requests/:id/confirm-cash-hold', authenticate, driverConfirmCashHold);
rentalRoutes.post('/driver/requests/:id/verify-pin', authenticate, driverVerifyPickupPin);
rentalRoutes.post('/driver/requests/:id/dispute', authenticate, openRentalDispute);
rentalRoutes.post('/driver/requests/:id/report-bypass', authenticate, reportBypassAttempt);

rentalRoutes.get('/passenger/requests/:id/messages', authenticate, passengerGetMessages);
rentalRoutes.post('/passenger/requests/:id/messages', authenticate, passengerSendMessage);
rentalRoutes.get('/passenger/requests/:id/payment-options', authenticate, passengerGetPaymentOptions);
rentalRoutes.post('/passenger/requests/:id/pay', authenticate, passengerInitPayment);
rentalRoutes.post('/passenger/requests/:id/select-cash', authenticate, passengerSelectCashMode);
rentalRoutes.post('/passenger/requests/:id/verify-payment', authenticate, passengerVerifyPayment);
rentalRoutes.post('/passenger/requests/:id/complete', authenticate, passengerCompleteRental);
rentalRoutes.post('/passenger/requests/:id/dispute', authenticate, openRentalDispute);
rentalRoutes.post('/passenger/requests/:id/report-bypass', authenticate, reportBypassAttempt);

rentalRoutes.get('/admin/requests/:id/messages', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'FINANCE']), adminListMessages);
rentalRoutes.post('/admin/requests/:id/resolve-dispute', authenticate, authorizeRole(['SUPER_ADMIN', 'FINANCE']), adminResolveDispute);
