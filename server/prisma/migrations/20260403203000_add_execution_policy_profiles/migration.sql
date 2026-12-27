-- CreateEnum
CREATE TYPE "RuntimeRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "RuntimeNetworkAccess" AS ENUM ('BLOCKED', 'RESTRICTED', 'REVIEW_ONLY');

-- CreateEnum
CREATE TYPE "RuntimeFilesystemAccess" AS ENUM ('READ_ONLY', 'SANDBOX_WRITE');

-- CreateEnum
CREATE TYPE "RuntimeSecretPolicy" AS ENUM ('STRIP_HOST_SECRETS');

-- CreateEnum
CREATE TYPE "RuntimeCredentialHandling" AS ENUM ('TASK_SCOPED_EPHEMERAL');

-- CreateTable
CREATE TABLE "execution_policy_profiles" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "agentRole" "AgentRole" NOT NULL,
    "taskType" "TaskType",
    "priority" "Priority",
    "profile" TEXT NOT NULL,
    "riskLevel" "RuntimeRiskLevel" NOT NULL,
    "humanJudgmentRequired" BOOLEAN NOT NULL DEFAULT false,
    "humanOverrideAllowed" BOOLEAN NOT NULL DEFAULT true,
    "networkAccess" "RuntimeNetworkAccess" NOT NULL,
    "filesystemAccess" "RuntimeFilesystemAccess" NOT NULL,
    "secretPolicy" "RuntimeSecretPolicy" NOT NULL DEFAULT 'STRIP_HOST_SECRETS',
    "credentialHandling" "RuntimeCredentialHandling" NOT NULL DEFAULT 'TASK_SCOPED_EPHEMERAL',
    "allowedPolicyPresets" JSONB,
    "rationale" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "execution_policy_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "execution_policy_profiles_orgId_agentRole_isActive_idx" ON "execution_policy_profiles"("orgId", "agentRole", "isActive");

-- CreateIndex
CREATE INDEX "execution_policy_profiles_orgId_isDefault_idx" ON "execution_policy_profiles"("orgId", "isDefault");

-- AddForeignKey
ALTER TABLE "execution_policy_profiles" ADD CONSTRAINT "execution_policy_profiles_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
