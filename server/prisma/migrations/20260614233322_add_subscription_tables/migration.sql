-- CreateTable
CREATE TABLE "subscriptions" (
    "id"                  TEXT NOT NULL,
    "orgId"               TEXT NOT NULL,
    "plan"                TEXT NOT NULL DEFAULT 'FREE',
    "status"              TEXT NOT NULL DEFAULT 'ACTIVE',
    "paidSeats"           INTEGER NOT NULL DEFAULT 0,
    "amountPaise"         INTEGER,
    "currency"            TEXT NOT NULL DEFAULT 'INR',
    "razorpayOrderId"     TEXT,
    "razorpayPaymentId"   TEXT,
    "razorpaySignature"   TEXT,
    "periodStart"         TIMESTAMP(3),
    "periodEnd"           TIMESTAMP(3),
    "cancelledAt"         TIMESTAMP(3),
    "termsVersion"        TEXT,
    "termsAcceptedAt"     TIMESTAMP(3),
    "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"           TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_payments" (
    "id"                  TEXT NOT NULL,
    "orgId"               TEXT NOT NULL,
    "subscriptionId"      TEXT NOT NULL,
    "razorpayOrderId"     TEXT NOT NULL,
    "razorpayPaymentId"   TEXT,
    "razorpaySignature"   TEXT,
    "amountPaise"         INTEGER NOT NULL,
    "currency"            TEXT NOT NULL DEFAULT 'INR',
    "paidSeats"           INTEGER NOT NULL,
    "status"              TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"           TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_orgId_key" ON "subscriptions"("orgId");

-- CreateIndex
CREATE INDEX "subscription_payments_orgId_idx" ON "subscription_payments"("orgId");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_orgId_fkey"
    FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_subscriptionId_fkey"
    FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
