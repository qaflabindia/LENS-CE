ALTER TYPE "ProfileType" ADD VALUE IF NOT EXISTS 'BRAND';
ALTER TYPE "ProfileType" ADD VALUE IF NOT EXISTS 'PRODUCT';
ALTER TYPE "ProfileType" ADD VALUE IF NOT EXISTS 'SERVICE';
ALTER TYPE "ProfileType" ADD VALUE IF NOT EXISTS 'PROGRAM';
ALTER TYPE "ProfileType" ADD VALUE IF NOT EXISTS 'SHOWCASE';

CREATE TYPE "ProfessionalClaimType" AS ENUM ('IDENTITY_SUMMARY', 'EXPERIENCE', 'QUALIFICATION', 'CERTIFICATION', 'ACHIEVEMENT', 'SKILL', 'PROJECT_CONTRIBUTION', 'PRODUCT_CONTRIBUTION', 'SERVICE_OFFERING', 'PUBLICATION', 'VOLUNTEERING', 'LANGUAGE', 'INTEREST');
CREATE TYPE "ClaimStatus" AS ENUM ('DRAFT', 'ASSERTED', 'CORROBORATED', 'VERIFIED', 'DISPUTED', 'EXPIRED', 'REVOKED');
CREATE TYPE "ClaimSourceType" AS ENUM ('SELF', 'PERSON', 'AGENT', 'ORGANIZATION', 'DOCUMENT_IMPORT', 'FEDERATION');
CREATE TYPE "EvidenceKind" AS ENUM ('DOCUMENT', 'CERTIFICATE', 'PRESENTATION', 'MEDIA', 'URL', 'SIGNATURE', 'HASH', 'DATASET', 'OTHER');
CREATE TYPE "AttestationType" AS ENUM ('RECOMMENDATION', 'REFERENCE', 'ENDORSEMENT', 'CORROBORATION', 'VERIFICATION', 'CERTIFICATION', 'DISPUTE');
CREATE TYPE "AttestationStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED', 'DISPUTED');
CREATE TYPE "DisclosureAudience" AS ENUM ('PUBLIC', 'NETWORK', 'APPROVED_ORGANIZATIONS', 'NAMED_RECIPIENT', 'PRIVATE');
CREATE TYPE "ConsentStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');
CREATE TYPE "ProfessionalViewType" AS ENUM ('PROFILE', 'CV', 'SHOWCASE', 'PORTFOLIO', 'CASE_STUDY');

CREATE TABLE "disclosure_policies" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "audience" "DisclosureAudience" NOT NULL,
    "purposes" TEXT[] NOT NULL DEFAULT '{}',
    "allowedGranteeDids" TEXT[] NOT NULL DEFAULT '{}',
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "disclosure_policies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "professional_claims" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "assertedById" TEXT NOT NULL,
    "type" "ProfessionalClaimType" NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "value" JSONB NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'DRAFT',
    "sourceType" "ClaimSourceType" NOT NULL,
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "disclosurePolicyId" TEXT,
    "legacyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "professional_claims_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "evidence_objects" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "kind" "EvidenceKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "fileName" TEXT,
    "mimeType" TEXT,
    "storageKey" TEXT,
    "sourceUrl" TEXT,
    "checksum" TEXT,
    "metadata" JSONB,
    "disclosurePolicyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "evidence_objects_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "claim_evidence" (
    "claimId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "relevance" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "claim_evidence_pkey" PRIMARY KEY ("claimId", "evidenceId")
);

CREATE TABLE "claim_attestations" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "issuerId" TEXT NOT NULL,
    "type" "AttestationType" NOT NULL,
    "status" "AttestationStatus" NOT NULL DEFAULT 'ACTIVE',
    "statement" TEXT,
    "signature" TEXT,
    "proofHash" TEXT,
    "metadata" JSONB,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "claim_attestations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "consent_grants" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "granteeId" TEXT,
    "granteeDid" TEXT,
    "purpose" TEXT NOT NULL,
    "scopes" JSONB NOT NULL,
    "status" "ConsentStatus" NOT NULL DEFAULT 'ACTIVE',
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "consent_grants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "professional_views" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "type" "ProfessionalViewType" NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "layout" TEXT NOT NULL,
    "theme" JSONB NOT NULL,
    "configuration" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "disclosurePolicyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "professional_views_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "disclosure_policies_ownerId_name_key" ON "disclosure_policies"("ownerId", "name");
CREATE INDEX "disclosure_policies_ownerId_audience_idx" ON "disclosure_policies"("ownerId", "audience");
CREATE UNIQUE INDEX "professional_claims_legacyKey_key" ON "professional_claims"("legacyKey");
CREATE INDEX "professional_claims_subjectId_type_status_idx" ON "professional_claims"("subjectId", "type", "status");
CREATE INDEX "professional_claims_assertedById_createdAt_idx" ON "professional_claims"("assertedById", "createdAt");
CREATE INDEX "professional_claims_disclosurePolicyId_idx" ON "professional_claims"("disclosurePolicyId");
CREATE INDEX "evidence_objects_ownerId_kind_idx" ON "evidence_objects"("ownerId", "kind");
CREATE INDEX "evidence_objects_checksum_idx" ON "evidence_objects"("checksum");
CREATE INDEX "claim_evidence_evidenceId_idx" ON "claim_evidence"("evidenceId");
CREATE UNIQUE INDEX "claim_attestations_claimId_issuerId_type_key" ON "claim_attestations"("claimId", "issuerId", "type");
CREATE INDEX "claim_attestations_issuerId_issuedAt_idx" ON "claim_attestations"("issuerId", "issuedAt");
CREATE INDEX "consent_grants_ownerId_status_validUntil_idx" ON "consent_grants"("ownerId", "status", "validUntil");
CREATE INDEX "consent_grants_granteeId_status_idx" ON "consent_grants"("granteeId", "status");
CREATE UNIQUE INDEX "professional_views_ownerId_slug_key" ON "professional_views"("ownerId", "slug");
CREATE INDEX "professional_views_ownerId_type_isPublished_idx" ON "professional_views"("ownerId", "type", "isPublished");

ALTER TABLE "disclosure_policies" ADD CONSTRAINT "disclosure_policies_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "professional_claims" ADD CONSTRAINT "professional_claims_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "professional_claims" ADD CONSTRAINT "professional_claims_assertedById_fkey" FOREIGN KEY ("assertedById") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "professional_claims" ADD CONSTRAINT "professional_claims_disclosurePolicyId_fkey" FOREIGN KEY ("disclosurePolicyId") REFERENCES "disclosure_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "evidence_objects" ADD CONSTRAINT "evidence_objects_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "evidence_objects" ADD CONSTRAINT "evidence_objects_disclosurePolicyId_fkey" FOREIGN KEY ("disclosurePolicyId") REFERENCES "disclosure_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "claim_evidence" ADD CONSTRAINT "claim_evidence_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "professional_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "claim_evidence" ADD CONSTRAINT "claim_evidence_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "evidence_objects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "claim_attestations" ADD CONSTRAINT "claim_attestations_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "professional_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "claim_attestations" ADD CONSTRAINT "claim_attestations_issuerId_fkey" FOREIGN KEY ("issuerId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consent_grants" ADD CONSTRAINT "consent_grants_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consent_grants" ADD CONSTRAINT "consent_grants_granteeId_fkey" FOREIGN KEY ("granteeId") REFERENCES "public_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "professional_views" ADD CONSTRAINT "professional_views_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "professional_views" ADD CONSTRAINT "professional_views_disclosurePolicyId_fkey" FOREIGN KEY ("disclosurePolicyId") REFERENCES "disclosure_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
