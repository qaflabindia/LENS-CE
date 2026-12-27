-- CreateEnum
CREATE TYPE "GrcFrameworkStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "GrcMappingStrength" AS ENUM ('FULL', 'PARTIAL');

-- CreateEnum
CREATE TYPE "GrcMappingStatus" AS ENUM ('PROPOSED', 'CONFIRMED', 'REJECTED');

-- AlterTable
ALTER TABLE "grc_controls" ADD COLUMN     "templateKey" TEXT;

-- CreateTable
CREATE TABLE "grc_framework_versions" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "frameworkKey" TEXT NOT NULL,
    "versionLabel" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "authority" TEXT,
    "domain" TEXT,
    "status" "GrcFrameworkStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grc_framework_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_requirements" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "frameworkVersionId" TEXT NOT NULL,
    "parentId" TEXT,
    "ref" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT,

    CONSTRAINT "grc_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grc_control_requirement_maps" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "strength" "GrcMappingStrength" NOT NULL,
    "status" "GrcMappingStatus" NOT NULL DEFAULT 'PROPOSED',
    "confirmedById" TEXT,
    "dltTxId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grc_control_requirement_maps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "grc_framework_versions_orgId_status_idx" ON "grc_framework_versions"("orgId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "grc_framework_versions_orgId_frameworkKey_versionLabel_key" ON "grc_framework_versions"("orgId", "frameworkKey", "versionLabel");

-- CreateIndex
CREATE INDEX "grc_requirements_orgId_idx" ON "grc_requirements"("orgId");

-- CreateIndex
CREATE INDEX "grc_requirements_parentId_idx" ON "grc_requirements"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "grc_requirements_frameworkVersionId_ref_key" ON "grc_requirements"("frameworkVersionId", "ref");

-- CreateIndex
CREATE INDEX "grc_control_requirement_maps_orgId_status_idx" ON "grc_control_requirement_maps"("orgId", "status");

-- CreateIndex
CREATE INDEX "grc_control_requirement_maps_requirementId_idx" ON "grc_control_requirement_maps"("requirementId");

-- CreateIndex
CREATE UNIQUE INDEX "grc_control_requirement_maps_controlId_requirementId_key" ON "grc_control_requirement_maps"("controlId", "requirementId");

-- CreateIndex
CREATE INDEX "grc_controls_orgId_templateKey_idx" ON "grc_controls"("orgId", "templateKey");

-- AddForeignKey
ALTER TABLE "grc_requirements" ADD CONSTRAINT "grc_requirements_frameworkVersionId_fkey" FOREIGN KEY ("frameworkVersionId") REFERENCES "grc_framework_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_requirements" ADD CONSTRAINT "grc_requirements_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "grc_requirements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_control_requirement_maps" ADD CONSTRAINT "grc_control_requirement_maps_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "grc_controls"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grc_control_requirement_maps" ADD CONSTRAINT "grc_control_requirement_maps_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "grc_requirements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

