-- CreateEnum
CREATE TYPE "AgentRole" AS ENUM ('RECEIVER', 'DOER', 'REVIEWER');

-- CreateEnum
CREATE TYPE "AgentSessionStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED', 'STALE');

-- CreateEnum
CREATE TYPE "AgentEventType" AS ENUM (
    'TASK_CLAIMED',
    'TASK_SUBMITTED',
    'TASK_APPROVED',
    'TASK_REJECTED',
    'TOOL_CALLED',
    'TOOL_RESULT',
    'THINKING',
    'ERROR',
    'COMPACTION'
);

-- CreateTable
CREATE TABLE "agent_sessions" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "sessionKey" TEXT NOT NULL,
    "agentRole" "AgentRole" NOT NULL,
    "status" "AgentSessionStatus" NOT NULL DEFAULT 'RUNNING',
    "modelId" TEXT,
    "sandboxed" BOOLEAN NOT NULL DEFAULT false,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "errorMessage" TEXT,

    CONSTRAINT "agent_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_events" (
    "id" TEXT NOT NULL,
    "agentSessionId" TEXT NOT NULL,
    "eventType" "AgentEventType" NOT NULL,
    "payload" JSONB,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_sessions_sessionKey_key" ON "agent_sessions"("sessionKey");

-- CreateIndex
CREATE INDEX "agent_sessions_taskId_idx" ON "agent_sessions"("taskId");

-- CreateIndex
CREATE INDEX "agent_sessions_status_idx" ON "agent_sessions"("status");

-- CreateIndex
CREATE INDEX "agent_events_agentSessionId_idx" ON "agent_events"("agentSessionId");

-- CreateIndex
CREATE INDEX "agent_events_timestamp_idx" ON "agent_events"("timestamp");

-- AddForeignKey
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_events" ADD CONSTRAINT "agent_events_agentSessionId_fkey" FOREIGN KEY ("agentSessionId") REFERENCES "agent_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
