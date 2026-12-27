-- CreateEnum
CREATE TYPE "GigContractStatus" AS ENUM ('ACTIVE', 'SETTLED', 'DISPUTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AgentEventType" ADD VALUE 'STEP_SIPOC_LOGGED';

-- AlterEnum
BEGIN;
CREATE TYPE "ExecutionCandidateKind_new" AS ENUM ('AI_AGENT', 'ANTHROPIC_SDK', 'CUSTOM_COMPATIBLE', 'EXTERNAL');
ALTER TABLE "task_sequence_steps" ALTER COLUMN "candidateKind" TYPE "ExecutionCandidateKind_new" USING ("candidateKind"::text::"ExecutionCandidateKind_new");
ALTER TABLE "task_run_step_executions" ALTER COLUMN "selectedCandidateKind" TYPE "ExecutionCandidateKind_new" USING ("selectedCandidateKind"::text::"ExecutionCandidateKind_new");
ALTER TABLE "task_execution_delegations" ALTER COLUMN "candidateKind" TYPE "ExecutionCandidateKind_new" USING ("candidateKind"::text::"ExecutionCandidateKind_new");
ALTER TYPE "ExecutionCandidateKind" RENAME TO "ExecutionCandidateKind_old";
ALTER TYPE "ExecutionCandidateKind_new" RENAME TO "ExecutionCandidateKind";
DROP TYPE "ExecutionCandidateKind_old";
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "RuntimeRiskLevel_new" AS ENUM ('LOW', 'STANDARD', 'ELEVATED', 'HIGH', 'PROHIBITED');
ALTER TABLE "execution_policy_profiles" ALTER COLUMN "riskLevel" TYPE "RuntimeRiskLevel_new" USING ("riskLevel"::text::"RuntimeRiskLevel_new");
ALTER TYPE "RuntimeRiskLevel" RENAME TO "RuntimeRiskLevel_old";
ALTER TYPE "RuntimeRiskLevel_new" RENAME TO "RuntimeRiskLevel";
DROP TYPE "RuntimeRiskLevel_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "agent_turns" DROP CONSTRAINT "agent_turns_sessionKey_fkey";

-- AlterTable
ALTER TABLE "agent_sessions" ADD COLUMN     "summary" JSONB;

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "anchoredAt" TIMESTAMP(3),
ADD COLUMN     "merkleLeaf" TEXT;

-- AlterTable
ALTER TABLE "mcp_server_configs" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "onboarding_records" DROP COLUMN "openclawVersion";

-- AlterTable
ALTER TABLE "task_run_step_executions" ADD COLUMN     "sipoc" JSONB;

-- AlterTable
ALTER TABLE "task_sequence_steps" ADD COLUMN     "sipoc" JSONB;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "did" TEXT,
ADD COLUMN     "emailVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailVerifyExpiry" TIMESTAMP(3),
ADD COLUMN     "emailVerifyToken" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "phoneOtp" TEXT,
ADD COLUMN     "phoneOtpExpiry" TIMESTAMP(3),
ADD COLUMN     "phoneVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "veramoMetadata" JSONB;

-- CreateTable
CREATE TABLE "audit_anchors" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "merkleRoot" TEXT NOT NULL,
    "startId" TEXT NOT NULL,
    "endId" TEXT NOT NULL,
    "txHash" TEXT,
    "anchoredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_anchors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gig_contracts" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "contractAddress" TEXT,
    "verifiableCredential" JSONB,
    "terms" JSONB NOT NULL,
    "status" "GigContractStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gig_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "institutional_settlements" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "artifactHash" TEXT NOT NULL,
    "artifactType" TEXT NOT NULL,
    "dltAnchorTxId" TEXT,
    "merkleRoot" TEXT,
    "signatures" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institutional_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gig_contracts_taskId_key" ON "gig_contracts"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "institutional_settlements_taskId_key" ON "institutional_settlements"("taskId");

-- CreateIndex
CREATE INDEX "institutional_settlements_orgId_idx" ON "institutional_settlements"("orgId");

-- CreateIndex
CREATE INDEX "institutional_settlements_taskId_idx" ON "institutional_settlements"("taskId");

-- CreateIndex
DROP INDEX IF EXISTS "agent_memories_orgId_contentHash_key";

-- CreateIndex
CREATE UNIQUE INDEX "agent_memories_orgId_contentHash_key" ON "agent_memories"("orgId", "contentHash");

-- CreateIndex
CREATE INDEX "agent_run_metrics_orgId_idx" ON "agent_run_metrics"("orgId");

-- CreateIndex
CREATE INDEX "agent_run_metrics_sessionKey_idx" ON "agent_run_metrics"("sessionKey");

-- CreateIndex
CREATE UNIQUE INDEX "users_emailVerifyToken_key" ON "users"("emailVerifyToken");

-- CreateIndex
CREATE UNIQUE INDEX "users_did_key" ON "users"("did");

-- AddForeignKey
ALTER TABLE "agent_turns" ADD CONSTRAINT "agent_turns_sessionKey_fkey" FOREIGN KEY ("sessionKey") REFERENCES "agent_sessions"("sessionKey") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_anchors" ADD CONSTRAINT "audit_anchors_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_contracts" ADD CONSTRAINT "gig_contracts_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gig_contracts" ADD CONSTRAINT "gig_contracts_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institutional_settlements" ADD CONSTRAINT "institutional_settlements_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institutional_settlements" ADD CONSTRAINT "institutional_settlements_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_run_metrics" ADD CONSTRAINT "agent_run_metrics_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
