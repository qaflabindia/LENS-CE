UPDATE "agent_memories"
SET
    "status" = 'CONTESTED',
    "validUntil" = NULL,
    "supersededById" = NULL
WHERE
    "status" = 'SUPERSEDED'
    AND "supersededById" IS NOT NULL;
