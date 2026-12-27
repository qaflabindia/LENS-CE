-- Add a content hash column for deterministic deduplication of agent memories.
-- Replaces the fragile 60-character prefix LIKE match with a SHA-256 hash
-- of (orgId || ':' || normalized_content).

ALTER TABLE "agent_memories" ADD COLUMN "contentHash" TEXT;

-- Backfill existing rows using MD5 as an approximation (SHA-256 requires pgcrypto).
-- New inserts will use SHA-256 via application code.
UPDATE "agent_memories"
    SET "contentHash" = MD5("orgId" || ':' || lower(regexp_replace("content", '\s+', ' ', 'g')));

-- Unique constraint enforces one memory per (org, normalized content).
CREATE UNIQUE INDEX "agent_memories_orgId_contentHash_key"
    ON "agent_memories"("orgId", "contentHash")
    WHERE "contentHash" IS NOT NULL;
