-- Shared Rides (Corrida Partilhada) - Additive only, non-breaking
ALTER TABLE "SystemConfig"
  ADD COLUMN IF NOT EXISTS "sharedRidesEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "sharedDiscountPercent" INTEGER NOT NULL DEFAULT 35,
  ADD COLUMN IF NOT EXISTS "sharedMaxSeatsPerBooking" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "sharedMaxPickupDetourKm" DOUBLE PRECISION NOT NULL DEFAULT 1.8,
  ADD COLUMN IF NOT EXISTS "sharedMaxDetourMinutes" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "sharedWaitLimitMinutes" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "sharedAllowedCategories" TEXT[] NOT NULL DEFAULT ARRAY['TAXI','PARTICULAR']::TEXT[];

ALTER TABLE "Driver"
  ADD COLUMN IF NOT EXISTS "acceptsSharedRides" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "SharedTripGroup" (
  "id" UUID NOT NULL,
  "driverId" UUID NOT NULL,
  "vehicleType" "VehicleType" NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  "maxSeats" INTEGER NOT NULL DEFAULT 4,
  "seatsOccupied" INTEGER NOT NULL DEFAULT 0,
  "acceptingMore" BOOLEAN NOT NULL DEFAULT true,
  "originLat" DOUBLE PRECISION NOT NULL,
  "originLng" DOUBLE PRECISION NOT NULL,
  "destinationLat" DOUBLE PRECISION NOT NULL,
  "destinationLng" DOUBLE PRECISION NOT NULL,
  "routeBearingDeg" DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "SharedTripGroup_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SharedTripGroup_driverId_status_idx"
  ON "SharedTripGroup"("driverId", "status");
CREATE INDEX IF NOT EXISTS "SharedTripGroup_status_acceptingMore_idx"
  ON "SharedTripGroup"("status", "acceptingMore");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SharedTripGroup_driverId_fkey'
  ) THEN
    ALTER TABLE "SharedTripGroup"
      ADD CONSTRAINT "SharedTripGroup_driverId_fkey"
      FOREIGN KEY ("driverId") REFERENCES "Driver"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "Ride"
  ADD COLUMN IF NOT EXISTS "isShared" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "sharedGroupId" UUID,
  ADD COLUMN IF NOT EXISTS "seatsRequested" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "sharedDiscountPercent" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "stopOrder" INTEGER;

CREATE INDEX IF NOT EXISTS "Ride_sharedGroupId_idx"
  ON "Ride"("sharedGroupId");
CREATE INDEX IF NOT EXISTS "Ride_isShared_status_idx"
  ON "Ride"("isShared", "status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Ride_sharedGroupId_fkey'
  ) THEN
    ALTER TABLE "Ride"
      ADD CONSTRAINT "Ride_sharedGroupId_fkey"
      FOREIGN KEY ("sharedGroupId") REFERENCES "SharedTripGroup"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;