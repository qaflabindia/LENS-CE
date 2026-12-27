-- Add stable origin linkage for task integrity across propagated schedule runs.
ALTER TABLE "tasks"
ADD COLUMN "originTaskId" TEXT;

-- Backfill historical rows so every existing task points to itself as origin.
UPDATE "tasks"
SET "originTaskId" = "id"
WHERE "originTaskId" IS NULL;

ALTER TABLE "tasks"
ADD CONSTRAINT "tasks_originTaskId_fkey"
FOREIGN KEY ("originTaskId") REFERENCES "tasks"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

CREATE INDEX "tasks_originTaskId_idx" ON "tasks"("originTaskId");

-- Scheduled tasks must always carry an origin task pointer.
ALTER TABLE "tasks"
ADD CONSTRAINT "tasks_schedule_origin_required"
CHECK ("scheduleId" IS NULL OR "originTaskId" IS NOT NULL);
