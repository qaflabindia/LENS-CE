-- CreateEnum
CREATE TYPE "GrcControlTestType" AS ENUM ('DESIGN', 'OPERATING');

-- CreateEnum
CREATE TYPE "GrcControlTestResult" AS ENUM ('EFFECTIVE', 'INEFFECTIVE');

-- CreateTable
CREATE TABLE "grc_control_tests" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "testType" "GrcControlTestType" NOT NULL,
    "result" "GrcControlTestResult" NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "testerId" TEXT NOT NULL,
    "samplingNote" TEXT,
    "rationale" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "dltTxId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grc_control_tests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "grc_control_tests_orgId_controlId_idx" ON "grc_control_tests"("orgId", "controlId");

-- CreateIndex
CREATE INDEX "grc_control_tests_controlId_testType_createdAt_idx" ON "grc_control_tests"("controlId", "testType", "createdAt");

-- AddForeignKey
ALTER TABLE "grc_control_tests" ADD CONSTRAINT "grc_control_tests_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "grc_controls"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

