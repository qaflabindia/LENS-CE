-- S3-B: Add cancelledAt so cross-pod cancel is detectable by the running loop
--        via a DB poll at the start of each turn.
ALTER TABLE "agent_sessions" ADD COLUMN "cancelledAt" TIMESTAMP(3);

-- S3-E: Partial index on promptContextHash for Fabric anchor validation lookups.
CREATE INDEX "agent_sessions_promptContextHash_idx"
    ON "agent_sessions"("promptContextHash")
    WHERE "promptContextHash" IS NOT NULL;
