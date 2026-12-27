ALTER TABLE "agent_events" ADD COLUMN "sequence" INTEGER;
CREATE SEQUENCE "agent_events_sequence_seq";

WITH ranked AS (
    SELECT
        "id",
        ROW_NUMBER() OVER (ORDER BY "timestamp", "id") AS sequence
    FROM "agent_events"
)
UPDATE "agent_events" AS events
SET "sequence" = ranked.sequence
FROM ranked
WHERE events."id" = ranked."id";

ALTER TABLE "agent_events" ALTER COLUMN "sequence" SET NOT NULL;
ALTER TABLE "agent_events" ALTER COLUMN "sequence" SET DEFAULT nextval('"agent_events_sequence_seq"');
SELECT setval('"agent_events_sequence_seq"', COALESCE((SELECT MAX("sequence") FROM "agent_events"), 0) + 1, false);
CREATE UNIQUE INDEX "agent_events_agentSessionId_sequence_key" ON "agent_events"("agentSessionId", "sequence");
