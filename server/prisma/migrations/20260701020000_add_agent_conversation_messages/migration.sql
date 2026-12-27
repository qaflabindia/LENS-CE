ALTER TABLE "workflow_conversations"
ADD COLUMN "agentMessages" JSONB NOT NULL DEFAULT '[]';
