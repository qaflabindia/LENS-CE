CREATE TYPE "TaskSequenceStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ACTIVE', 'ARCHIVED');
CREATE TYPE "TaskSequenceOrigin" AS ENUM ('TASK', 'SCHEDULE', 'IMPORTED', 'AGENT_GENERATED');
CREATE TYPE "TaskStepActorType" AS ENUM ('HUMAN', 'AGENT', 'MIXED');
CREATE TYPE "TaskSequenceStepMode" AS ENUM ('EXECUTE', 'REVIEW', 'APPROVAL', 'HANDOFF');
CREATE TYPE "TaskSequenceStepStatus" AS ENUM ('PENDING', 'READY', 'ACTIVE', 'BLOCKED', 'COMPLETED', 'SKIPPED');
CREATE TYPE "TaskRunStatus" AS ENUM ('PENDING', 'READY', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "TaskRunTrigger" AS ENUM ('SCHEDULED', 'MANUAL', 'RETRY', 'REOPEN');
CREATE TYPE "TaskRunExecutionMode" AS ENUM ('HUMAN', 'AGENT', 'HYBRID');
CREATE TYPE "TaskRunStepExecutionStatus" AS ENUM ('PENDING', 'READY', 'ACTIVE', 'COMPLETED', 'FAILED', 'SKIPPED', 'BLOCKED');

ALTER TABLE "tasks"
ADD COLUMN IF NOT EXISTS "sequenceId" TEXT;

ALTER TABLE "agent_sessions"
ADD COLUMN IF NOT EXISTS "taskRunId" TEXT,
ADD COLUMN IF NOT EXISTS "stepExecutionId" TEXT;

ALTER TABLE "task_execution_delegations"
ADD COLUMN IF NOT EXISTS "taskRunId" TEXT,
ADD COLUMN IF NOT EXISTS "stepExecutionId" TEXT;

CREATE TABLE "task_sequences" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "taskId" TEXT,
    "scheduleId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "TaskSequenceStatus" NOT NULL DEFAULT 'DRAFT',
    "origin" "TaskSequenceOrigin" NOT NULL DEFAULT 'TASK',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_sequences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "task_sequence_steps" (
    "id" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "actorType" "TaskStepActorType" NOT NULL,
    "actorRole" "AgentRole",
    "candidateKind" "ExecutionCandidateKind",
    "stepMode" "TaskSequenceStepMode" NOT NULL DEFAULT 'EXECUTE',
    "status" "TaskSequenceStepStatus" NOT NULL DEFAULT 'PENDING',
    "dependsOnStepId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_sequence_steps_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "task_runs" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "runKey" TEXT NOT NULL,
    "status" "TaskRunStatus" NOT NULL DEFAULT 'PENDING',
    "scheduledAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "triggeredBy" "TaskRunTrigger" NOT NULL DEFAULT 'SCHEDULED',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_runs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "task_run_step_executions" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "sequenceStepId" TEXT NOT NULL,
    "status" "TaskRunStepExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "selectedMode" "TaskRunExecutionMode",
    "selectedUserId" TEXT,
    "selectedCandidateKind" "ExecutionCandidateKind",
    "delegationId" TEXT,
    "agentSessionId" TEXT,
    "externalRunRef" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "outputSummary" TEXT,
    "evidence" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_run_step_executions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "task_sequences_taskId_key" ON "task_sequences"("taskId");
CREATE INDEX "task_sequences_orgId_idx" ON "task_sequences"("orgId");
CREATE INDEX "task_sequences_scheduleId_idx" ON "task_sequences"("scheduleId");
CREATE INDEX "task_sequences_status_idx" ON "task_sequences"("status");
CREATE INDEX "task_sequence_steps_sequenceId_orderIndex_idx" ON "task_sequence_steps"("sequenceId", "orderIndex");
CREATE INDEX "task_sequence_steps_dependsOnStepId_idx" ON "task_sequence_steps"("dependsOnStepId");
CREATE UNIQUE INDEX "task_runs_runKey_key" ON "task_runs"("runKey");
CREATE INDEX "task_runs_orgId_idx" ON "task_runs"("orgId");
CREATE INDEX "task_runs_taskId_idx" ON "task_runs"("taskId");
CREATE INDEX "task_runs_sequenceId_idx" ON "task_runs"("sequenceId");
CREATE INDEX "task_runs_status_idx" ON "task_runs"("status");
CREATE INDEX "task_run_step_executions_runId_idx" ON "task_run_step_executions"("runId");
CREATE INDEX "task_run_step_executions_sequenceStepId_idx" ON "task_run_step_executions"("sequenceStepId");
CREATE INDEX "task_run_step_executions_status_idx" ON "task_run_step_executions"("status");
CREATE INDEX "task_run_step_executions_delegationId_idx" ON "task_run_step_executions"("delegationId");
CREATE INDEX "task_run_step_executions_agentSessionId_idx" ON "task_run_step_executions"("agentSessionId");
CREATE INDEX "tasks_sequenceId_idx" ON "tasks"("sequenceId");
CREATE INDEX "agent_sessions_taskRunId_idx" ON "agent_sessions"("taskRunId");
CREATE INDEX "task_execution_delegations_taskRunId_idx" ON "task_execution_delegations"("taskRunId");
CREATE INDEX "task_execution_delegations_stepExecutionId_idx" ON "task_execution_delegations"("stepExecutionId");

ALTER TABLE "tasks"
ADD CONSTRAINT "tasks_sequenceId_fkey"
FOREIGN KEY ("sequenceId") REFERENCES "task_sequences"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_sequences"
ADD CONSTRAINT "task_sequences_orgId_fkey"
FOREIGN KEY ("orgId") REFERENCES "organizations"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_sequences"
ADD CONSTRAINT "task_sequences_taskId_fkey"
FOREIGN KEY ("taskId") REFERENCES "tasks"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_sequences"
ADD CONSTRAINT "task_sequences_scheduleId_fkey"
FOREIGN KEY ("scheduleId") REFERENCES "schedule_requests"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_sequence_steps"
ADD CONSTRAINT "task_sequence_steps_sequenceId_fkey"
FOREIGN KEY ("sequenceId") REFERENCES "task_sequences"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_runs"
ADD CONSTRAINT "task_runs_orgId_fkey"
FOREIGN KEY ("orgId") REFERENCES "organizations"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_runs"
ADD CONSTRAINT "task_runs_taskId_fkey"
FOREIGN KEY ("taskId") REFERENCES "tasks"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_runs"
ADD CONSTRAINT "task_runs_sequenceId_fkey"
FOREIGN KEY ("sequenceId") REFERENCES "task_sequences"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_run_step_executions"
ADD CONSTRAINT "task_run_step_executions_runId_fkey"
FOREIGN KEY ("runId") REFERENCES "task_runs"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_run_step_executions"
ADD CONSTRAINT "task_run_step_executions_sequenceStepId_fkey"
FOREIGN KEY ("sequenceStepId") REFERENCES "task_sequence_steps"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_run_step_executions"
ADD CONSTRAINT "task_run_step_executions_delegationId_fkey"
FOREIGN KEY ("delegationId") REFERENCES "task_execution_delegations"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_run_step_executions"
ADD CONSTRAINT "task_run_step_executions_agentSessionId_fkey"
FOREIGN KEY ("agentSessionId") REFERENCES "agent_sessions"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "agent_sessions"
ADD CONSTRAINT "agent_sessions_taskRunId_fkey"
FOREIGN KEY ("taskRunId") REFERENCES "task_runs"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_execution_delegations"
ADD CONSTRAINT "task_execution_delegations_taskRunId_fkey"
FOREIGN KEY ("taskRunId") REFERENCES "task_runs"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_execution_delegations"
ADD CONSTRAINT "task_execution_delegations_stepExecutionId_fkey"
FOREIGN KEY ("stepExecutionId") REFERENCES "task_run_step_executions"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
