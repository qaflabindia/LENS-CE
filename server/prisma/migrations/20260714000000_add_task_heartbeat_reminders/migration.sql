ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_HEARTBEAT';

ALTER TABLE "tasks"
ADD COLUMN IF NOT EXISTS "heartbeatIntervalHours" INTEGER;

CREATE INDEX IF NOT EXISTS "tasks_windowStartAt_idx" ON "tasks"("windowStartAt");

CREATE TABLE IF NOT EXISTS "task_heartbeat_preferences" (
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "stoppedAt" TIMESTAMP(3),
    "snoozedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "task_heartbeat_preferences_pkey" PRIMARY KEY ("taskId","userId"),
    CONSTRAINT "task_heartbeat_preferences_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "task_heartbeat_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "task_heartbeat_preferences_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "task_heartbeat_preferences_userId_idx" ON "task_heartbeat_preferences"("userId");
CREATE INDEX IF NOT EXISTS "task_heartbeat_preferences_orgId_idx" ON "task_heartbeat_preferences"("orgId");
