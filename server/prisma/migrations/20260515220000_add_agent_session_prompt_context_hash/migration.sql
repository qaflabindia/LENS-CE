-- AlterTable: add promptContextHash to agent_sessions
-- SHA-256 of (systemPrompt + capabilityList + policyVersion + riskLevel),
-- computed at session start and used as the real policyHash in Fabric anchors.
ALTER TABLE "agent_sessions" ADD COLUMN "promptContextHash" TEXT;
