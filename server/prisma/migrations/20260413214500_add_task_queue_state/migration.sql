-- Add explicit queue lifecycle state for queue-first execution model.
CREATE TYPE "TaskQueueState" AS ENUM (
  'ASSIGNEE_QUEUE',
  'PICKED_UP',
  'IN_REVIEW',
  'REWORK',
  'ON_HOLD',
  'COMPLETED',
  'CANCELLED'
);

ALTER TABLE "tasks"
ADD COLUMN "queueState" "TaskQueueState" NOT NULL DEFAULT 'ASSIGNEE_QUEUE';

-- Backfill queue state from current task status.
UPDATE "tasks"
SET "queueState" = CASE
  WHEN "status" = 'PENDING' THEN 'ASSIGNEE_QUEUE'::"TaskQueueState"
  WHEN "status" = 'IN_PROGRESS' THEN 'PICKED_UP'::"TaskQueueState"
  WHEN "status" = 'REVIEW' THEN 'IN_REVIEW'::"TaskQueueState"
  WHEN "status" = 'PENDING_REVIEW' THEN 'IN_REVIEW'::"TaskQueueState"
  WHEN "status" = 'ON_HOLD' THEN 'ON_HOLD'::"TaskQueueState"
  WHEN "status" = 'COMPLETED' THEN 'COMPLETED'::"TaskQueueState"
  WHEN "status" = 'CANCELLED' THEN 'CANCELLED'::"TaskQueueState"
  ELSE 'ASSIGNEE_QUEUE'::"TaskQueueState"
END;

CREATE INDEX "tasks_queueState_idx" ON "tasks"("queueState");
