-- CreateEnum
CREATE TYPE "WorksiteType" AS ENUM ('ONSITE', 'REMOTE', 'HYBRID');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "worksiteType" "WorksiteType" NOT NULL DEFAULT 'ONSITE';
ALTER TABLE "users" ADD COLUMN "lastSeenAt" TIMESTAMP(3);
