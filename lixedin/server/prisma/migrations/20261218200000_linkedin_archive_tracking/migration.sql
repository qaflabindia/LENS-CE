-- AlterTable
ALTER TABLE "linkedin_archive_imports" ADD COLUMN     "kinds" "LinkedInArchiveKind"[];

-- AlterTable
ALTER TABLE "linkedin_archive_items" ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "firstImportId" TEXT,
ADD COLUMN     "lastSeenAt" TIMESTAMP(3),
ADD COLUMN     "lastSeenImportId" TEXT,
ADD COLUMN     "originalText" TEXT;

-- CreateTable
CREATE TABLE "linkedin_archive_events" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "itemId" TEXT,
    "kind" "LinkedInArchiveKind" NOT NULL,
    "type" TEXT NOT NULL,
    "importId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "linkedin_archive_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "linkedin_archive_events_profileId_createdAt_idx" ON "linkedin_archive_events"("profileId", "createdAt");

-- AddForeignKey
ALTER TABLE "linkedin_archive_events" ADD CONSTRAINT "linkedin_archive_events_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


UPDATE "linkedin_archive_items" SET "firstImportId" = "importId", "lastSeenImportId" = "importId", "lastSeenAt" = "createdAt" WHERE "importId" IS NOT NULL;
UPDATE "linkedin_archive_imports" i SET "kinds" = COALESCE((SELECT array_agg(DISTINCT x."kind") FROM "linkedin_archive_items" x WHERE x."importId" = i."id" AND x."kind" IN ('POST','REPOST','ARTICLE','MEDIA','VOTE','COMMENT','REACTION')), '{}');
