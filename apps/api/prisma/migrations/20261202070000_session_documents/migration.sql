-- CreateEnum
CREATE TYPE "SessionDocumentType" AS ENUM ('CONSENT', 'HEALTH_QUESTIONNAIRE');

-- CreateEnum
CREATE TYPE "SessionDocumentStatus" AS ENUM ('MISSING', 'UPLOADED', 'ON_SITE', 'RECEIVED_ON_SITE');

-- CreateTable
CREATE TABLE "SessionDocument" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "type" "SessionDocumentType" NOT NULL,
    "status" "SessionDocumentStatus" NOT NULL DEFAULT 'MISSING',
    "templateVersion" TEXT,
    "objectKey" TEXT,
    "fileName" TEXT,
    "mimeType" TEXT,
    "sizeBytes" INTEGER,
    "uploadedAt" TIMESTAMP(3),
    "uploadedById" TEXT,
    "receivedAt" TIMESTAMP(3),
    "receivedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SessionDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SessionDocument_sessionId_idx" ON "SessionDocument"("sessionId");

-- CreateIndex
CREATE INDEX "SessionDocument_status_idx" ON "SessionDocument"("status");

-- CreateIndex
CREATE UNIQUE INDEX "SessionDocument_sessionId_type_key" ON "SessionDocument"("sessionId", "type");

-- AddForeignKey
ALTER TABLE "SessionDocument" ADD CONSTRAINT "SessionDocument_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TattooSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
