-- AlterTable
ALTER TABLE "ArtistProfile" ADD COLUMN "hourlyRatePln" INTEGER;

-- CreateTable
CREATE TABLE "PricingSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "sizeBaseSmall" INTEGER NOT NULL DEFAULT 250,
    "sizeBaseMedium" INTEGER NOT NULL DEFAULT 450,
    "sizeBaseLarge" INTEGER NOT NULL DEFAULT 800,
    "sizeBaseSleeve" INTEGER NOT NULL DEFAULT 1200,
    "sizeBaseDefault" INTEGER NOT NULL DEFAULT 350,
    "colorMult" DOUBLE PRECISION NOT NULL DEFAULT 1.2,
    "styleMultipliers" JSONB NOT NULL DEFAULT '{}',
    "partHardMult" DOUBLE PRECISION NOT NULL DEFAULT 1.15,
    "partLargeMult" DOUBLE PRECISION NOT NULL DEFAULT 1.1,
    "sessionsHighPln" INTEGER NOT NULL DEFAULT 1500,
    "sessionsMidPln" INTEGER NOT NULL DEFAULT 900,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PricingSettings_pkey" PRIMARY KEY ("id")
);

-- Seed default row
INSERT INTO "PricingSettings" ("id", "styleMultipliers", "updatedAt")
VALUES (
  'default',
  '{"realizm":1.45,"blackwork":1.25,"tradycyjny":1.2,"neotradicional":1.2,"fineline":1.05,"minimal":1.05,"botaniczny":1.15,"geometryczny":1.15}'::jsonb,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;
