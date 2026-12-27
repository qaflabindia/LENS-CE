-- CreateEnum
CREATE TYPE "ErrorType" AS ENUM ('SELF_CORRECTION', 'CLIENT_REPORTED');

-- AlterEnum
ALTER TYPE "TaskStatus" ADD VALUE 'PENDING_REVIEW';

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "actualQty" INTEGER,
ADD COLUMN     "errorType" "ErrorType";
