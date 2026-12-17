CREATE TABLE IF NOT EXISTS "BroadcastMessage" (
    "id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" TEXT NOT NULL,
    "category" VARCHAR(30) NOT NULL DEFAULT 'AVISO',
    "targetGroup" VARCHAR(40) NOT NULL,
    "audienceCount" INTEGER NOT NULL DEFAULT 0,
    "pushDevices" INTEGER NOT NULL DEFAULT 0,
    "sentByAdminId" UUID,
    "sentByName" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BroadcastMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BroadcastRecipient" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "userType" VARCHAR(20) NOT NULL,
    "userId" UUID NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BroadcastRecipient_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BroadcastMessage_createdAt_idx" ON "BroadcastMessage"("createdAt");
CREATE INDEX IF NOT EXISTS "BroadcastRecipient_userType_userId_readAt_idx" ON "BroadcastRecipient"("userType", "userId", "readAt");
CREATE INDEX IF NOT EXISTS "BroadcastRecipient_userType_userId_createdAt_idx" ON "BroadcastRecipient"("userType", "userId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "BroadcastRecipient_messageId_userType_userId_key" ON "BroadcastRecipient"("messageId", "userType", "userId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'BroadcastRecipient_messageId_fkey'
  ) THEN
    ALTER TABLE "BroadcastRecipient"
      ADD CONSTRAINT "BroadcastRecipient_messageId_fkey"
      FOREIGN KEY ("messageId") REFERENCES "BroadcastMessage"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;