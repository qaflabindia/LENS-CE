-- Phase 9: Remove transitional AgentSession.leaseUntil column.
-- execution_leases.lease_until is now the sole authority for lease expiry.
-- Orphan detection in AgentOrchestratorService now uses the executionLease relation.

DROP INDEX IF EXISTS "agent_sessions_leaseUntil_idx";
DROP INDEX IF EXISTS "agent_sessions_status_leaseUntil_idx";
ALTER TABLE "agent_sessions" DROP COLUMN IF EXISTS "leaseUntil";
