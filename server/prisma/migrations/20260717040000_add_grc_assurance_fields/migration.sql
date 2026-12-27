-- CreateEnum
CREATE TYPE "GrcRiskTreatment" AS ENUM ('MITIGATE', 'ACCEPT', 'TRANSFER', 'AVOID');

-- AlterTable
ALTER TABLE "grc_findings" ADD COLUMN     "rootCause" TEXT;

-- AlterTable
ALTER TABLE "grc_risks" ADD COLUMN     "acceptedUntil" TIMESTAMP(3),
ADD COLUMN     "treatment" "GrcRiskTreatment";

