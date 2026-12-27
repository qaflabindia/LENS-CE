-- CreateEnum
CREATE TYPE "LinkedInVisibility" AS ENUM ('PUBLIC', 'CONNECTIONS');

-- CreateEnum
CREATE TYPE "LinkedInPostStatus" AS ENUM ('DRAFT', 'PUBLISHING', 'PUBLISHED', 'FAILED', 'UNCONFIRMED', 'DELETED');

-- CreateTable
CREATE TABLE "linkedin_connections" (
    "id" TEXT NOT NULL,
    "personUrn" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "scopes" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "linkedin_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linkedin_posts" (
    "id" TEXT NOT NULL,
    "commentary" TEXT NOT NULL,
    "visibility" "LinkedInVisibility" NOT NULL DEFAULT 'PUBLIC',
    "linkUrl" TEXT,
    "linkTitle" TEXT,
    "linkDescription" TEXT,
    "status" "LinkedInPostStatus" NOT NULL DEFAULT 'DRAFT',
    "urn" TEXT,
    "failureReason" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "linkedin_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linkedin_comments" (
    "id" TEXT NOT NULL,
    "targetUrn" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "commentUrn" TEXT,
    "parentCommentUrn" TEXT,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "linkedin_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "linkedin_posts_urn_key" ON "linkedin_posts"("urn");

-- CreateIndex
CREATE INDEX "linkedin_comments_targetUrn_idx" ON "linkedin_comments"("targetUrn");

