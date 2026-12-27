CREATE TYPE "OnboardingAuditResult" AS ENUM ('PASS', 'WARN', 'FAIL');

CREATE TABLE "onboarding_records" (
    "id"               TEXT         NOT NULL,
    "orgId"            TEXT         NOT NULL,
    "openclawVersion"  TEXT,
    "baselineVersion"  TEXT         NOT NULL,
    "phases"           JSONB        NOT NULL DEFAULT '[]',
    "lastAuditResult"  "OnboardingAuditResult",
    "auditOutput"      TEXT,
    "completedAt"      TIMESTAMP(3),
    "lastRunAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "onboarding_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "onboarding_records_orgId_idx"     ON "onboarding_records"("orgId");
CREATE INDEX "onboarding_records_lastRunAt_idx" ON "onboarding_records"("lastRunAt");

ALTER TABLE "onboarding_records"
    ADD CONSTRAINT "onboarding_records_orgId_fkey"
    FOREIGN KEY ("orgId") REFERENCES "organizations"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
