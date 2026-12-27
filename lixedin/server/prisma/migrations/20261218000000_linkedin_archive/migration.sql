-- CreateEnum
CREATE TYPE "LinkedInArchiveKind" AS ENUM ('PROFILE', 'POSITION', 'EDUCATION', 'SKILL', 'POST', 'COMMENT', 'REACTION');

-- CreateEnum
CREATE TYPE "LinkedInArchiveStatus" AS ENUM ('ACTIVE', 'PENDING_MANUAL', 'FAILED', 'ERASED');

-- CreateTable
CREATE TABLE "linkedin_archive_imports" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "counts" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "linkedin_archive_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linkedin_archive_items" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "importId" TEXT,
    "kind" "LinkedInArchiveKind" NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "status" "LinkedInArchiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "erasedVia" TEXT,
    "urn" TEXT,
    "targetUrn" TEXT,
    "commentId" TEXT,
    "url" TEXT,
    "text" TEXT,
    "data" JSONB,
    "occurredAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "erasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "linkedin_archive_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "linkedin_archive_imports_profileId_idx" ON "linkedin_archive_imports"("profileId");

-- CreateIndex
CREATE INDEX "linkedin_archive_items_profileId_kind_status_idx" ON "linkedin_archive_items"("profileId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "linkedin_archive_items_profileId_fingerprint_key" ON "linkedin_archive_items"("profileId", "fingerprint");

-- AddForeignKey
ALTER TABLE "linkedin_archive_imports" ADD CONSTRAINT "linkedin_archive_imports_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linkedin_archive_items" ADD CONSTRAINT "linkedin_archive_items_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linkedin_archive_items" ADD CONSTRAINT "linkedin_archive_items_importId_fkey" FOREIGN KEY ("importId") REFERENCES "linkedin_archive_imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

