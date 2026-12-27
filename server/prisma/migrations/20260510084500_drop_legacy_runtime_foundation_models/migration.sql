-- Drop legacy OpenClaw/SuperAGI runtime foundation tables now superseded by
-- tenant-scoped AgentProviderConfig plus direct SDK execution.

-- Preserve task_execution_delegations.runtimeRegistryId as nullable historical
-- metadata, but remove the foreign key to the retired runtime registry table.
ALTER TABLE "task_execution_delegations"
    DROP CONSTRAINT IF EXISTS "task_execution_delegations_runtimeRegistryId_fkey";

DROP TABLE IF EXISTS "policy_exception_requests";
DROP TABLE IF EXISTS "runtime_violation_events";
DROP TABLE IF EXISTS "auxiliary_bridge_services";
DROP TABLE IF EXISTS "runtime_registries";
DROP TABLE IF EXISTS "provider_profiles";
DROP TABLE IF EXISTS "runtime_gateway_configs";
DROP TABLE IF EXISTS "execution_hardening_profiles";

DROP TYPE IF EXISTS "PolicyExceptionStatus";
DROP TYPE IF EXISTS "PolicyExceptionType";
DROP TYPE IF EXISTS "PolicyExceptionScope";
DROP TYPE IF EXISTS "RuntimeViolationAction";
DROP TYPE IF EXISTS "RuntimeViolationSeverity";
DROP TYPE IF EXISTS "RuntimeViolationCategory";
DROP TYPE IF EXISTS "RuntimeViolationMode";
DROP TYPE IF EXISTS "RuntimeUnknownOutboundStrategy";
DROP TYPE IF EXISTS "RuntimeProviderKind";
DROP TYPE IF EXISTS "RuntimeGatewayAuthMode";
DROP TYPE IF EXISTS "RuntimeHealthStatus";
DROP TYPE IF EXISTS "RuntimeBridgeType";
DROP TYPE IF EXISTS "ModelTier";
DROP TYPE IF EXISTS "RuntimeType";
DROP TYPE IF EXISTS "RuntimeProcessAccess";
