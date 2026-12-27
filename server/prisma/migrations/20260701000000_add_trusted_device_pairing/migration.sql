CREATE TABLE "trusted_devices" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "deviceIdentifier" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'ios',
    "publicKey" TEXT NOT NULL,
    "credentialHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AUTHORIZED',
    "pairedById" TEXT NOT NULL,
    "pairedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),

    CONSTRAINT "trusted_devices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "device_pairing_codes" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_pairing_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "trusted_devices_credentialHash_key" ON "trusted_devices"("credentialHash");
CREATE UNIQUE INDEX "trusted_devices_orgId_deviceIdentifier_key" ON "trusted_devices"("orgId", "deviceIdentifier");
CREATE INDEX "trusted_devices_orgId_status_idx" ON "trusted_devices"("orgId", "status");
CREATE UNIQUE INDEX "device_pairing_codes_tokenHash_key" ON "device_pairing_codes"("tokenHash");
CREATE INDEX "device_pairing_codes_orgId_expiresAt_idx" ON "device_pairing_codes"("orgId", "expiresAt");

ALTER TABLE "trusted_devices"
ADD CONSTRAINT "trusted_devices_orgId_fkey"
FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "device_pairing_codes"
ADD CONSTRAINT "device_pairing_codes_orgId_fkey"
FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
