CREATE TABLE "agent_cron_jobs" (
    "id"          TEXT         NOT NULL,
    "orgId"       TEXT         NOT NULL,
    "projectId"   TEXT         NOT NULL,
    "agentUserId" TEXT         NOT NULL,
    "name"        TEXT         NOT NULL,
    "description" TEXT,
    "cronExpr"    TEXT         NOT NULL,
    "timezone"    TEXT,
    "enabled"     BOOLEAN      NOT NULL DEFAULT true,
    "agentRole"   "AgentRole"  NOT NULL DEFAULT 'DOER',
    "prompt"      TEXT         NOT NULL,
    "providerKey" TEXT,
    "model"       TEXT,
    "lastRunAt"   TIMESTAMP(3),
    "nextRunAt"   TIMESTAMP(3),
    "lastStatus"  TEXT,
    "lastError"   TEXT,
    "runCount"    INTEGER      NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_cron_jobs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "agent_cron_jobs_orgId_idx"         ON "agent_cron_jobs"("orgId");
CREATE INDEX "agent_cron_jobs_orgId_enabled_idx"  ON "agent_cron_jobs"("orgId", "enabled");

ALTER TABLE "agent_cron_jobs"
    ADD CONSTRAINT "agent_cron_jobs_orgId_fkey"
        FOREIGN KEY ("orgId")       REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "agent_cron_jobs_projectId_fkey"
        FOREIGN KEY ("projectId")   REFERENCES "projects"("id")       ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "agent_cron_jobs_agentUserId_fkey"
        FOREIGN KEY ("agentUserId") REFERENCES "users"("id")          ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "agent_cron_jobs_createdById_fkey"
        FOREIGN KEY ("createdById") REFERENCES "users"("id")          ON DELETE SET NULL ON UPDATE CASCADE;
