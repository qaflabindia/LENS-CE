-- Replace absolute window timestamps with a single relative offset (minutes before dueDate).
-- autonomousWindowEnd is implied by the task's dueDate.
-- autonomousWindowStart is replaced by autonomousWindowOffsetMins (e.g. 300 = 5 h before deadline).
ALTER TABLE "tasks"
  DROP COLUMN IF EXISTS "autonomousWindowStart",
  DROP COLUMN IF EXISTS "autonomousWindowEnd",
  ADD COLUMN "autonomousWindowOffsetMins" INTEGER;
