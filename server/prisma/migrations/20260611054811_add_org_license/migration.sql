-- CreateEnum
CREATE TYPE "LicensePlan" AS ENUM ('COMMUNITY', 'PROFESSIONAL', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "LicenseStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED', 'PENDING');

-- CreateTable
CREATE TABLE "org_licenses" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "plan" "LicensePlan" NOT NULL DEFAULT 'COMMUNITY',
    "maxMembers" INTEGER NOT NULL DEFAULT 10,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "issuedBy" TEXT,
    "licenseKey" TEXT NOT NULL,
    "status" "LicenseStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,

    CONSTRAINT "org_licenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "org_licenses_orgId_key" ON "org_licenses"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "org_licenses_licenseKey_key" ON "org_licenses"("licenseKey");

-- AddForeignKey
ALTER TABLE "org_licenses" ADD CONSTRAINT "org_licenses_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
