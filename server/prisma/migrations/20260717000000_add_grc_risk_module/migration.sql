-- CreateEnum
CREATE TYPE "GrcControlStatus" AS ENUM ('NOT_IMPLEMENTED', 'NEEDS_EVIDENCE', 'OPERATING', 'FAILING');

-- CreateEnum
CREATE TYPE "GrcEvidenceSource" AS ENUM ('MANUAL', 'LINK', 'AGENT');

-- CreateEnum
CREATE TYPE "GrcEvidenceState" AS ENUM ('FRESH', 'EXPIRING', 'EXPIRED');

-- CreateEnum
CREATE TYPE "GrcFindingSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "GrcFindingStatus" AS ENUM ('OPEN', 'REMEDIATION', 'VERIFICATION', 'CLOSED');

-- CreateEnum
CREATE TYPE "GrcRiskStatus" AS ENUM ('IDENTIFIED', 'ASSESSED', 'UNDER_TREATMENT', 'ACCEPTED', 'CLOSED');

-- CreateEnum
CREATE TYPE "GrcAnchorState" AS ENUM ('NOT_REQUIRED', 'PENDING', 'ANCHORED', 'FAILED');

-- CreateEnum
CREATE TYPE "GrcDispatchSubject" AS ENUM ('EVIDENCE_REFRESH', 'REMEDIATION', 'PBC_REQUEST', 'MAPPING_REVIEW', 'RISK_REVIEW');

-- CreateTable
CREATE TABLE "grc_controls" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "ownerId" TEXT,
    "status" "GrcControlStatus" NOT NULL DEFAULT 'NOT_IMPLEMENTED',
    "reviewIntervalDays" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grc_controls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_evidence" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" "GrcEvidenceSource" NOT NULL DEFAULT 'MANUAL',
    "uri" TEXT,
    "artifactHash" TEXT,
    "collectedAt" TIMESTAMP(3) NOT NULL,
    "refreshIntervalDays" INTEGER NOT NULL,
    "state" "GrcEvidenceState" NOT NULL DEFAULT 'FRESH',
    "ownerId" TEXT,
    "dltTxId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grc_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_findings" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "controlId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "severity" "GrcFindingSeverity" NOT NULL,
    "source" TEXT NOT NULL,
    "status" "GrcFindingStatus" NOT NULL DEFAULT 'OPEN',
    "verifierId" TEXT,
    "anchorState" "GrcAnchorState" NOT NULL DEFAULT 'NOT_REQUIRED',
    "dltTxId" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grc_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_risks" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "status" "GrcRiskStatus" NOT NULL DEFAULT 'IDENTIFIED',
    "inherentScore" INTEGER NOT NULL DEFAULT 0,
    "residualScore" INTEGER NOT NULL DEFAULT 0,
    "appetiteBreach" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grc_risks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_risk_control_links" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grc_risk_control_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_risk_assessments" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "riskId" TEXT NOT NULL,
    "likelihood" INTEGER NOT NULL,
    "impact" INTEGER NOT NULL,
    "inherentScore" INTEGER NOT NULL,
    "residualScore" INTEGER NOT NULL,
    "methodVersion" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "assessorId" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "anchorState" "GrcAnchorState" NOT NULL DEFAULT 'NOT_REQUIRED',
    "dltTxId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grc_risk_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_dispatches" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "subjectType" "GrcDispatchSubject" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grc_dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "grc_controls_orgId_status_idx" ON "grc_controls"("orgId", "status");

-- CreateIndex
CREATE INDEX "grc_evidence_orgId_state_idx" ON "grc_evidence"("orgId", "state");

-- CreateIndex
CREATE INDEX "grc_evidence_controlId_idx" ON "grc_evidence"("controlId");

-- CreateIndex
CREATE INDEX "grc_findings_orgId_status_idx" ON "grc_findings"("orgId", "status");

-- CreateIndex
CREATE INDEX "grc_findings_controlId_idx" ON "grc_findings"("controlId");

-- CreateIndex
CREATE INDEX "grc_risks_orgId_status_idx" ON "grc_risks"("orgId", "status");

-- CreateIndex
CREATE INDEX "grc_risk_control_links_orgId_idx" ON "grc_risk_control_links"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "grc_risk_control_links_riskId_controlId_key" ON "grc_risk_control_links"("riskId", "controlId");

-- CreateIndex
CREATE INDEX "grc_risk_assessments_orgId_riskId_idx" ON "grc_risk_assessments"("orgId", "riskId");

-- CreateIndex
CREATE INDEX "grc_dispatches_orgId_idx" ON "grc_dispatches"("orgId");

-- CreateIndex
CREATE INDEX "grc_dispatches_taskId_idx" ON "grc_dispatches"("taskId");

-- CreateIndex
CREATE INDEX "grc_dispatches_subjectType_subjectId_idx" ON "grc_dispatches"("subjectType", "subjectId");

-- AddForeignKey
ALTER TABLE "grc_evidence" ADD CONSTRAINT "grc_evidence_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "grc_controls"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_findings" ADD CONSTRAINT "grc_findings_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "grc_controls"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_risk_control_links" ADD CONSTRAINT "grc_risk_control_links_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "grc_risks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_risk_control_links" ADD CONSTRAINT "grc_risk_control_links_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "grc_controls"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_risk_assessments" ADD CONSTRAINT "grc_risk_assessments_riskId_fkey" FOREIGN KEY ("riskId") REFERENCES "grc_risks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

