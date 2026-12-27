-- CreateEnum
CREATE TYPE "RuntimeProcessAccess" AS ENUM ('BLOCKED', 'ALLOWLIST_ONLY', 'RESTRICTED');

-- CreateEnum
CREATE TYPE "RuntimeUnknownOutboundStrategy" AS ENUM ('BLOCK_AND_REPORT');

-- CreateEnum
CREATE TYPE "RuntimeViolationMode" AS ENUM ('BLOCK_AND_REPORT');

-- CreateEnum
CREATE TYPE "RuntimeViolationCategory" AS ENUM ('NETWORK', 'PROCESS', 'FILESYSTEM', 'SECRET', 'GATEWAY', 'PROVIDER', 'POLICY');

-- CreateEnum
CREATE TYPE "RuntimeViolationSeverity" AS ENUM ('INFO', 'WARN', 'ERROR', 'CRITICAL');

-- CreateEnum
CREATE TYPE "RuntimeViolationAction" AS ENUM ('BLOCKED', 'REPORTED', 'ALLOWED');

-- AlterTable
ALTER TABLE "runtime_registries" ADD COLUMN "hardeningProfileId" TEXT;

-- CreateTable
CREATE TABLE "execution_hardening_profiles" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "riskLevel" "RuntimeRiskLevel" NOT NULL DEFAULT 'MEDIUM',
    "networkAccess" "RuntimeNetworkAccess" NOT NULL DEFAULT 'RESTRICTED',
    "filesystemAccess" "RuntimeFilesystemAccess" NOT NULL DEFAULT 'SANDBOX_WRITE',
    "processAccess" "RuntimeProcessAccess" NOT NULL DEFAULT 'ALLOWLIST_ONLY',
    "secretPolicy" "RuntimeSecretPolicy" NOT NULL DEFAULT 'STRIP_HOST_SECRETS',
    "credentialHandling" "RuntimeCredentialHandling" NOT NULL DEFAULT 'TASK_SCOPED_EPHEMERAL',
    "allowedReadPaths" JSONB,
    "allowedWritePaths" JSONB,
    "blockedPaths" JSONB,
    "allowedCommands" JSONB,
    "blockedCommands" JSONB,
    "allowedHosts" JSONB,
    "blockedHosts" JSONB,
    "allowedPorts" JSONB,
    "unknownOutboundStrategy" "RuntimeUnknownOutboundStrategy" NOT NULL DEFAULT 'BLOCK_AND_REPORT',
    "violationMode" "RuntimeViolationMode" NOT NULL DEFAULT 'BLOCK_AND_REPORT',
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "execution_hardening_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "runtime_violation_events" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "runtimeRegistryId" TEXT,
    "agentSessionId" TEXT,
    "taskId" TEXT,
    "category" "RuntimeViolationCategory" NOT NULL,
    "severity" "RuntimeViolationSeverity" NOT NULL DEFAULT 'WARN',
    "action" "RuntimeViolationAction" NOT NULL DEFAULT 'BLOCKED',
    "message" TEXT NOT NULL,
    "details" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNotes" TEXT,

    CONSTRAINT "runtime_violation_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "execution_hardening_profiles_orgId_isActive_idx" ON "execution_hardening_profiles"("orgId", "isActive");

-- CreateIndex
CREATE INDEX "execution_hardening_profiles_orgId_isDefault_idx" ON "execution_hardening_profiles"("orgId", "isDefault");

-- CreateIndex
CREATE INDEX "runtime_violation_events_orgId_occurredAt_idx" ON "runtime_violation_events"("orgId", "occurredAt");

-- CreateIndex
CREATE INDEX "runtime_violation_events_runtimeRegistryId_idx" ON "runtime_violation_events"("runtimeRegistryId");

-- CreateIndex
CREATE INDEX "runtime_violation_events_agentSessionId_idx" ON "runtime_violation_events"("agentSessionId");

-- CreateIndex
CREATE INDEX "runtime_violation_events_taskId_idx" ON "runtime_violation_events"("taskId");

-- CreateIndex
CREATE INDEX "runtime_violation_events_category_severity_idx" ON "runtime_violation_events"("category", "severity");

-- AddForeignKey
ALTER TABLE "runtime_registries" ADD CONSTRAINT "runtime_registries_hardeningProfileId_fkey" FOREIGN KEY ("hardeningProfileId") REFERENCES "execution_hardening_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "execution_hardening_profiles" ADD CONSTRAINT "execution_hardening_profiles_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runtime_violation_events" ADD CONSTRAINT "runtime_violation_events_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runtime_violation_events" ADD CONSTRAINT "runtime_violation_events_runtimeRegistryId_fkey" FOREIGN KEY ("runtimeRegistryId") REFERENCES "runtime_registries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runtime_violation_events" ADD CONSTRAINT "runtime_violation_events_agentSessionId_fkey" FOREIGN KEY ("agentSessionId") REFERENCES "agent_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "runtime_violation_events" ADD CONSTRAINT "runtime_violation_events_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
