-- AlterTable
ALTER TABLE "grc_risks" ADD COLUMN     "nextReviewAt" TIMESTAMP(3),
ADD COLUMN     "reviewIntervalDays" INTEGER;

-- CreateIndex
CREATE INDEX "grc_risks_orgId_nextReviewAt_idx" ON "grc_risks"("orgId", "nextReviewAt");

