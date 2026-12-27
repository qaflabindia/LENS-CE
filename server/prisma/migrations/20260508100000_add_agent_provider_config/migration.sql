CREATE TABLE "agent_provider_configs" (
    "id"              TEXT NOT NULL,
    "orgId"           TEXT NOT NULL,
    "providerKey"     TEXT NOT NULL,
    "model"           TEXT NOT NULL,
    "enabled"         BOOLEAN NOT NULL DEFAULT true,
    "settings"        JSONB,
    "secretReference" TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_provider_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "agent_provider_configs_orgId_providerKey_key"
    ON "agent_provider_configs"("orgId", "providerKey");

CREATE INDEX "agent_provider_configs_orgId_providerKey_enabled_idx"
    ON "agent_provider_configs"("orgId", "providerKey", "enabled");

ALTER TABLE "agent_provider_configs"
    ADD CONSTRAINT "agent_provider_configs_orgId_fkey"
    FOREIGN KEY ("orgId") REFERENCES "organizations"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
