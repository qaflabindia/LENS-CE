ALTER TABLE "professional_identity_objects"
ADD COLUMN "publishedToExchange" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "exchangeHandle" TEXT,
ADD COLUMN "exchangePublishedAt" TIMESTAMP(3),
ADD COLUMN "profileNonce" TEXT,
ADD COLUMN "profileDltHash" TEXT,
ADD COLUMN "profileDltAnchorTxId" TEXT;

UPDATE "professional_identity_objects"
SET "profileNonce" = md5("did" || ':' || "id" || ':' || "createdAt"::text)
WHERE "profileNonce" IS NULL;

ALTER TABLE "professional_identity_objects"
ALTER COLUMN "profileNonce" SET NOT NULL;

CREATE UNIQUE INDEX "professional_identity_objects_exchangeHandle_key" ON "professional_identity_objects"("exchangeHandle");
CREATE UNIQUE INDEX "professional_identity_objects_profileNonce_key" ON "professional_identity_objects"("profileNonce");
CREATE INDEX "professional_identity_objects_publishedToExchange_idx" ON "professional_identity_objects"("publishedToExchange");
