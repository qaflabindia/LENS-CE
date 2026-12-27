/*
  Warnings:

  - You are about to drop the column `requesterId` on the `schedule_requests` table. All the data in the column will be lost.
  - You are about to drop the column `requesterId` on the `tasks` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "schedule_requests" DROP CONSTRAINT "schedule_requests_requesterId_fkey";

-- DropForeignKey
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_requesterId_fkey";

-- AlterTable
ALTER TABLE "schedule_requests" DROP COLUMN "requesterId",
ADD COLUMN     "createdById" TEXT;

-- AlterTable
ALTER TABLE "tasks" DROP COLUMN "requesterId",
ADD COLUMN     "createdById" TEXT;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_requests" ADD CONSTRAINT "schedule_requests_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
