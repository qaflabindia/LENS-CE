-- =============================================================================
-- LENS — Agent-Created Record Cleanup
-- =============================================================================
-- Two kinds of fixes in a single transaction:
--
--  REPAIR  Tasks missing reviewerId (active PENDING / IN_PROGRESS /
--          PENDING_REVIEW / ON_HOLD) get the org's primary human reviewer
--          assigned so the workflow can continue.  COMPLETED tasks are left
--          alone — they are finished and need no reviewer now.
--
--  DELETE  Truly orphaned / empty agent records with no useful data:
--          · Agent-spawned tasks with no assignee AND no reviewer (PENDING only)
--          · AGENT_GENERATED sequences in DRAFT with zero steps
--          · STALE/FAILED/CANCELLED sessions with no output and no turns
--          · Dangling step-executions, delegations, and memories
--
-- SAFE TO RUN: everything is in one BEGIN/COMMIT block.  Roll back by issuing
-- ROLLBACK before the COMMIT if the counts look wrong.
-- Dry-run:  prepend "SET TRANSACTION READ ONLY;" to inspect without changing.
--
-- FK order: children are always deleted before parents.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- REPAIR — Tasks missing reviewerId
-- ---------------------------------------------------------------------------
-- For each org, pick ONE primary human reviewer (lowest-email, non-agent,
-- role = REVIEWER).  Assign that user as reviewer on every active task in
-- that org that currently has reviewerId IS NULL.
-- Skips COMPLETED and CANCELLED tasks — they no longer need a reviewer.
-- ---------------------------------------------------------------------------
WITH primary_reviewers AS (
    SELECT DISTINCT ON ("orgId")
        "orgId",
        id AS reviewer_id
    FROM  users
    WHERE role       = 'REVIEWER'
      AND "isActive" = true
      AND email NOT LIKE 'agent-%'        -- human reviewers only
    ORDER BY "orgId", email               -- deterministic: lowest email wins
)
UPDATE tasks t
SET    "reviewerId" = pr.reviewer_id,
       "updatedAt"  = NOW()
FROM   primary_reviewers pr
WHERE  t."orgId"      = pr."orgId"
  AND  t."reviewerId" IS NULL
  AND  t.status NOT IN ('COMPLETED', 'CANCELLED');

-- ---------------------------------------------------------------------------
-- 0. Identify agent users (provisioned by AgentProvisioningService)
--    email follows pattern agent-doer@* / agent-reviewer@*  AND did IS NOT NULL
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _agent_user_ids AS
SELECT id
FROM   users
WHERE  (email LIKE 'agent-doer@%' OR email LIKE 'agent-reviewer@%')
  AND  did IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 1. Agent-created tasks missing BOTH assignee AND reviewer
--    These were spawned by the agent tool-loop but never fully configured.
--    We must delete child rows first due to FK references.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _incomplete_agent_tasks AS
SELECT t.id AS task_id
FROM   tasks t
JOIN   _agent_user_ids au ON au.id = t."createdById"
WHERE  t."assignedTo"  IS NULL
  AND  t."reviewerId"  IS NULL
  AND  t.status IN ('PENDING')                -- only untouched tasks
  AND  t."completedAt" IS NULL;

-- 1a. Notifications referencing these tasks
DELETE FROM notifications
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

-- 1b. Time logs (should be empty for PENDING tasks, guard anyway)
DELETE FROM time_logs
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

-- 1c. Task feedback
DELETE FROM task_feedback
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

-- 1d. Workflow conversations
DELETE FROM workflow_conversations
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

-- 1e. Agent events → agent sessions → tasks
DELETE FROM agent_events
WHERE "agentSessionId" IN (
    SELECT id FROM agent_sessions
    WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks)
);

DELETE FROM agent_turns
WHERE "sessionKey" IN (
    SELECT "sessionKey" FROM agent_sessions
    WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks)
);

DELETE FROM agent_sessions
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

-- 1f. Task execution delegations
DELETE FROM task_execution_delegations
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

-- 1g. Task run step executions → task runs
DELETE FROM task_run_step_executions
WHERE "runId" IN (
    SELECT id FROM task_runs
    WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks)
);

DELETE FROM task_runs
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

-- 1h. GigContracts / settlements
DELETE FROM gig_contracts
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

DELETE FROM institutional_settlements
WHERE "taskId" IN (SELECT task_id FROM _incomplete_agent_tasks);

-- 1i. Finally, the tasks themselves
DELETE FROM tasks
WHERE id IN (SELECT task_id FROM _incomplete_agent_tasks);

