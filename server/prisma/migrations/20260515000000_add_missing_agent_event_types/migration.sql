-- Add event types that were being emitted by the runtime but were absent from
-- the AgentEventType enum, causing silent Prisma write failures.
--
-- ALTER TYPE ... ADD VALUE cannot be run inside a transaction on Postgres < 12.
-- Postgres 12+ allows it but the new value is invisible until commit — safe here
-- because no subsequent statement in this migration reads the new values.

ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'GOVERNANCE_ALLOWED';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'AGENT_SIGNED_ACTION';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'AGENT_SIGNED_SUBMISSION';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'HEARTBEAT';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'POLICY_VIOLATION';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'VISUAL_EVIDENCE_SUBMITTED';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'NOTE';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'PROGRESS';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'BLOCKED';
