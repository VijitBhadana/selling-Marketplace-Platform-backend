-- Razorpay online payments (additive; nothing existing changes).
DO $$ BEGIN
    CREATE TYPE "OnlinePaymentStatus" AS ENUM ('CREATED', 'PAID');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "payments" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "OnlinePaymentStatus" NOT NULL DEFAULT 'CREATED',
    "razorpayOrderId" TEXT NOT NULL,
    "razorpayPaymentId" TEXT,
    "plan" JSONB NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "orderIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastError" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payments_razorpayOrderId_key" ON "payments"("razorpayOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "payments_razorpayPaymentId_key" ON "payments"("razorpayPaymentId");
CREATE INDEX IF NOT EXISTS "payments_buyerId_status_idx" ON "payments"("buyerId", "status");
