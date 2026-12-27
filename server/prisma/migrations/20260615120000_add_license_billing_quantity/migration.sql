-- Add license key, billing period, and quantity tracking to subscriptions
ALTER TABLE "subscriptions"
  ADD COLUMN "licenseKey"    TEXT UNIQUE,
  ADD COLUMN "billingPeriod" TEXT NOT NULL DEFAULT 'ANNUAL',
  ADD COLUMN "quantity"      INTEGER NOT NULL DEFAULT 0;

-- Add quantity and billing period to payment history
ALTER TABLE "subscription_payments"
  ADD COLUMN "quantity"      INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "billingPeriod" TEXT NOT NULL DEFAULT 'ANNUAL';
