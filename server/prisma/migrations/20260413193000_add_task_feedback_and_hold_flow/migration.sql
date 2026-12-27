ALTER TYPE "TaskStatus" ADD VALUE IF NOT EXISTS 'ON_HOLD';

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_ON_HOLD';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_REOPENED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_REASSIGNED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_FEEDBACK';

ALTER TABLE "tasks"
ADD COLUMN IF NOT EXISTS "holdReason" TEXT;

CREATE TABLE IF NOT EXISTS "task_feedback" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_feedback_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "task_feedback_taskId_createdAt_idx" ON "task_feedback"("taskId", "createdAt");
CREATE INDEX IF NOT EXISTS "task_feedback_orgId_createdAt_idx" ON "task_feedback"("orgId", "createdAt");
CREATE INDEX IF NOT EXISTS "task_feedback_authorId_idx" ON "task_feedback"("authorId");

ALTER TABLE "task_feedback"
ADD CONSTRAINT "task_feedback_taskId_fkey"
FOREIGN KEY ("taskId") REFERENCES "tasks"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_feedback"
ADD CONSTRAINT "task_feedback_orgId_fkey"
FOREIGN KEY ("orgId") REFERENCES "organizations"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "task_feedback"
ADD CONSTRAINT "task_feedback_authorId_fkey"
FOREIGN KEY ("authorId") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
