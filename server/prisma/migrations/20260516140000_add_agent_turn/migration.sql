-- CreateTable
CREATE TABLE "agent_turns" (
    "id"            TEXT NOT NULL,
    "sessionKey"    TEXT NOT NULL,
    "turnIndex"     INTEGER NOT NULL,
    "assistantText" TEXT,
    "toolCalls"     JSONB,
    "toolResults"   JSONB,
    "inputTokens"   INTEGER NOT NULL DEFAULT 0,
    "outputTokens"  INTEGER NOT NULL DEFAULT 0,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_turns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_turns_sessionKey_turnIndex_key" ON "agent_turns"("sessionKey", "turnIndex");

-- CreateIndex
CREATE INDEX "agent_turns_sessionKey_idx" ON "agent_turns"("sessionKey");

-- AddForeignKey
ALTER TABLE "agent_turns" ADD CONSTRAINT "agent_turns_sessionKey_fkey"
    FOREIGN KEY ("sessionKey") REFERENCES "agent_sessions"("sessionKey") ON DELETE CASCADE ON UPDATE CASCADE;
