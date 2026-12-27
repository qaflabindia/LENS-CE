-- CreateEnum
CREATE TYPE "MemoryType" AS ENUM ('PROCEDURAL', 'SEMANTIC', 'EPISODIC');

-- CreateTable
CREATE TABLE "agent_memories" (
    "id"             TEXT NOT NULL,
    "orgId"          TEXT NOT NULL,
    "agentRole"      "AgentRole",
    "type"           "MemoryType" NOT NULL,
    "content"        TEXT NOT NULL,
    "sourceTaskId"   TEXT,
    "sourceSession"  TEXT,
    "confidence"     DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "accessCount"    INTEGER NOT NULL DEFAULT 0,
    "lastAccessedAt" TIMESTAMP(3),
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_memories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_memories_orgId_agentRole_type_idx" ON "agent_memories"("orgId", "agentRole", "type");

-- CreateIndex
CREATE INDEX "agent_memories_orgId_accessCount_idx" ON "agent_memories"("orgId", "accessCount");

-- AddForeignKey
ALTER TABLE "agent_memories"
    ADD CONSTRAINT "agent_memories_orgId_fkey"
    FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
