CREATE TYPE "AgentPersonaStatus" AS ENUM ('ACTIVE', 'PAUSED', 'DISABLED');
CREATE TYPE "AgentWakeupSource" AS ENUM ('ASSIGNMENT', 'SCHEDULE', 'MANUAL', 'APPROVAL_RESOLUTION', 'COMMENT_MENTION');
CREATE TYPE "AgentWakeupStatus" AS ENUM ('QUEUED', 'CLAIMED', 'BLOCKED', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "AgentHeartbeatRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'BLOCKED', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "AgentBlockedCategory" AS ENUM ('HUMAN_CHECKPOINT', 'CHILD_RUNS', 'USER_PAUSED', 'POLICY_VIOLATION', 'BUDGET_EXCEEDED', 'CAPABILITY_UNAVAILABLE', 'PROVIDER_UNAVAILABLE');

CREATE TABLE "agent_personas" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "AgentRole" NOT NULL,
    "title" TEXT,
    "status" "AgentPersonaStatus" NOT NULL DEFAULT 'ACTIVE',
    "reportsToPersonaId" TEXT,
    "capabilities" JSONB,
    "providerConfig" JSONB,
    "runtimeConfig" JSONB,
    "heartbeatPolicy" JSONB,
    "budgetLimit" DOUBLE PRECISION,
    "spendToDate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pauseReason" TEXT,
    "pausedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "agent_personas_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cluster_persona_members" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "personaId" TEXT NOT NULL,
    "allocationPct" INTEGER NOT NULL DEFAULT 100,
    "isReviewer" BOOLEAN NOT NULL DEFAULT false,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cluster_persona_members_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "tasks"
    ADD COLUMN "checkoutSessionId" TEXT,
    ADD COLUMN "executionLockedAt" TIMESTAMP(3);

ALTER TABLE "task_execution_delegations"
    ADD COLUMN "personaId" TEXT;

ALTER TABLE "agent_sessions"
    ADD COLUMN "personaId" TEXT,
    ADD COLUMN "blockedCategory" "AgentBlockedCategory",
    ADD COLUMN "blockedReason" TEXT,
    ADD COLUMN "checkoutSessionId" TEXT,
    ADD COLUMN "executionLockedAt" TIMESTAMP(3),
    ADD COLUMN "runtimeConfigSnapshot" JSONB,
    ADD COLUMN "providerConfigSnapshot" JSONB,
    ADD COLUMN "heartbeatRunId" TEXT;

CREATE TABLE "agent_wakeup_requests" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "personaId" TEXT,
    "agentUserId" TEXT,
    "taskId" TEXT,
    "delegationId" TEXT,
    "sessionId" TEXT,
    "source" "AgentWakeupSource" NOT NULL,
    "status" "AgentWakeupStatus" NOT NULL DEFAULT 'QUEUED',
    "contextSnapshot" JSONB,
    "requestedById" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,
    CONSTRAINT "agent_wakeup_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agent_heartbeat_runs" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "personaId" TEXT,
    "agentUserId" TEXT,
    "taskId" TEXT,
    "delegationId" TEXT,
    "sessionId" TEXT,
    "wakeupRequestId" TEXT,
    "source" "AgentWakeupSource" NOT NULL,
    "status" "AgentHeartbeatRunStatus" NOT NULL DEFAULT 'QUEUED',
    "contextSnapshot" JSONB,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,
    "blockedCategory" "AgentBlockedCategory",
    "blockedReason" TEXT,
    "usage" JSONB,
    "cost" DOUBLE PRECISION,
    "sessionBefore" JSONB,
    "sessionAfter" JSONB,
    "logRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "agent_heartbeat_runs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "agent_run_metrics" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "sessionKey" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptTokens" INTEGER NOT NULL,
    "completionTokens" INTEGER NOT NULL,
    "totalTokens" INTEGER NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "estimatedCost" DOUBLE PRECISION NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "agent_run_metrics_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "agent_run_metrics"
    ADD COLUMN IF NOT EXISTS "personaId" TEXT;

CREATE UNIQUE INDEX "cluster_persona_members_teamId_personaId_key" ON "cluster_persona_members"("teamId", "personaId");
CREATE INDEX "agent_personas_orgId_idx" ON "agent_personas"("orgId");
CREATE INDEX "agent_personas_orgId_status_idx" ON "agent_personas"("orgId", "status");
CREATE INDEX "agent_personas_reportsToPersonaId_idx" ON "agent_personas"("reportsToPersonaId");
CREATE INDEX "cluster_persona_members_teamId_idx" ON "cluster_persona_members"("teamId");
CREATE INDEX "cluster_persona_members_personaId_idx" ON "cluster_persona_members"("personaId");
CREATE INDEX "tasks_checkoutSessionId_idx" ON "tasks"("checkoutSessionId");
CREATE INDEX "tasks_executionLockedAt_idx" ON "tasks"("executionLockedAt");
CREATE INDEX "task_execution_delegations_personaId_idx" ON "task_execution_delegations"("personaId");
CREATE INDEX "agent_sessions_personaId_idx" ON "agent_sessions"("personaId");
CREATE INDEX "agent_sessions_checkoutSessionId_idx" ON "agent_sessions"("checkoutSessionId");
CREATE INDEX "agent_sessions_executionLockedAt_idx" ON "agent_sessions"("executionLockedAt");
CREATE INDEX "agent_sessions_heartbeatRunId_idx" ON "agent_sessions"("heartbeatRunId");
CREATE INDEX "agent_wakeup_requests_orgId_status_idx" ON "agent_wakeup_requests"("orgId", "status");
CREATE INDEX "agent_wakeup_requests_personaId_status_idx" ON "agent_wakeup_requests"("personaId", "status");
CREATE INDEX "agent_wakeup_requests_agentUserId_idx" ON "agent_wakeup_requests"("agentUserId");
CREATE INDEX "agent_wakeup_requests_taskId_idx" ON "agent_wakeup_requests"("taskId");
CREATE INDEX "agent_wakeup_requests_delegationId_idx" ON "agent_wakeup_requests"("delegationId");
CREATE INDEX "agent_wakeup_requests_sessionId_idx" ON "agent_wakeup_requests"("sessionId");
CREATE INDEX "agent_wakeup_requests_source_idx" ON "agent_wakeup_requests"("source");
CREATE INDEX "agent_heartbeat_runs_orgId_status_idx" ON "agent_heartbeat_runs"("orgId", "status");
CREATE INDEX "agent_heartbeat_runs_personaId_status_idx" ON "agent_heartbeat_runs"("personaId", "status");
CREATE INDEX "agent_heartbeat_runs_agentUserId_idx" ON "agent_heartbeat_runs"("agentUserId");
CREATE INDEX "agent_heartbeat_runs_taskId_idx" ON "agent_heartbeat_runs"("taskId");
CREATE INDEX "agent_heartbeat_runs_delegationId_idx" ON "agent_heartbeat_runs"("delegationId");
CREATE INDEX "agent_heartbeat_runs_sessionId_idx" ON "agent_heartbeat_runs"("sessionId");
CREATE INDEX "agent_heartbeat_runs_wakeupRequestId_idx" ON "agent_heartbeat_runs"("wakeupRequestId");
CREATE INDEX "agent_heartbeat_runs_source_idx" ON "agent_heartbeat_runs"("source");
CREATE INDEX "agent_run_metrics_personaId_idx" ON "agent_run_metrics"("personaId");

ALTER TABLE "agent_personas" ADD CONSTRAINT "agent_personas_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agent_personas" ADD CONSTRAINT "agent_personas_reportsToPersonaId_fkey" FOREIGN KEY ("reportsToPersonaId") REFERENCES "agent_personas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cluster_persona_members" ADD CONSTRAINT "cluster_persona_members_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cluster_persona_members" ADD CONSTRAINT "cluster_persona_members_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "agent_personas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "task_execution_delegations" ADD CONSTRAINT "task_execution_delegations_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "agent_personas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "agent_personas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_wakeup_requests" ADD CONSTRAINT "agent_wakeup_requests_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agent_wakeup_requests" ADD CONSTRAINT "agent_wakeup_requests_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "agent_personas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_wakeup_requests" ADD CONSTRAINT "agent_wakeup_requests_agentUserId_fkey" FOREIGN KEY ("agentUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_wakeup_requests" ADD CONSTRAINT "agent_wakeup_requests_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_wakeup_requests" ADD CONSTRAINT "agent_wakeup_requests_delegationId_fkey" FOREIGN KEY ("delegationId") REFERENCES "task_execution_delegations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_wakeup_requests" ADD CONSTRAINT "agent_wakeup_requests_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "agent_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_wakeup_requests" ADD CONSTRAINT "agent_wakeup_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_heartbeat_runs" ADD CONSTRAINT "agent_heartbeat_runs_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agent_heartbeat_runs" ADD CONSTRAINT "agent_heartbeat_runs_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "agent_personas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_heartbeat_runs" ADD CONSTRAINT "agent_heartbeat_runs_agentUserId_fkey" FOREIGN KEY ("agentUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_heartbeat_runs" ADD CONSTRAINT "agent_heartbeat_runs_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_heartbeat_runs" ADD CONSTRAINT "agent_heartbeat_runs_delegationId_fkey" FOREIGN KEY ("delegationId") REFERENCES "task_execution_delegations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_heartbeat_runs" ADD CONSTRAINT "agent_heartbeat_runs_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "agent_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_heartbeat_runs" ADD CONSTRAINT "agent_heartbeat_runs_wakeupRequestId_fkey" FOREIGN KEY ("wakeupRequestId") REFERENCES "agent_wakeup_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_heartbeatRunId_fkey" FOREIGN KEY ("heartbeatRunId") REFERENCES "agent_heartbeat_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_run_metrics" ADD CONSTRAINT "agent_run_metrics_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "agent_personas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
