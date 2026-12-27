CREATE TYPE "AgentActionStatus" AS ENUM ('EXECUTING', 'COMMITTED', 'FAILED', 'OUTCOME_UNKNOWN');

CREATE TABLE "agent_actions" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "sessionKey" TEXT NOT NULL,
    "toolCallId" TEXT NOT NULL,
    "capabilityName" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "inputHash" TEXT NOT NULL,
    "idempotent" BOOLEAN NOT NULL,
    "mutatesTask" BOOLEAN NOT NULL,
    "riskLevel" TEXT NOT NULL,
    "status" "AgentActionStatus" NOT NULL DEFAULT 'EXECUTING',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "result" JSONB,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_actions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "agent_actions_sessionKey_toolCallId_key" ON "agent_actions"("sessionKey", "toolCallId");
CREATE INDEX "agent_actions_taskId_status_idx" ON "agent_actions"("taskId", "status");
CREATE INDEX "agent_actions_taskId_capabilityName_inputHash_status_idx" ON "agent_actions"("taskId", "capabilityName", "inputHash", "status");
CREATE INDEX "agent_actions_orgId_startedAt_idx" ON "agent_actions"("orgId", "startedAt");
CREATE UNIQUE INDEX "agent_actions_unresolved_mutation_key" ON "agent_actions"("taskId", "capabilityName", "inputHash") WHERE "status" IN ('EXECUTING', 'OUTCOME_UNKNOWN') AND "mutatesTask" = true AND "idempotent" = false;

ALTER TABLE "agent_actions" ADD CONSTRAINT "agent_actions_sessionKey_fkey" FOREIGN KEY ("sessionKey") REFERENCES "agent_sessions"("sessionKey") ON DELETE CASCADE ON UPDATE CASCADE;
