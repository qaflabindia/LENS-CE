-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AgentBlockedCategory" ADD VALUE 'SKILL_POOL_RESTRICTION';
ALTER TYPE "AgentBlockedCategory" ADD VALUE 'STEPS_DELEGATED';

-- AlterTable
ALTER TABLE "online_profile_records" ALTER COLUMN "platform" DROP DEFAULT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "verificationRequired" BOOLEAN NOT NULL DEFAULT true;
