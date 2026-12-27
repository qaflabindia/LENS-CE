-- CreateEnum
CREATE TYPE "LinkedInSphere" AS ENUM ('PROFESSIONAL', 'OUTSIDE_PROFESSIONAL');

-- CreateEnum
CREATE TYPE "LinkedInRelevance" AS ENUM ('RELEVANT', 'NOT_RELEVANT');

-- AlterTable
ALTER TABLE "linkedin_archive_items" ADD COLUMN     "assessedAt" TIMESTAMP(3),
ADD COLUMN     "assessedBy" TEXT,
ADD COLUMN     "harmReason" TEXT,
ADD COLUMN     "harmScore" INTEGER,
ADD COLUMN     "relevance" "LinkedInRelevance",
ADD COLUMN     "sphere" "LinkedInSphere";

-- CreateTable
CREATE TABLE "linkedin_assessment_runs" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "items" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "linkedin_assessment_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "linkedin_assessment_runs_profileId_idx" ON "linkedin_assessment_runs"("profileId");

-- CreateIndex
CREATE INDEX "linkedin_archive_items_profileId_harmScore_idx" ON "linkedin_archive_items"("profileId", "harmScore");

-- AddForeignKey
ALTER TABLE "linkedin_assessment_runs" ADD CONSTRAINT "linkedin_assessment_runs_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

