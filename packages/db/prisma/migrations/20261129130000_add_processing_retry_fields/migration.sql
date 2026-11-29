-- AlterTable
ALTER TABLE "recordings" ADD COLUMN "processingStage" TEXT,
ADD COLUMN "failureCode" TEXT,
ADD COLUMN "attempt" INTEGER,
ADD COLUMN "maxAttempts" INTEGER,
ADD COLUMN "nextRetryAt" TIMESTAMP(3),
ADD COLUMN "provider" TEXT,
ADD COLUMN "requestId" TEXT;
