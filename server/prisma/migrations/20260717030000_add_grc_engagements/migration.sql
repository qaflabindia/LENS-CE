-- CreateEnum
CREATE TYPE "GrcEngagementPhase" AS ENUM ('PLANNING', 'FIELDWORK', 'REPORTING', 'CLOSED');

-- CreateTable
CREATE TABLE "grc_engagements" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "firm" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "phase" "GrcEngagementPhase" NOT NULL DEFAULT 'PLANNING',
    "auditorUserId" TEXT,
    "accessExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grc_engagements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_audit_requests" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "ref" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "taskId" TEXT,
    "lastAuditorNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grc_audit_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_audit_request_evidence" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grc_audit_request_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "grc_engagements_orgId_phase_idx" ON "grc_engagements"("orgId", "phase");

-- CreateIndex
CREATE INDEX "grc_engagements_auditorUserId_idx" ON "grc_engagements"("auditorUserId");

-- CreateIndex
CREATE INDEX "grc_audit_requests_orgId_engagementId_idx" ON "grc_audit_requests"("orgId", "engagementId");

-- CreateIndex
CREATE INDEX "grc_audit_requests_taskId_idx" ON "grc_audit_requests"("taskId");

-- CreateIndex
CREATE INDEX "grc_audit_request_evidence_orgId_idx" ON "grc_audit_request_evidence"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "grc_audit_request_evidence_requestId_evidenceId_key" ON "grc_audit_request_evidence"("requestId", "evidenceId");

-- AddForeignKey
ALTER TABLE "grc_audit_requests" ADD CONSTRAINT "grc_audit_requests_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "grc_engagements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_audit_request_evidence" ADD CONSTRAINT "grc_audit_request_evidence_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "grc_audit_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_audit_request_evidence" ADD CONSTRAINT "grc_audit_request_evidence_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "grc_evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

