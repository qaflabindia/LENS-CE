-- Make taskId nullable (support global/non-task conversations)
ALTER TABLE "workflow_conversations" ALTER COLUMN "taskId" DROP NOT NULL;

-- Drop old FK so null taskId is valid
ALTER TABLE "workflow_conversations" DROP CONSTRAINT IF EXISTS "workflow_conversations_taskId_fkey";

-- Re-add FK as optional (only when taskId is not null)
ALTER TABLE "workflow_conversations"
  ADD CONSTRAINT "workflow_conversations_taskId_fkey"
  FOREIGN KEY ("taskId") REFERENCES "tasks"("id")
  ON UPDATE CASCADE ON DELETE SET NULL;

-- Add sessionKey column for global session identification
ALTER TABLE "workflow_conversations" ADD COLUMN "sessionKey" TEXT;

-- Unique index for global sessions (sessionKey = 'global')
CREATE UNIQUE INDEX "workflow_conversations_userId_sessionKey_key"
  ON "workflow_conversations"("userId", "sessionKey");
