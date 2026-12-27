-- AlterTable
ALTER TABLE "schedule_requests" ADD COLUMN     "assignedTo" TEXT,
ADD COLUMN     "reviewerId" TEXT,
ADD COLUMN     "teamId" TEXT;
