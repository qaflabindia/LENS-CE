CREATE TYPE "MemoryStatus" AS ENUM ('ACTIVE', 'SUPERSEDED', 'CONTESTED');

ALTER TABLE "agent_memories"
ADD COLUMN "subject" TEXT,
ADD COLUMN "validFrom" TIMESTAMP(3),
ADD COLUMN "validUntil" TIMESTAMP(3),
ADD COLUMN "supersededById" TEXT,
ADD COLUMN "status" "MemoryStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "injectedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "utilizedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastInjectedAt" TIMESTAMP(3),
ADD COLUMN "lastUtilizedAt" TIMESTAMP(3);

CREATE INDEX "agent_memories_orgId_subject_status_idx" ON "agent_memories"("orgId", "subject", "status");
CREATE INDEX "agent_memories_orgId_utilizedCount_idx" ON "agent_memories"("orgId", "utilizedCount");

ALTER TABLE "agent_memories"
ADD CONSTRAINT "agent_memories_supersededById_fkey"
FOREIGN KEY ("supersededById") REFERENCES "agent_memories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'MEMORY_EXTRACTION_FAILED';
ALTER TYPE "AgentEventType" ADD VALUE IF NOT EXISTS 'CONTEXT_TRUNCATED';
