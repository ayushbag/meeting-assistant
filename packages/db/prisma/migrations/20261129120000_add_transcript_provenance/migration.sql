-- AlterTable
ALTER TABLE "transcripts" ADD COLUMN "provider" TEXT,
ADD COLUMN "model" TEXT,
ADD COLUMN "promptVersion" TEXT,
ADD COLUMN "audioSha256" TEXT;
