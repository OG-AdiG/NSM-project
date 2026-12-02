-- CreateEnum
CREATE TYPE "DepositPaymentStatus" AS ENUM ('PENDING', 'PAID', 'EXPIRED', 'FAILED');

-- CreateTable
CREATE TABLE "DepositPayment" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "amountPln" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'pln',
    "status" "DepositPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "stripeCheckoutSessionId" TEXT,
    "stripePaymentIntentId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepositPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DepositPayment_stripeCheckoutSessionId_key" ON "DepositPayment"("stripeCheckoutSessionId");

-- CreateIndex
CREATE INDEX "DepositPayment_sessionId_idx" ON "DepositPayment"("sessionId");

-- CreateIndex
CREATE INDEX "DepositPayment_status_expiresAt_idx" ON "DepositPayment"("status", "expiresAt");

-- AddForeignKey
ALTER TABLE "DepositPayment" ADD CONSTRAINT "DepositPayment_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TattooSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
