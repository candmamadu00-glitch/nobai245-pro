ALTER TABLE "Driver"
  ADD COLUMN IF NOT EXISTS "vehicleBodyStyle" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "vehicleModel" VARCHAR(80),
  ADD COLUMN IF NOT EXISTS "vehicleYear" INTEGER,
  ADD COLUMN IF NOT EXISTS "hasAirConditioning" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "availableForRental" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "rentalScope" VARCHAR(20) NOT NULL DEFAULT 'BOTH',
  ADD COLUMN IF NOT EXISTS "rentalFuelPolicy" VARCHAR(20) NOT NULL DEFAULT 'CLIENT';

CREATE TABLE IF NOT EXISTS "VehicleCatalogModel" (
  "id" UUID NOT NULL,
  "brand" VARCHAR(50) NOT NULL,
  "model" VARCHAR(80) NOT NULL,
  "bodyStyle" VARCHAR(30) NOT NULL,
  "legacyVehicleType" VARCHAR(30) NOT NULL DEFAULT 'PARTICULAR',
  "defaultSeats" INTEGER NOT NULL DEFAULT 4,
  "defaultAirConditioned" BOOLEAN NOT NULL DEFAULT false,
  "sortOrder" INTEGER NOT NULL DEFAULT 100,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VehicleCatalogModel_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "VehicleCatalogModel_brand_model_key" ON "VehicleCatalogModel"("brand", "model");
CREATE INDEX IF NOT EXISTS "VehicleCatalogModel_bodyStyle_isActive_idx" ON "VehicleCatalogModel"("bodyStyle", "isActive");

CREATE TABLE IF NOT EXISTS "RentalConfig" (
  "id" VARCHAR(50) NOT NULL,
  "bissauDailyPriceXof" INTEGER NOT NULL DEFAULT 50000,
  "regionsDailyPriceXof" INTEGER NOT NULL DEFAULT 75000,
  "minOfferPercent" INTEGER NOT NULL DEFAULT 80,
  "maxOfferPercent" INTEGER NOT NULL DEFAULT 150,
  "commissionPercent" INTEGER NOT NULL DEFAULT 10,
  "maxNegotiationRounds" INTEGER NOT NULL DEFAULT 3,
  "offerExpiryMinutes" INTEGER NOT NULL DEFAULT 60,
  "defaultFuelPolicy" VARCHAR(20) NOT NULL DEFAULT 'CLIENT',
  "allowCustomCategoryPrice" BOOLEAN NOT NULL DEFAULT true,
  "categoryPricesJson" JSONB,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RentalConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "RentalVehicle" (
  "id" UUID NOT NULL,
  "driverId" UUID NOT NULL,
  "category" VARCHAR(30) NOT NULL DEFAULT 'PARTICULAR',
  "bodyStyle" VARCHAR(30) NOT NULL DEFAULT 'SEDAN',
  "brand" VARCHAR(50) NOT NULL,
  "model" VARCHAR(80) NOT NULL,
  "year" INTEGER,
  "plate" VARCHAR(20) NOT NULL,
  "color" VARCHAR(30) NOT NULL,
  "seats" INTEGER NOT NULL DEFAULT 4,
  "hasAirConditioning" BOOLEAN NOT NULL DEFAULT false,
  "withDriver" BOOLEAN NOT NULL DEFAULT true,
  "rentalScope" VARCHAR(20) NOT NULL DEFAULT 'BOTH',
  "fuelPolicy" VARCHAR(20) NOT NULL DEFAULT 'CLIENT',
  "customBissauPrice" INTEGER,
  "customRegionsPrice" INTEGER,
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "isAvailable" BOOLEAN NOT NULL DEFAULT true,
  "approvalStatus" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "notes" VARCHAR(300),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RentalVehicle_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RentalVehicle_plate_key" ON "RentalVehicle"("plate");
CREATE INDEX IF NOT EXISTS "RentalVehicle_driverId_idx" ON "RentalVehicle"("driverId");
CREATE INDEX IF NOT EXISTS "RentalVehicle_approvalStatus_isAvailable_bodyStyle_idx" ON "RentalVehicle"("approvalStatus", "isAvailable", "bodyStyle");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RentalVehicle_driverId_fkey') THEN
    ALTER TABLE "RentalVehicle"
      ADD CONSTRAINT "RentalVehicle_driverId_fkey"
      FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "RentalRequest" (
  "id" UUID NOT NULL,
  "code" VARCHAR(20) NOT NULL,
  "passengerId" UUID NOT NULL,
  "requestMode" VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  "targetVehicleId" UUID,
  "targetDriverId" UUID,
  "acceptedDriverId" UUID,
  "acceptedVehicleId" UUID,
  "desiredBodyStyle" VARCHAR(30) NOT NULL,
  "minSeats" INTEGER NOT NULL DEFAULT 4,
  "needsAirConditioning" BOOLEAN NOT NULL DEFAULT false,
  "scope" VARCHAR(20) NOT NULL,
  "regionName" VARCHAR(80) NOT NULL,
  "pickupAddress" VARCHAR(220) NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "days" INTEGER NOT NULL DEFAULT 1,
  "fuelPolicy" VARCHAR(20) NOT NULL DEFAULT 'CLIENT',
  "withDriver" BOOLEAN NOT NULL DEFAULT true,
  "notes" VARCHAR(400),
  "referenceDailyXof" INTEGER NOT NULL,
  "referenceTotalXof" INTEGER NOT NULL,
  "minAllowedTotalXof" INTEGER NOT NULL,
  "initialOfferXof" INTEGER NOT NULL,
  "currentOfferXof" INTEGER NOT NULL,
  "currentTurn" VARCHAR(16) NOT NULL DEFAULT 'DRIVER',
  "lastOfferBy" VARCHAR(16) NOT NULL DEFAULT 'PASSENGER',
  "lastOfferDriverId" UUID,
  "roundsUsed" INTEGER NOT NULL DEFAULT 1,
  "maxRounds" INTEGER NOT NULL DEFAULT 3,
  "finalPriceXof" INTEGER,
  "commissionPercent" INTEGER NOT NULL DEFAULT 10,
  "commissionAmountXof" INTEGER,
  "driverNetAmountXof" INTEGER,
  "status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "cancelReason" VARCHAR(240),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RentalRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RentalRequest_code_key" ON "RentalRequest"("code");
CREATE INDEX IF NOT EXISTS "RentalRequest_passengerId_status_createdAt_idx" ON "RentalRequest"("passengerId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "RentalRequest_status_desiredBodyStyle_scope_idx" ON "RentalRequest"("status", "desiredBodyStyle", "scope");
CREATE INDEX IF NOT EXISTS "RentalRequest_targetDriverId_status_idx" ON "RentalRequest"("targetDriverId", "status");
CREATE INDEX IF NOT EXISTS "RentalRequest_acceptedDriverId_status_idx" ON "RentalRequest"("acceptedDriverId", "status");

CREATE TABLE IF NOT EXISTS "RentalOffer" (
  "id" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "senderType" VARCHAR(16) NOT NULL,
  "senderId" UUID NOT NULL,
  "driverId" UUID,
  "vehicleId" UUID,
  "amountXof" INTEGER NOT NULL,
  "fuelPolicy" VARCHAR(20),
  "message" VARCHAR(280),
  "roundNumber" INTEGER NOT NULL DEFAULT 1,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RentalOffer_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RentalOffer_requestId_createdAt_idx" ON "RentalOffer"("requestId", "createdAt");
CREATE INDEX IF NOT EXISTS "RentalOffer_driverId_status_idx" ON "RentalOffer"("driverId", "status");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RentalOffer_requestId_fkey') THEN
    ALTER TABLE "RentalOffer"
      ADD CONSTRAINT "RentalOffer_requestId_fkey"
      FOREIGN KEY ("requestId") REFERENCES "RentalRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;