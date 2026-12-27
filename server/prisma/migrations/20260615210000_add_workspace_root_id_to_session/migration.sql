-- AlterTable: add workspaceRootId to agent_sessions
ALTER TABLE "agent_sessions" ADD COLUMN IF NOT EXISTS "workspaceRootId" TEXT NOT NULL DEFAULT 'workspace';
