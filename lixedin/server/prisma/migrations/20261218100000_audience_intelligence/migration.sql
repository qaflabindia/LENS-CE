-- CreateEnum
CREATE TYPE "LinkedInResponseKind" AS ENUM ('REACTION', 'CONNECT', 'MESSAGE', 'COMMENT', 'SHARE');

-- CreateTable
CREATE TABLE "linkedin_responses" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "kind" "LinkedInResponseKind" NOT NULL,
    "reactionType" TEXT,
    "postRef" TEXT,
    "postText" TEXT,
    "postedAt" TIMESTAMP(3),
    "actorName" TEXT NOT NULL,
    "actorHeadline" TEXT,
    "actorCompany" TEXT,
    "actorIndustry" TEXT,
    "actorCountry" TEXT,
    "actorFollowers" INTEGER,
    "actorConnections" INTEGER,
    "actorVerified" BOOLEAN NOT NULL DEFAULT false,
    "actorPremium" BOOLEAN NOT NULL DEFAULT false,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "linkedin_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audience_settings" (
    "profileId" TEXT NOT NULL,
    "linkedinHandle" TEXT,
    "linkedinFollowers" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audience_settings_pkey" PRIMARY KEY ("profileId")
);

-- CreateIndex
CREATE UNIQUE INDEX "linkedin_responses_profileId_externalId_key" ON "linkedin_responses"("profileId", "externalId");

-- CreateIndex
CREATE INDEX "linkedin_responses_profileId_occurredAt_idx" ON "linkedin_responses"("profileId", "occurredAt");

-- AddForeignKey
ALTER TABLE "linkedin_responses" ADD CONSTRAINT "linkedin_responses_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audience_settings" ADD CONSTRAINT "audience_settings_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
