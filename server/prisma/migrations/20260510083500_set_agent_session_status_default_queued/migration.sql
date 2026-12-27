-- Apply the QUEUED default after the enum-value migration has committed.
ALTER TABLE "agent_sessions" ALTER COLUMN "status" SET DEFAULT 'QUEUED';
