/*
  Warnings:

  - You are about to drop the column `agentSessionId` on the `task_run_step_executions` table. All the data in the column will be lost.
  - You are about to drop the column `delegationId` on the `task_run_step_executions` table. All the data in the column will be lost.

*/
-- CreateEnum
CREATE TYPE "ModelTier" AS ENUM ('HAIKU', 'SONNET', 'OPUS');

-- AlterEnum
ALTER TYPE "ExecutionCandidateKind" ADD VALUE 'ANTHROPIC_SDK';

-- AlterEnum
ALTER TYPE "RuntimeType" ADD VALUE 'DIRECT_SDK';

-- DropForeignKey
ALTER TABLE "task_run_step_executions" DROP CONSTRAINT "task_run_step_executions_agentSessionId_fkey";

-- DropForeignKey
ALTER TABLE "task_run_step_executions" DROP CONSTRAINT "task_run_step_executions_delegationId_fkey";

-- DropIndex
DROP INDEX "task_run_step_executions_agentSessionId_idx";

-- DropIndex
DROP INDEX "task_run_step_executions_delegationId_idx";

-- AlterTable
ALTER TABLE "onboarding_records" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "provider_profiles" ADD COLUMN     "modelTier" "ModelTier" DEFAULT 'SONNET';

-- AlterTable
ALTER TABLE "task_run_step_executions" DROP COLUMN "agentSessionId",
DROP COLUMN "delegationId",
ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "task_runs" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "task_sequence_steps" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "task_sequences" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "agent_sessions_stepExecutionId_idx" ON "agent_sessions"("stepExecutionId");

-- AddForeignKey
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_stepExecutionId_fkey" FOREIGN KEY ("stepExecutionId") REFERENCES "task_run_step_executions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
