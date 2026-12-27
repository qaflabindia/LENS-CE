-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "fiscalYearEnd" TIMESTAMP(3) NOT NULL DEFAULT '2027-03-31 23:59:59 +00:00',
ADD COLUMN     "fiscalYearStart" TIMESTAMP(3) NOT NULL DEFAULT '2026-04-01 00:00:00 +00:00';

-- AlterTable
ALTER TABLE "schedule_requests" ADD COLUMN     "requesterId" TEXT;

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "requesterId" TEXT;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_requests" ADD CONSTRAINT "schedule_requests_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
