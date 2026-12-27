CREATE TYPE "PromptStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'DEPRECATED');
CREATE TYPE "SkillStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'LISTED', 'DEPRECATED');
CREATE TYPE "StepType" AS ENUM ('PROGRAM', 'CAPABILITY', 'BRANCH', 'LOOP', 'HUMAN_APPROVAL');

CREATE TABLE "prompt_programs" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "authorDid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "status" "PromptStatus" NOT NULL DEFAULT 'DRAFT',
    "template" TEXT NOT NULL,
    "variables" JSONB NOT NULL,
    "outputSchema" JSONB NOT NULL,
    "outputFormat" TEXT NOT NULL DEFAULT 'text',
    "testCases" JSONB NOT NULL,
    "evalScore" DOUBLE PRECISION,
    "composedFrom" TEXT[] NOT NULL,
    "tags" TEXT[] NOT NULL,
    "license" TEXT NOT NULL DEFAULT 'platform-only',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prompt_programs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "skill_definitions" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "authorDid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "status" "SkillStatus" NOT NULL DEFAULT 'DRAFT',
    "inputSchema" JSONB NOT NULL,
    "outputSchema" JSONB NOT NULL,
    "testSuite" JSONB NOT NULL,
    "evalScore" DOUBLE PRECISION,
    "requiredCapabilities" TEXT[] NOT NULL,
    "requiredProviders" TEXT[] NOT NULL,
    "pricing" JSONB,
    "metrics" JSONB,
    "license" TEXT NOT NULL DEFAULT 'platform-only',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "skill_definitions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "skill_steps" (
    "id" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "type" "StepType" NOT NULL,
    "programId" TEXT,
    "capabilityName" TEXT,
    "inputMapping" JSONB NOT NULL,
    "outputMapping" JSONB NOT NULL,
    "condition" TEXT,
    "humanApprovalConfig" JSONB,

    CONSTRAINT "skill_steps_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "prompt_programs_orgId_authorDid_name_version_key" ON "prompt_programs"("orgId", "authorDid", "name", "version");
CREATE INDEX "prompt_programs_orgId_status_idx" ON "prompt_programs"("orgId", "status");
CREATE UNIQUE INDEX "skill_definitions_orgId_authorDid_name_version_key" ON "skill_definitions"("orgId", "authorDid", "name", "version");
CREATE INDEX "skill_definitions_orgId_status_idx" ON "skill_definitions"("orgId", "status");
CREATE UNIQUE INDEX "skill_steps_skillId_order_key" ON "skill_steps"("skillId", "order");
CREATE INDEX "skill_steps_programId_idx" ON "skill_steps"("programId");

ALTER TABLE "prompt_programs" ADD CONSTRAINT "prompt_programs_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "skill_definitions" ADD CONSTRAINT "skill_definitions_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "skill_steps" ADD CONSTRAINT "skill_steps_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "skill_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "skill_steps" ADD CONSTRAINT "skill_steps_programId_fkey" FOREIGN KEY ("programId") REFERENCES "prompt_programs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
