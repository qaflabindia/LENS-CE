-- Move MCP server registry from filesystem JSON to Postgres.
-- Eliminates last-writer-wins race in multi-pod deployments.
-- Auth headers are stored as vault key references (vaultedHeaders), never as plaintext.

CREATE TABLE "mcp_server_configs" (
    "id"              TEXT NOT NULL,
    "orgId"           TEXT NOT NULL,
    "name"            TEXT NOT NULL,
    "transport"       TEXT NOT NULL,
    "url"             TEXT,
    "command"         TEXT,
    "args"            JSONB,
    "allowedEnvVars"  JSONB,
    "vaultedHeaders"  JSONB,
    "description"     TEXT,
    "tools"           JSONB,
    "serverInfo"      JSONB,
    "lastConnectedAt" TIMESTAMP(3),
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_server_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mcp_server_configs_orgId_name_key" ON "mcp_server_configs"("orgId", "name");
CREATE INDEX "mcp_server_configs_orgId_idx" ON "mcp_server_configs"("orgId");

ALTER TABLE "mcp_server_configs"
    ADD CONSTRAINT "mcp_server_configs_orgId_fkey"
    FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
