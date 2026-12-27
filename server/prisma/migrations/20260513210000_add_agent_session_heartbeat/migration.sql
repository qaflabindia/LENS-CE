-- AlterTable: add lastHeartbeatAt to agent_sessions
ALTER TABLE "agent_sessions" ADD COLUMN "lastHeartbeatAt" TIMESTAMP(3);
