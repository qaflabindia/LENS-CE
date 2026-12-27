-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "autonomousIntervalMins" INTEGER,
ADD COLUMN     "autonomousWindowEnd" TIMESTAMP(3),
ADD COLUMN     "autonomousWindowStart" TIMESTAMP(3);
