-- AlterTable: add spawn-tree fields to agent_sessions
--
-- parentSessionId  — self-referential FK; null for root sessions (human-delegated)
-- parentAgentDid   — DID of the spawning agent, denormalised for ledger anchoring
-- spawnDepth       — 0 = root; increments by 1 per spawn level

ALTER TABLE "agent_sessions"
    ADD COLUMN "parentSessionId" TEXT,
    ADD COLUMN "parentAgentDid"  TEXT,
    ADD COLUMN "spawnDepth"      INTEGER NOT NULL DEFAULT 0;

-- Self-referential FK: SET NULL so deleting a parent session does not cascade-
-- delete its children — orphaned children retain their history.
ALTER TABLE "agent_sessions"
    ADD CONSTRAINT "agent_sessions_parentSessionId_fkey"
    FOREIGN KEY ("parentSessionId")
    REFERENCES "agent_sessions"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;

-- Index: fast lookup of all child sessions for a given parent
CREATE INDEX "agent_sessions_parentSessionId_idx"
    ON "agent_sessions"("parentSessionId");
