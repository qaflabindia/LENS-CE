CREATE TABLE "agentic_persona_profiles" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "personaId" TEXT NOT NULL,
    "ownerUserId" TEXT,
    "supervisorUserId" TEXT,
    "did" TEXT NOT NULL,
    "digitalWorkerId" TEXT NOT NULL,
    "personaClass" TEXT NOT NULL DEFAULT 'worker',
    "personaType" TEXT NOT NULL DEFAULT 'llm_agent',
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "roleTitle" TEXT NOT NULL,
    "rolePurpose" TEXT,
    "businessFunction" TEXT,
    "operatingModel" TEXT NOT NULL DEFAULT 'human_supervised',
    "identityLayer" JSONB NOT NULL,
    "ownershipLayer" JSONB NOT NULL,
    "cognitivityLayer" JSONB NOT NULL,
    "controlBoundary" JSONB NOT NULL,
    "coordinationLayer" JSONB,
    "collaborationLayer" JSONB,
    "memoryPolicy" JSONB NOT NULL,
    "contextPolicy" JSONB,
    "tenureLayer" JSONB,
    "governancePolicy" JSONB NOT NULL,
    "runtimeEnvelope" JSONB NOT NULL,
    "trustScore" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "riskClassification" TEXT NOT NULL DEFAULT 'MEDIUM',
    "autonomyLevel" INTEGER NOT NULL DEFAULT 2,
    "publishedToLixedin" BOOLEAN NOT NULL DEFAULT false,
    "lixedinHandle" TEXT,
    "lixedinPublishedAt" TIMESTAMP(3),
    "profileNonce" TEXT NOT NULL,
    "profileDltHash" TEXT,
    "profileDltAnchorTxId" TEXT,
    "lastAnchoredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agentic_persona_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agentic_capability_grants" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "personaProfileId" TEXT NOT NULL,
    "capabilityName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "maturityLevel" INTEGER NOT NULL DEFAULT 0,
    "riskRating" TEXT NOT NULL DEFAULT 'MEDIUM',
    "decisionScope" TEXT NOT NULL DEFAULT 'ADVISORY',
    "evidence" JSONB,
    "restrictions" JSONB,
    "certifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agentic_capability_grants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agentic_trust_snapshots" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "personaProfileId" TEXT NOT NULL,
    "trustScore" DOUBLE PRECISION NOT NULL,
    "reliabilityScore" DOUBLE PRECISION NOT NULL,
    "accuracyScore" DOUBLE PRECISION NOT NULL,
    "groundingScore" DOUBLE PRECISION NOT NULL,
    "safetyScore" DOUBLE PRECISION NOT NULL,
    "securityScore" DOUBLE PRECISION NOT NULL,
    "explainabilityScore" DOUBLE PRECISION NOT NULL,
    "auditabilityScore" DOUBLE PRECISION NOT NULL,
    "complianceScore" DOUBLE PRECISION NOT NULL,
    "recoveryScore" DOUBLE PRECISION NOT NULL,
    "humanSatisfactionScore" DOUBLE PRECISION,
    "evidence" JSONB,
    "measuredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agentic_trust_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agentic_performance_snapshots" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "personaProfileId" TEXT NOT NULL,
    "taskSuccessRate" DOUBLE PRECISION NOT NULL,
    "escalationRate" DOUBLE PRECISION NOT NULL,
    "reworkRate" DOUBLE PRECISION NOT NULL,
    "humanAcceptanceRate" DOUBLE PRECISION NOT NULL,
    "averageExecutionMs" INTEGER,
    "costPerTask" DOUBLE PRECISION,
    "valueDelivered" TEXT,
    "failureRate" DOUBLE PRECISION NOT NULL,
    "policyViolationRate" DOUBLE PRECISION NOT NULL,
    "hallucinationRate" DOUBLE PRECISION,
    "evidence" JSONB,
    "measuredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agentic_performance_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agentic_persona_incidents" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "personaProfileId" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "evidence" JSONB,
    "remediation" JSONB,

    CONSTRAINT "agentic_persona_incidents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "agentic_persona_profiles_personaId_key" ON "agentic_persona_profiles"("personaId");
