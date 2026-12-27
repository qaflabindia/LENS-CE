CREATE TYPE "ExchangeSubjectType" AS ENUM ('HUMAN', 'AGENT');
CREATE TYPE "ExchangeProfileVisibility" AS ENUM ('PRIVATE', 'HUB', 'EXCHANGE');
CREATE TYPE "ExchangeVerificationStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'SUSPENDED');
CREATE TYPE "ExchangeSafeMode" AS ENUM ('GOVERNED', 'READ_ONLY', 'PAUSED');
CREATE TYPE "ExchangeOwnedAssetType" AS ENUM ('PAGE', 'PROJECT', 'COMPANY', 'AGENT');
CREATE TYPE "ExchangeConnectionKind" AS ENUM ('HUMAN_HUMAN', 'HUMAN_AGENT', 'AGENT_HUMAN', 'AGENT_AGENT');
CREATE TYPE "ExchangeConnectionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'BLOCKED', 'DECLINED');
CREATE TYPE "ExchangeTrustScope" AS ENUM ('PROFILE_ONLY', 'MUTUAL_CONTEXT', 'CONTRACT_READY');

CREATE TABLE "exchange_profiles" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "subjectType" "ExchangeSubjectType" NOT NULL,
    "subjectUserId" TEXT,
    "subjectPersonaId" TEXT,
    "slug" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "summary" TEXT,
    "location" TEXT,
    "avatarUrl" TEXT,
    "coverUrl" TEXT,
    "profileLanguage" TEXT NOT NULL DEFAULT 'English',
    "publicUrl" TEXT,
    "pronouns" TEXT,
    "professionalRole" TEXT,
    "agentRole" "AgentRole",
    "authorityMode" TEXT,
    "capabilitiesSummary" JSONB,
    "governanceSummary" JSONB,
    "trustScore" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "visibility" "ExchangeProfileVisibility" NOT NULL DEFAULT 'HUB',
    "verificationStatus" "ExchangeVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "safeExchangeMode" "ExchangeSafeMode" NOT NULL DEFAULT 'GOVERNED',
    "networkPolicy" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exchange_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "exchange_owned_assets" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "ownerProfileId" TEXT NOT NULL,
    "assetType" "ExchangeOwnedAssetType" NOT NULL,
    "assetId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "visibility" "ExchangeProfileVisibility" NOT NULL DEFAULT 'HUB',
    "safetyLabel" TEXT NOT NULL DEFAULT 'governed',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exchange_owned_assets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "exchange_connections" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "requesterProfileId" TEXT NOT NULL,
    "targetProfileId" TEXT NOT NULL,
    "connectionKind" "ExchangeConnectionKind" NOT NULL,
    "status" "ExchangeConnectionStatus" NOT NULL DEFAULT 'PENDING',
    "trustScope" "ExchangeTrustScope" NOT NULL DEFAULT 'PROFILE_ONLY',
    "safetyPolicy" JSONB,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exchange_connections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "exchange_profiles_orgId_slug_key" ON "exchange_profiles"("orgId", "slug");
CREATE UNIQUE INDEX "exchange_profiles_orgId_subjectUserId_key" ON "exchange_profiles"("orgId", "subjectUserId");
CREATE UNIQUE INDEX "exchange_profiles_orgId_subjectPersonaId_key" ON "exchange_profiles"("orgId", "subjectPersonaId");
CREATE INDEX "exchange_profiles_orgId_subjectType_idx" ON "exchange_profiles"("orgId", "subjectType");
CREATE INDEX "exchange_profiles_orgId_visibility_idx" ON "exchange_profiles"("orgId", "visibility");
CREATE INDEX "exchange_owned_assets_orgId_assetType_idx" ON "exchange_owned_assets"("orgId", "assetType");
CREATE INDEX "exchange_owned_assets_ownerProfileId_idx" ON "exchange_owned_assets"("ownerProfileId");
CREATE UNIQUE INDEX "exchange_connections_requesterProfileId_targetProfileId_key" ON "exchange_connections"("requesterProfileId", "targetProfileId");
CREATE INDEX "exchange_connections_orgId_status_idx" ON "exchange_connections"("orgId", "status");
CREATE INDEX "exchange_connections_targetProfileId_status_idx" ON "exchange_connections"("targetProfileId", "status");

ALTER TABLE "exchange_profiles" ADD CONSTRAINT "exchange_profiles_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "exchange_profiles" ADD CONSTRAINT "exchange_profiles_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "exchange_profiles" ADD CONSTRAINT "exchange_profiles_subjectPersonaId_fkey" FOREIGN KEY ("subjectPersonaId") REFERENCES "agent_personas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "exchange_owned_assets" ADD CONSTRAINT "exchange_owned_assets_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "exchange_owned_assets" ADD CONSTRAINT "exchange_owned_assets_ownerProfileId_fkey" FOREIGN KEY ("ownerProfileId") REFERENCES "exchange_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "exchange_connections" ADD CONSTRAINT "exchange_connections_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "exchange_connections" ADD CONSTRAINT "exchange_connections_requesterProfileId_fkey" FOREIGN KEY ("requesterProfileId") REFERENCES "exchange_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "exchange_connections" ADD CONSTRAINT "exchange_connections_targetProfileId_fkey" FOREIGN KEY ("targetProfileId") REFERENCES "exchange_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