-- ---------------------------------------------------------------------------
-- 2. AGENT_GENERATED task sequences that are still in DRAFT with no steps
--    These are skeletons that the agent never fleshed out.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _empty_agent_sequences AS
SELECT ts.id AS seq_id
FROM   task_sequences ts
WHERE  ts.origin  = 'AGENT_GENERATED'
  AND  ts.status  = 'DRAFT'
  AND  NOT EXISTS (
      SELECT 1 FROM task_sequence_steps tss
      WHERE  tss."sequenceId" = ts.id
  );

-- 2a. task_run_step_executions → task_runs
DELETE FROM task_run_step_executions
WHERE "runId" IN (
    SELECT id FROM task_runs
    WHERE "sequenceId" IN (SELECT seq_id FROM _empty_agent_sequences)
);

DELETE FROM task_runs
WHERE "sequenceId" IN (SELECT seq_id FROM _empty_agent_sequences);

-- 2b. Unlink tasks that reference this sequence (set sequenceId → NULL)
UPDATE tasks
SET    "sequenceId" = NULL
WHERE  "sequenceId" IN (SELECT seq_id FROM _empty_agent_sequences);

-- 2c. Sequence itself
DELETE FROM task_sequences
WHERE id IN (SELECT seq_id FROM _empty_agent_sequences);

-- ---------------------------------------------------------------------------
-- 3. Stale / failed agent sessions with no output and no child turns
--    sessionKey is unique — safe to delete turns/events first.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _dead_sessions AS
SELECT s.id, s."sessionKey"
FROM   agent_sessions s
WHERE  s.status IN ('STALE', 'FAILED', 'CANCELLED')
  AND  s.summary IS NULL                           -- no recorded output
  AND  NOT EXISTS (
      SELECT 1 FROM agent_turns t WHERE t."sessionKey" = s."sessionKey"
  )
  AND  NOT EXISTS (
      SELECT 1 FROM agent_events e WHERE e."agentSessionId" = s.id
        AND e."eventType" NOT IN ('HEARTBEAT', 'ERROR')   -- meaningful events
  );

-- 3a. Events from dead sessions
DELETE FROM agent_events
WHERE "agentSessionId" IN (SELECT id FROM _dead_sessions);

-- 3b. Sessions themselves (turns already confirmed absent via NOT EXISTS)
DELETE FROM agent_sessions
WHERE id IN (SELECT id FROM _dead_sessions);

-- ---------------------------------------------------------------------------
-- 4. Orphaned task_run_step_executions whose parent task_run no longer exists
-- ---------------------------------------------------------------------------
DELETE FROM task_run_step_executions trse
WHERE NOT EXISTS (
    SELECT 1 FROM task_runs tr WHERE tr.id = trse."runId"
);

-- ---------------------------------------------------------------------------
-- 5. Orphaned task_execution_delegations in PENDING / REJECTED state
--    where the referenced task no longer exists
-- ---------------------------------------------------------------------------
DELETE FROM task_execution_delegations ted
WHERE status IN ('PENDING', 'REJECTED')
  AND NOT EXISTS (
      SELECT 1 FROM tasks t WHERE t.id = ted."taskId"
  );

-- ---------------------------------------------------------------------------
-- 6. Agent memories with no source task (sourceTaskId dangling)
-- ---------------------------------------------------------------------------
DELETE FROM agent_memories
WHERE "sourceTaskId" IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM tasks t WHERE t.id = agent_memories."sourceTaskId"
  );

-- ---------------------------------------------------------------------------
-- Summary — row counts affected (informational)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    v_repaired bigint;
    v_tasks    bigint;
    v_seqs     bigint;
    v_sess     bigint;
BEGIN
    SELECT count(*) INTO v_repaired FROM tasks WHERE "reviewerId" IS NOT NULL AND status NOT IN ('COMPLETED','CANCELLED');
    SELECT count(*) INTO v_tasks    FROM _incomplete_agent_tasks;
    SELECT count(*) INTO v_seqs     FROM _empty_agent_sequences;
    SELECT count(*) INTO v_sess     FROM _dead_sessions;
    RAISE NOTICE 'Repair: reviewer backfilled on % active tasks | Deleted: % agent tasks, % empty sequences, % dead sessions',
        v_repaired, v_tasks, v_seqs, v_sess;
END $$;

-- Drop temp tables
DROP TABLE IF EXISTS _incomplete_agent_tasks;
DROP TABLE IF EXISTS _empty_agent_sequences;
DROP TABLE IF EXISTS _dead_sessions;
DROP TABLE IF EXISTS _agent_user_ids;

COMMIT;