CREATE UNIQUE INDEX "agentic_persona_profiles_did_key" ON "agentic_persona_profiles"("did");
CREATE UNIQUE INDEX "agentic_persona_profiles_digitalWorkerId_key" ON "agentic_persona_profiles"("digitalWorkerId");
CREATE UNIQUE INDEX "agentic_persona_profiles_lixedinHandle_key" ON "agentic_persona_profiles"("lixedinHandle");
CREATE UNIQUE INDEX "agentic_persona_profiles_profileNonce_key" ON "agentic_persona_profiles"("profileNonce");
CREATE INDEX "agentic_persona_profiles_orgId_idx" ON "agentic_persona_profiles"("orgId");
CREATE INDEX "agentic_persona_profiles_orgId_publishedToLixedin_idx" ON "agentic_persona_profiles"("orgId", "publishedToLixedin");
CREATE INDEX "agentic_persona_profiles_ownerUserId_idx" ON "agentic_persona_profiles"("ownerUserId");
CREATE INDEX "agentic_persona_profiles_supervisorUserId_idx" ON "agentic_persona_profiles"("supervisorUserId");

CREATE UNIQUE INDEX "agentic_capability_grants_personaProfileId_capabilityName_key" ON "agentic_capability_grants"("personaProfileId", "capabilityName");
CREATE INDEX "agentic_capability_grants_orgId_category_idx" ON "agentic_capability_grants"("orgId", "category");
CREATE INDEX "agentic_capability_grants_orgId_riskRating_idx" ON "agentic_capability_grants"("orgId", "riskRating");

CREATE INDEX "agentic_trust_snapshots_orgId_measuredAt_idx" ON "agentic_trust_snapshots"("orgId", "measuredAt");
CREATE INDEX "agentic_trust_snapshots_personaProfileId_measuredAt_idx" ON "agentic_trust_snapshots"("personaProfileId", "measuredAt");

CREATE INDEX "agentic_performance_snapshots_orgId_measuredAt_idx" ON "agentic_performance_snapshots"("orgId", "measuredAt");
CREATE INDEX "agentic_performance_snapshots_personaProfileId_measuredAt_idx" ON "agentic_performance_snapshots"("personaProfileId", "measuredAt");

CREATE INDEX "agentic_persona_incidents_orgId_severity_idx" ON "agentic_persona_incidents"("orgId", "severity");
CREATE INDEX "agentic_persona_incidents_personaProfileId_status_idx" ON "agentic_persona_incidents"("personaProfileId", "status");

ALTER TABLE "agentic_persona_profiles" ADD CONSTRAINT "agentic_persona_profiles_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agentic_persona_profiles" ADD CONSTRAINT "agentic_persona_profiles_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "agent_personas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agentic_persona_profiles" ADD CONSTRAINT "agentic_persona_profiles_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agentic_persona_profiles" ADD CONSTRAINT "agentic_persona_profiles_supervisorUserId_fkey" FOREIGN KEY ("supervisorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "agentic_capability_grants" ADD CONSTRAINT "agentic_capability_grants_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agentic_capability_grants" ADD CONSTRAINT "agentic_capability_grants_personaProfileId_fkey" FOREIGN KEY ("personaProfileId") REFERENCES "agentic_persona_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agentic_trust_snapshots" ADD CONSTRAINT "agentic_trust_snapshots_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agentic_trust_snapshots" ADD CONSTRAINT "agentic_trust_snapshots_personaProfileId_fkey" FOREIGN KEY ("personaProfileId") REFERENCES "agentic_persona_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agentic_performance_snapshots" ADD CONSTRAINT "agentic_performance_snapshots_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agentic_performance_snapshots" ADD CONSTRAINT "agentic_performance_snapshots_personaProfileId_fkey" FOREIGN KEY ("personaProfileId") REFERENCES "agentic_persona_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agentic_persona_incidents" ADD CONSTRAINT "agentic_persona_incidents_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "agentic_persona_incidents" ADD CONSTRAINT "agentic_persona_incidents_personaProfileId_fkey" FOREIGN KEY ("personaProfileId") REFERENCES "agentic_persona_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
