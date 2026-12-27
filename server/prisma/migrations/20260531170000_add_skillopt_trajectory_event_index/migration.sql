-- SKILLOPT_TRAJECTORY was added to AgentEventType in migration 20260531130000.
-- This migration adds a partial timestamp index on that subset so buildMinibatch
-- queries do index scans instead of sequential scans.

CREATE INDEX "agent_events_skillopt_trajectory_idx"
    ON "agent_events"("timestamp" DESC)
    WHERE "eventType" = 'SKILLOPT_TRAJECTORY';
