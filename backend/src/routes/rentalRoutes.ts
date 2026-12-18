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
  adminListRequests,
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
rentalRoutes.get('/admin/requests', authenticate, authorizeRole(['SUPER_ADMIN', 'OPERATOR', 'FINANCE']), adminListRequests);