CREATE TYPE "EmploymentStatus" AS ENUM ('CURRENT', 'ALUMNI');
CREATE TYPE "AlumniStatus" AS ENUM ('ACTIVE', 'OPTED_OUT');
CREATE TYPE "VCType" AS ENUM ('EMPLOYMENT', 'DEPARTURE_ATTESTATION', 'SKILL_ATTESTATION', 'PERSONA_CERTIFICATION', 'IMPORTED');
CREATE TYPE "VCStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');
CREATE TYPE "InternalPostType" AS ENUM ('ROLE', 'PROJECT', 'CONTRACT', 'SECONDMENT');
CREATE TYPE "PostStatus" AS ENUM ('OPEN', 'FILLED', 'CANCELLED');
CREATE TYPE "ConnectionSource" AS ENUM ('COLLEAGUE', 'ALUMNI', 'EXCHANGE', 'DIRECT');
CREATE TYPE "ConnectionStatus" AS ENUM ('ACTIVE', 'PENDING', 'DISCONNECTED');
CREATE TYPE "SkillVerificationSource" AS ENUM ('SELF_REPORTED', 'PEER_ATTESTED', 'ORG_ATTESTED', 'TASK_PROVEN');

CREATE TABLE "professional_identity_objects" (
    "id" TEXT NOT NULL,
    "did" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "location" TEXT,
    "about" TEXT,
    "visibilitySettings" JSONB NOT NULL,
    "taskHistory" JSONB,
    "reputation" JSONB,
    "authoredAssets" JSONB,
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "professional_identity_objects_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "employment_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgDid" TEXT NOT NULL,
    "orgId" TEXT,
    "orgName" TEXT NOT NULL,
    "orgLogoUrl" TEXT,
    "roleTitle" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "seniorityBand" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "status" "EmploymentStatus" NOT NULL DEFAULT 'CURRENT',
    "credentialId" TEXT NOT NULL,
    "managerDid" TEXT,
    "performanceAttestation" TEXT,
    "contributions" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "verified_skill_records" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "skillName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "verificationSource" "SkillVerificationSource" NOT NULL,
    "verifierDid" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "credentialId" TEXT,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "proficiencyLevel" TEXT NOT NULL DEFAULT 'demonstrated',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verified_skill_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "alumni_memberships" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "orgDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "orgName" TEXT NOT NULL,
    "memberDid" TEXT NOT NULL,
    "tenureStart" TIMESTAMP(3) NOT NULL,
    "tenureEnd" TIMESTAMP(3) NOT NULL,
    "finalRole" TEXT NOT NULL,
    "membershipStatus" "AlumniStatus" NOT NULL DEFAULT 'ACTIVE',
    "visibilityToAlumni" TEXT NOT NULL DEFAULT 'full',
    "alumniChannelId" TEXT NOT NULL,
    "joinedAlumniAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "alumni_memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "personal_identity_vaults" (
    "id" TEXT NOT NULL,
    "did" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "personal_identity_vaults_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "verifiable_credential_records" (
    "id" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "credentialType" "VCType" NOT NULL,
    "issuerDid" TEXT NOT NULL,
    "subjectDid" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "status" "VCStatus" NOT NULL DEFAULT 'ACTIVE',
    "anchorTxId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verifiable_credential_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "corporate_profiles" (
    "id" TEXT NOT NULL,
    "orgDid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT,
    "industry" TEXT,
    "size" TEXT,
    "headquarters" TEXT,
    "website" TEXT,
    "logoUrl" TEXT,
    "verificationStatus" TEXT NOT NULL DEFAULT 'unverified',
    "verifiedAt" TIMESTAMP(3),
    "orgGovernanceDid" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "corporate_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "internal_posts" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "type" "InternalPostType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "requiredSkills" TEXT[],
    "preferredCertGrade" TEXT,
    "duration" TEXT,
    "compensation" TEXT,
    "audienceScope" TEXT NOT NULL DEFAULT 'current_employees',
    "status" "PostStatus" NOT NULL DEFAULT 'OPEN',
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closesAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "internal_posts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pio_connections" (
    "id" TEXT NOT NULL,
    "pioDid" TEXT NOT NULL,
    "connectedDid" TEXT NOT NULL,
    "connectionSource" "ConnectionSource" NOT NULL,
    "sharedOrgDid" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "ConnectionStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "pio_connections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "professional_identity_objects_did_key" ON "professional_identity_objects"("did");
CREATE UNIQUE INDEX "professional_identity_objects_userId_key" ON "professional_identity_objects"("userId");
CREATE INDEX "professional_identity_objects_orgId_idx" ON "professional_identity_objects"("orgId");
CREATE INDEX "professional_identity_objects_displayName_idx" ON "professional_identity_objects"("displayName");
CREATE INDEX "employment_records_pioDid_status_idx" ON "employment_records"("pioDid", "status");
CREATE INDEX "employment_records_orgDid_status_idx" ON "employment_records"("orgDid", "status");
CREATE INDEX "employment_records_orgId_idx" ON "employment_records"("orgId");
CREATE UNIQUE INDEX "verified_skill_records_pioDid_skillName_verificationSource_key" ON "verified_skill_records"("pioDid", "skillName", "verificationSource");
CREATE INDEX "verified_skill_records_orgId_skillName_idx" ON "verified_skill_records"("orgId", "skillName");
CREATE INDEX "verified_skill_records_pioDid_idx" ON "verified_skill_records"("pioDid");
CREATE UNIQUE INDEX "alumni_memberships_pioDid_orgDid_key" ON "alumni_memberships"("pioDid", "orgDid");
CREATE INDEX "alumni_memberships_orgId_membershipStatus_idx" ON "alumni_memberships"("orgId", "membershipStatus");
CREATE INDEX "alumni_memberships_orgDid_membershipStatus_idx" ON "alumni_memberships"("orgDid", "membershipStatus");
CREATE UNIQUE INDEX "personal_identity_vaults_did_key" ON "personal_identity_vaults"("did");
CREATE UNIQUE INDEX "personal_identity_vaults_userId_key" ON "personal_identity_vaults"("userId");
CREATE INDEX "personal_identity_vaults_orgId_idx" ON "personal_identity_vaults"("orgId");
CREATE INDEX "verifiable_credential_records_vaultId_credentialType_idx" ON "verifiable_credential_records"("vaultId", "credentialType");
CREATE INDEX "verifiable_credential_records_subjectDid_status_idx" ON "verifiable_credential_records"("subjectDid", "status");
CREATE INDEX "verifiable_credential_records_issuerDid_idx" ON "verifiable_credential_records"("issuerDid");
CREATE UNIQUE INDEX "corporate_profiles_orgDid_key" ON "corporate_profiles"("orgDid");
CREATE UNIQUE INDEX "corporate_profiles_orgId_key" ON "corporate_profiles"("orgId");
CREATE INDEX "internal_posts_orgId_status_idx" ON "internal_posts"("orgId", "status");
CREATE INDEX "internal_posts_type_status_idx" ON "internal_posts"("type", "status");
CREATE UNIQUE INDEX "pio_connections_pioDid_connectedDid_key" ON "pio_connections"("pioDid", "connectedDid");
CREATE INDEX "pio_connections_connectedDid_idx" ON "pio_connections"("connectedDid");
CREATE INDEX "pio_connections_connectionSource_status_idx" ON "pio_connections"("connectionSource", "status");

ALTER TABLE "professional_identity_objects" ADD CONSTRAINT "professional_identity_objects_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "professional_identity_objects" ADD CONSTRAINT "professional_identity_objects_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "employment_records" ADD CONSTRAINT "employment_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employment_records" ADD CONSTRAINT "employment_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "verified_skill_records" ADD CONSTRAINT "verified_skill_records_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "verified_skill_records" ADD CONSTRAINT "verified_skill_records_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "alumni_memberships" ADD CONSTRAINT "alumni_memberships_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "alumni_memberships" ADD CONSTRAINT "alumni_memberships_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "personal_identity_vaults" ADD CONSTRAINT "personal_identity_vaults_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "personal_identity_vaults" ADD CONSTRAINT "personal_identity_vaults_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "verifiable_credential_records" ADD CONSTRAINT "verifiable_credential_records_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "personal_identity_vaults"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "corporate_profiles" ADD CONSTRAINT "corporate_profiles_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "internal_posts" ADD CONSTRAINT "internal_posts_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "internal_posts" ADD CONSTRAINT "internal_posts_corporateProfile_fkey" FOREIGN KEY ("orgId") REFERENCES "corporate_profiles"("orgId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pio_connections" ADD CONSTRAINT "pio_connections_pioDid_fkey" FOREIGN KEY ("pioDid") REFERENCES "professional_identity_objects"("did") ON DELETE CASCADE ON UPDATE CASCADE;
