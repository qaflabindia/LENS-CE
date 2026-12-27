-- CreateEnum
CREATE TYPE "ExecutionCandidateKind" AS ENUM ('OPENCLAW', 'CUSTOM_COMPATIBLE', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "TaskExecutionDelegationStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED', 'REJECTED');

-- CreateTable
CREATE TABLE "task_execution_delegations" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "delegatedById" TEXT NOT NULL,
    "targetAgentRole" "AgentRole" NOT NULL,
    "candidateKind" "ExecutionCandidateKind" NOT NULL,
    "runtimeRegistryId" TEXT,
    "candidateLabel" TEXT,
    "status" "TaskExecutionDelegationStatus" NOT NULL DEFAULT 'PENDING',
    "taskSecurityContext" JSONB,
    "policySnapshot" JSONB,
    "runtimeSecurity" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "activatedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "task_execution_delegations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_execution_delegations_taskId_idx" ON "task_execution_delegations"("taskId");

-- CreateIndex
CREATE INDEX "task_execution_delegations_orgId_idx" ON "task_execution_delegations"("orgId");

-- CreateIndex
CREATE INDEX "task_execution_delegations_targetAgentRole_status_idx" ON "task_execution_delegations"("targetAgentRole", "status");

-- CreateIndex
CREATE INDEX "task_execution_delegations_runtimeRegistryId_idx" ON "task_execution_delegations"("runtimeRegistryId");

-- AddForeignKey
ALTER TABLE "task_execution_delegations" ADD CONSTRAINT "task_execution_delegations_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_execution_delegations" ADD CONSTRAINT "task_execution_delegations_runtimeRegistryId_fkey" FOREIGN KEY ("runtimeRegistryId") REFERENCES "runtime_registries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
