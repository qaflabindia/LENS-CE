-- AlterEnum
ALTER TYPE "GrcDispatchSubject" ADD VALUE 'INDEPENDENT_AUDIT';

-- AlterTable
ALTER TABLE "grc_controls" ADD COLUMN     "auditIntervalDays" INTEGER;

