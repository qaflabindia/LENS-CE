-- AlterEnum: add RecoverySkipped to SupervisionEventType
-- ADD VALUE cannot run inside a transaction on PostgreSQL < 12;
-- LENS targets PostgreSQL 14+ where this is safe inside a transaction.
ALTER TYPE "SupervisionEventType" ADD VALUE IF NOT EXISTS 'RecoverySkipped';
