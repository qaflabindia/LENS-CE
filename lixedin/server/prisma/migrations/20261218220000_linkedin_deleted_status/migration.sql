ALTER TYPE "LinkedInArchiveStatus" RENAME TO "LinkedInArchiveStatus_old";
CREATE TYPE "LinkedInArchiveStatus" AS ENUM ('ACTIVE', 'FAILED', 'DELETED', 'ERASED');
ALTER TABLE "linkedin_archive_items" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "linkedin_archive_items" ALTER COLUMN "status" TYPE "LinkedInArchiveStatus" USING (
  CASE "status"::text
    WHEN 'PENDING_MANUAL' THEN 'ACTIVE'
    WHEN 'ERASED' THEN CASE WHEN "erasedVia" IN ('LINKEDIN_API', 'MANUAL_CONFIRMED') THEN 'DELETED' ELSE 'ERASED' END
    ELSE "status"::text
  END
)::"LinkedInArchiveStatus";
ALTER TABLE "linkedin_archive_items" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
DROP TYPE "LinkedInArchiveStatus_old";
UPDATE "linkedin_archive_items" SET "failureReason" = NULL WHERE "status" = 'ACTIVE';
