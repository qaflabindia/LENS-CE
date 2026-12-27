-- CreateEnum
CREATE TYPE "PublisherStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "ProfileType" AS ENUM ('HUMAN', 'PERSONA', 'COMPANY', 'PROJECT', 'NEWSLETTER', 'EVENT', 'JOB');

-- CreateEnum
CREATE TYPE "AutonomyLevel" AS ENUM ('SUPERVISED', 'SEMI_AUTONOMOUS', 'AUTONOMOUS');

-- CreateEnum
CREATE TYPE "RiskClass" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "CertStatus" AS ENUM ('UNCERTIFIED', 'IN_REVIEW', 'CERTIFIED', 'REVOKED');

-- CreateEnum
CREATE TYPE "AuditStatus" AS ENUM ('NOT_AUDITED', 'IN_PROGRESS', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "SectionType" AS ENUM ('ABOUT', 'SERVICES', 'FEATURED', 'ACTIVITY_SUMMARY', 'EXPERIENCE', 'EDUCATION', 'SKILLS', 'PROJECTS', 'PUBLICATIONS', 'RECOMMENDATIONS', 'VOLUNTEERING', 'HONORS', 'LANGUAGES', 'INTERESTS', 'CAPABILITIES', 'GOVERNANCE_SUMMARY', 'AUTONOMY_BOUNDARY', 'TRUST_METRICS', 'CERTIFICATIONS', 'AUDIT_HISTORY');

-- CreateEnum
CREATE TYPE "SectionVisibility" AS ENUM ('PUBLIC', 'CONNECTIONS_ONLY', 'OWNER_ONLY');

-- CreateEnum
CREATE TYPE "TrustBadgeType" AS ENUM ('SELF_DECLARED', 'EMAIL_VERIFIED', 'DOMAIN_VERIFIED', 'ORG_VERIFIED', 'LENS_VERIFIED', 'DLT_ANCHORED', 'CERTIFIED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "AnchorEventType" AS ENUM ('INITIAL', 'UPDATE', 'RENEWAL', 'REVOCATION');

-- CreateEnum
CREATE TYPE "RelationshipType" AS ENUM ('CONNECT', 'FOLLOW', 'SUBSCRIBE', 'ENDORSE', 'RECOMMEND', 'CERTIFY', 'MENTION', 'OWN', 'COLLABORATE', 'DELEGATE', 'BLOCK');

-- CreateEnum
CREATE TYPE "RelationshipStatus" AS ENUM ('PENDING', 'ACTIVE', 'REJECTED', 'WITHDRAWN', 'ENDED');

-- CreateEnum
CREATE TYPE "ContentType" AS ENUM ('POST', 'ARTICLE', 'DOCUMENT', 'IMAGE_GALLERY', 'VIDEO', 'NEWSLETTER_ISSUE', 'SHARE', 'JOB_POST', 'EVENT_POST');

-- CreateEnum
CREATE TYPE "ContentVisibility" AS ENUM ('PUBLIC', 'CONNECTIONS_ONLY', 'OWNER_ONLY');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('CONNECTION_REQUEST', 'CONNECTION_ACCEPTED', 'FOLLOW', 'ENDORSE', 'RECOMMENDATION', 'CONTENT_MENTION', 'PROFILE_VIEW', 'TRUST_BADGE_GRANTED', 'VERIFICATION_COMPLETE', 'PUBLICATION_APPROVED', 'PUBLICATION_REJECTED', 'ADMIN_ACTION');

-- CreateEnum
CREATE TYPE "PublicationEventType" AS ENUM ('HUMAN_PROFILE_PUBLISH', 'HUMAN_PROFILE_UPDATE', 'AGENT_PROFILE_PUBLISH', 'AGENT_PROFILE_UPDATE', 'UNPUBLISH', 'TOMBSTONE');

-- CreateEnum
CREATE TYPE "ProcessingStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TombstoneReason" AS ENUM ('OWNER_REQUEST', 'TENANT_UNPUBLISH', 'ADMIN_SUSPENSION', 'POLICY_VIOLATION');

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'MODERATOR', 'ANALYST');

-- CreateTable
CREATE TABLE "trusted_publishers" (
    "id" TEXT NOT NULL,
    "tenantDid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "publicKeyPem" TEXT NOT NULL,
    "status" "PublisherStatus" NOT NULL DEFAULT 'ACTIVE',
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastPublishedAt" TIMESTAMP(3),
    "publicationCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "trusted_publishers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_accounts" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "emailVerifyToken" TEXT,
    "emailVerifyExpiry" TIMESTAMP(3),
    "passwordResetToken" TEXT,
    "passwordResetExpiry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastLoginAt" TIMESTAMP(3),

    CONSTRAINT "public_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_sessions" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "public_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_profiles" (
    "id" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "type" "ProfileType" NOT NULL,
    "displayName" TEXT NOT NULL,
    "tagline" TEXT,
    "avatarUrl" TEXT,
    "bannerUrl" TEXT,
    "did" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isSuspended" BOOLEAN NOT NULL DEFAULT false,
    "isClaimed" BOOLEAN NOT NULL DEFAULT false,
    "searchText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "accountId" TEXT,

    CONSTRAINT "public_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "human_profiles" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "pronouns" TEXT,
    "headline" TEXT,
    "summary" TEXT,
    "location" TEXT,
    "country" TEXT,
    "industry" TEXT,
    "openToWork" BOOLEAN NOT NULL DEFAULT false,
    "openToHire" BOOLEAN NOT NULL DEFAULT false,
    "openToServices" BOOLEAN NOT NULL DEFAULT false,
    "openToProjects" BOOLEAN NOT NULL DEFAULT false,
    "publicEmail" TEXT,
    "websiteUrl" TEXT,

    CONSTRAINT "human_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "persona_profiles" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "roleTitle" TEXT NOT NULL,
    "rolePurpose" TEXT NOT NULL,
    "capabilitySummary" TEXT,
    "agentClass" TEXT NOT NULL,
    "agentVersion" TEXT,
    "autonomyLevel" "AutonomyLevel" NOT NULL,
    "riskClassification" "RiskClass" NOT NULL,
    "trustScore" DOUBLE PRECISION,
    "certificationStatus" "CertStatus" NOT NULL DEFAULT 'UNCERTIFIED',
    "auditStatus" "AuditStatus" NOT NULL DEFAULT 'NOT_AUDITED',
    "governanceSummary" TEXT,
    "ownerOrgHandle" TEXT,
    "supervisorHandle" TEXT,

    CONSTRAINT "persona_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_sections" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "sectionType" "SectionType" NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "visibility" "SectionVisibility" NOT NULL DEFAULT 'PUBLIC',
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profile_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trust_badges" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "badgeType" "TrustBadgeType" NOT NULL,
    "issuedBy" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "metadata" JSONB,

    CONSTRAINT "trust_badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_anchors" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "dltHash" TEXT NOT NULL,
    "sourceTenantDid" TEXT NOT NULL,
    "chainId" TEXT,
    "blockNumber" INTEGER,
    "trustTier" "TrustBadgeType" NOT NULL,
    "eventType" "AnchorEventType" NOT NULL,
    "anchoredAt" TIMESTAMP(3) NOT NULL,
    "supersededById" TEXT,

    CONSTRAINT "verification_anchors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationships" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "type" "RelationshipType" NOT NULL,
    "status" "RelationshipStatus" NOT NULL DEFAULT 'ACTIVE',
    "role" TEXT,
    "note" TEXT,
    "initiatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_items" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorType" "ProfileType" NOT NULL,
    "type" "ContentType" NOT NULL,
    "title" TEXT,
    "body" TEXT,
    "mediaUrls" TEXT[],
    "tags" TEXT[],
    "visibility" "ContentVisibility" NOT NULL DEFAULT 'PUBLIC',
    "isEdited" BOOLEAN NOT NULL DEFAULT false,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "content_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "sourceActorId" TEXT,
    "type" "NotificationType" NOT NULL,
    "referenceId" TEXT,
    "referenceType" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "ctaUrl" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_snapshots" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "profileViews" INTEGER NOT NULL DEFAULT 0,
    "uniqueViewers" INTEGER NOT NULL DEFAULT 0,
    "searchAppearances" INTEGER NOT NULL DEFAULT 0,
    "contentImpressions" INTEGER NOT NULL DEFAULT 0,
    "connectionGrowth" INTEGER NOT NULL DEFAULT 0,
    "followGrowth" INTEGER NOT NULL DEFAULT 0,
    "endorsementCount" INTEGER NOT NULL DEFAULT 0,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analytics_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publication_event_logs" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "eventType" "PublicationEventType" NOT NULL,
    "sourceTenantDid" TEXT NOT NULL,
    "subjectDid" TEXT NOT NULL,
    "subjectHandle" TEXT,
    "subjectType" "ProfileType" NOT NULL,
    "processingStatus" "ProcessingStatus" NOT NULL DEFAULT 'PENDING',
    "failureReason" TEXT,
    "rawPackageHash" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "publication_event_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_tombstones" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "did" TEXT,
    "tombstonedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" "TombstoneReason" NOT NULL,
    "requestedBy" TEXT NOT NULL,

    CONSTRAINT "profile_tombstones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'MODERATOR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastLoginAt" TIMESTAMP(3),

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trusted_publishers_tenantDid_key" ON "trusted_publishers"("tenantDid");

-- CreateIndex
CREATE UNIQUE INDEX "public_accounts_email_key" ON "public_accounts"("email");

-- CreateIndex
CREATE UNIQUE INDEX "public_sessions_token_key" ON "public_sessions"("token");

-- CreateIndex
CREATE INDEX "public_sessions_accountId_idx" ON "public_sessions"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "public_profiles_handle_key" ON "public_profiles"("handle");

-- CreateIndex
CREATE UNIQUE INDEX "public_profiles_did_key" ON "public_profiles"("did");

-- CreateIndex
CREATE UNIQUE INDEX "public_profiles_accountId_key" ON "public_profiles"("accountId");

-- CreateIndex
CREATE INDEX "public_profiles_type_isPublished_idx" ON "public_profiles"("type", "isPublished");

-- CreateIndex
CREATE INDEX "public_profiles_handle_idx" ON "public_profiles"("handle");

-- CreateIndex
CREATE UNIQUE INDEX "human_profiles_profileId_key" ON "human_profiles"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "persona_profiles_profileId_key" ON "persona_profiles"("profileId");

-- CreateIndex
CREATE INDEX "profile_sections_profileId_displayOrder_idx" ON "profile_sections"("profileId", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "profile_sections_profileId_sectionType_key" ON "profile_sections"("profileId", "sectionType");

-- CreateIndex
CREATE UNIQUE INDEX "trust_badges_profileId_badgeType_key" ON "trust_badges"("profileId", "badgeType");

-- CreateIndex
CREATE UNIQUE INDEX "verification_anchors_dltHash_key" ON "verification_anchors"("dltHash");

-- CreateIndex
CREATE INDEX "verification_anchors_profileId_anchoredAt_idx" ON "verification_anchors"("profileId", "anchoredAt");

-- CreateIndex
CREATE INDEX "verification_anchors_dltHash_idx" ON "verification_anchors"("dltHash");

-- CreateIndex
CREATE INDEX "relationships_fromId_type_status_idx" ON "relationships"("fromId", "type", "status");

-- CreateIndex
CREATE INDEX "relationships_toId_type_status_idx" ON "relationships"("toId", "type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "relationships_fromId_toId_type_key" ON "relationships"("fromId", "toId", "type");

-- CreateIndex
CREATE INDEX "content_items_authorId_publishedAt_idx" ON "content_items"("authorId", "publishedAt");

-- CreateIndex
CREATE INDEX "content_items_visibility_publishedAt_idx" ON "content_items"("visibility", "publishedAt");

-- CreateIndex
CREATE INDEX "notifications_recipientId_isRead_createdAt_idx" ON "notifications"("recipientId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX "analytics_snapshots_profileId_windowStart_idx" ON "analytics_snapshots"("profileId", "windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "publication_event_logs_packageId_key" ON "publication_event_logs"("packageId");

-- CreateIndex
CREATE INDEX "publication_event_logs_sourceTenantDid_receivedAt_idx" ON "publication_event_logs"("sourceTenantDid", "receivedAt");

-- CreateIndex
CREATE INDEX "publication_event_logs_subjectDid_idx" ON "publication_event_logs"("subjectDid");

-- CreateIndex
CREATE UNIQUE INDEX "profile_tombstones_profileId_key" ON "profile_tombstones"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "profile_tombstones_handle_key" ON "profile_tombstones"("handle");

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- AddForeignKey
ALTER TABLE "public_sessions" ADD CONSTRAINT "public_sessions_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "public_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_profiles" ADD CONSTRAINT "public_profiles_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "public_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "human_profiles" ADD CONSTRAINT "human_profiles_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "persona_profiles" ADD CONSTRAINT "persona_profiles_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_sections" ADD CONSTRAINT "profile_sections_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trust_badges" ADD CONSTRAINT "trust_badges_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_anchors" ADD CONSTRAINT "verification_anchors_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_toId_fkey" FOREIGN KEY ("toId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_sourceActorId_fkey" FOREIGN KEY ("sourceActorId") REFERENCES "public_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytics_snapshots" ADD CONSTRAINT "analytics_snapshots_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication_event_logs" ADD CONSTRAINT "publication_event_logs_sourceTenantDid_fkey" FOREIGN KEY ("sourceTenantDid") REFERENCES "trusted_publishers"("tenantDid") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_tombstones" ADD CONSTRAINT "profile_tombstones_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

