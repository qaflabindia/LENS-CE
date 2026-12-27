-- AlterEnum: add SESSION_SEALED to AgentEventType
-- Issued at session terminal state as the final cognitive execution capsule VC (P6e).
ALTER TYPE "AgentEventType" ADD VALUE 'SESSION_SEALED';
