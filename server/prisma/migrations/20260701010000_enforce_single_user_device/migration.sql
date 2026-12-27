ALTER TABLE "trusted_devices" RENAME COLUMN "pairedById" TO "userId";
ALTER TABLE "device_pairing_codes" RENAME COLUMN "createdById" TO "userId";

WITH ranked_devices AS (
    SELECT
        "id",
        ROW_NUMBER() OVER (
            PARTITION BY "userId"
            ORDER BY "pairedAt" DESC, "id" DESC
        ) AS device_rank
    FROM "trusted_devices"
    WHERE "status" = 'AUTHORIZED'
)
UPDATE "trusted_devices"
SET
    "status" = 'REVOKED',
    "revokedAt" = COALESCE("revokedAt", CURRENT_TIMESTAMP)
WHERE "id" IN (
    SELECT "id"
    FROM ranked_devices
    WHERE device_rank > 1
);

CREATE INDEX "trusted_devices_userId_idx" ON "trusted_devices"("userId");
CREATE INDEX "device_pairing_codes_userId_expiresAt_idx" ON "device_pairing_codes"("userId", "expiresAt");
CREATE UNIQUE INDEX "trusted_devices_one_authorized_per_user_key"
ON "trusted_devices"("userId")
WHERE "status" = 'AUTHORIZED';

ALTER TABLE "trusted_devices"
ADD CONSTRAINT "trusted_devices_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "device_pairing_codes"
ADD CONSTRAINT "device_pairing_codes_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
