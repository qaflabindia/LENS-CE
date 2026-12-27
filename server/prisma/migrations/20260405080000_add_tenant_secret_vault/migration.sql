CREATE TABLE "tenant_secret_vault_entries" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "secretKey" TEXT NOT NULL,
    "cipherText" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "authTag" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_secret_vault_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "tenant_secret_vault_entries_orgId_secretKey_key" ON "tenant_secret_vault_entries"("orgId", "secretKey");
CREATE INDEX "tenant_secret_vault_entries_orgId_idx" ON "tenant_secret_vault_entries"("orgId");

ALTER TABLE "tenant_secret_vault_entries" ADD CONSTRAINT "tenant_secret_vault_entries_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
