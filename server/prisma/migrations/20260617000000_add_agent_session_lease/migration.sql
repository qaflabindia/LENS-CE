-- Level 1 supervision: lease-based stale detection for agent sessions.
-- Worker renews leaseUntil on every heartbeat; expired lease = orphaned session.
ALTER TABLE "agent_sessions" ADD COLUMN "leaseUntil" TIMESTAMP(3);
CREATE INDEX "agent_sessions_leaseUntil_idx" ON "agent_sessions"("leaseUntil");
CREATE INDEX IF NOT EXISTS "agent_sessions_status_lease_until_idx" ON "agent_sessions"("status", "leaseUntil");
CREATE INDEX IF NOT EXISTS "agent_sessions_status_ended_at_idx" ON "agent_sessions"("status", "endedAt");
CREATE INDEX IF NOT EXISTS "tasks_status_stale_at_org_id_idx" ON "tasks"("status", "staleAt", "orgId");
CREATE INDEX IF NOT EXISTS "tasks_status_stale_at_updated_at_org_id_idx" ON "tasks"("status", "staleAt", "updatedAt", "orgId");
CREATE INDEX IF NOT EXISTS "task_runs_status_org_id_idx" ON "task_runs"("status", "orgId");
CREATE INDEX IF NOT EXISTS "task_run_step_executions_status_run_id_idx" ON "task_run_step_executions"("status", "runId");
CREATE INDEX IF NOT EXISTS "agent_cron_jobs_enabled_next_run_at_idx" ON "agent_cron_jobs"("enabled", "nextRunAt");
CREATE INDEX IF NOT EXISTS "agent_cron_jobs_last_status_updated_at_idx" ON "agent_cron_jobs"("lastStatus", "updatedAt");
CREATE INDEX IF NOT EXISTS "agent_events_event_type_timestamp_idx" ON "agent_events"("eventType", "timestamp" DESC);

CREATE TYPE "ExecutionLeaseStatus" AS ENUM ('CREATED', 'ACTIVE', 'EXPIRED', 'FAILED', 'COMPLETED');
CREATE TYPE "SupervisionEventType" AS ENUM (
    'SessionStarted',
    'SessionCompleted',
    'SessionFailed',
    'SessionStale',
    'HeartbeatReceived',
    'LeaseExpired',
    'WorkflowStarted',
    'WorkflowPaused',
    'WorkflowCompleted',
    'WorkflowFailed',
    'WorkflowBlocked',
    'TaskCreated',
    'TaskStarted',
    'TaskCompleted',
    'TaskReviewRequired',
    'TaskFailed',
    'QueueBacklogDetected',
    'QueueRecovered',
    'QueueFailure',
    'RecoveryRequested',
    'RecoveryStarted',
    'RecoveryCompleted',
    'RecoveryFailed'
);

CREATE TABLE "execution_leases" (
    "lease_id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "owner_worker" TEXT,
    "status" "ExecutionLeaseStatus" NOT NULL DEFAULT 'CREATED',
    "lease_until" TIMESTAMP(3),
    "heartbeat_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "execution_leases_pkey" PRIMARY KEY ("lease_id")
);

CREATE UNIQUE INDEX "execution_leases_session_id_key" ON "execution_leases"("session_id");
CREATE INDEX "execution_leases_status_lease_until_idx" ON "execution_leases"("status", "lease_until");
CREATE INDEX "execution_leases_org_id_status_idx" ON "execution_leases"("org_id", "status");
CREATE INDEX "execution_leases_task_id_idx" ON "execution_leases"("task_id");

INSERT INTO "execution_leases" (
    "lease_id",
    "org_id",
    "workflow_id",
    "task_id",
    "session_id",
    "owner_worker",
    "status",
    "lease_until",
    "heartbeat_at",
    "created_at",
    "updated_at"
)
SELECT
    'lease_' || s.id,
    t."orgId",
    COALESCE(s."taskRunId", t."sequenceId", s."taskId"),
    s."taskId",
    s.id,
    NULL,
    CASE
        WHEN s.status = 'QUEUED' THEN 'CREATED'::"ExecutionLeaseStatus"
        ELSE 'ACTIVE'::"ExecutionLeaseStatus"
    END,
    COALESCE(s."leaseUntil", s."lastHeartbeatAt" + INTERVAL '2 minutes', s."startedAt" + INTERVAL '2 minutes'),
    s."lastHeartbeatAt",
    s."startedAt",
    CURRENT_TIMESTAMP
FROM "agent_sessions" s
JOIN "tasks" t ON t.id = s."taskId"
WHERE s.status IN (
    'RUNNING'::"AgentSessionStatus",
    'QUEUED'::"AgentSessionStatus",
    'WAITING_FOR_TOOL'::"AgentSessionStatus",
    'BLOCKED'::"AgentSessionStatus"
)
ON CONFLICT ("session_id") DO NOTHING;

CREATE TABLE "recovery_budget" (
    "task_id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "max_retries" INTEGER NOT NULL DEFAULT 5,
    "cooldown_minutes" INTEGER NOT NULL DEFAULT 30,
    "last_recovery" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recovery_budget_pkey" PRIMARY KEY ("task_id")
);

CREATE INDEX "recovery_budget_org_id_idx" ON "recovery_budget"("org_id");
CREATE INDEX "recovery_budget_last_recovery_idx" ON "recovery_budget"("last_recovery");

CREATE TABLE "organization_metrics" (
    "org_id" TEXT NOT NULL,
    "running_sessions" INTEGER NOT NULL DEFAULT 0,
    "failed_sessions" INTEGER NOT NULL DEFAULT 0,
    "stalled_workflows" INTEGER NOT NULL DEFAULT 0,
    "queue_depth" INTEGER NOT NULL DEFAULT 0,
    "active_agents" INTEGER NOT NULL DEFAULT 0,
    "snapshot" JSONB,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_metrics_pkey" PRIMARY KEY ("org_id")
);

CREATE TABLE "supervision_events" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "event_type" "SupervisionEventType" NOT NULL,
    "workflow_id" TEXT,
    "task_id" TEXT,
    "session_id" TEXT,
    "lease_id" TEXT,
    "trace_id" TEXT NOT NULL,
    "payload" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supervision_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "supervision_events_org_id_created_at_idx" ON "supervision_events"("org_id", "created_at");
CREATE INDEX "supervision_events_event_type_created_at_idx" ON "supervision_events"("event_type", "created_at");
CREATE INDEX "supervision_events_trace_id_idx" ON "supervision_events"("trace_id");

ALTER TABLE "execution_leases"
ADD CONSTRAINT "execution_leases_org_id_fkey"
FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "execution_leases"
ADD CONSTRAINT "execution_leases_task_id_fkey"
FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "execution_leases"
ADD CONSTRAINT "execution_leases_session_id_fkey"
FOREIGN KEY ("session_id") REFERENCES "agent_sessions"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "recovery_budget"
ADD CONSTRAINT "recovery_budget_org_id_fkey"
FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "recovery_budget"
ADD CONSTRAINT "recovery_budget_task_id_fkey"
FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "organization_metrics"
ADD CONSTRAINT "organization_metrics_org_id_fkey"
FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "supervision_events"
ADD CONSTRAINT "supervision_events_org_id_fkey"
FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
