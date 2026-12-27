-- AlterTable
ALTER TABLE "agent_sessions" ADD COLUMN "agentUserId" TEXT;

-- CreateIndex
CREATE INDEX "agent_sessions_agentUserId_idx" ON "agent_sessions"("agentUserId");

-- AddForeignKey
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_agentUserId_fkey"
    FOREIGN KEY ("agentUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
